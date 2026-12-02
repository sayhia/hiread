<script setup lang="ts">
// The middle pane: the library grid. Shows whatever the sidebar selection
// resolves to, filtered by the header's search box and ordered by its sort
// menu, with the import affordances (button, drag-and-drop) that put books
// there in the first place.

import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/vue-query";
import { Events } from "@wailsio/runtime";
import * as api from "../api";
import { useUi } from "../stores/ui";
import { reportError, toast, withUndo } from "../stores/toasts";
import { pendingBookDeletes } from "../lib/pendingDeletes";
import { anchorFromEvent } from "../lib/viewport";
import type { Book, BookSort, Collection, ImportResult } from "../types";
import BookCard from "./BookCard.vue";
import BookPreviewModal from "./BookPreviewModal.vue";
import ContextMenu, { type MenuEntry } from "./ContextMenu.vue";
import Icon from "./Icon.vue";
import ShelfShowcase from "./ShelfShowcase.vue";
import TagPicker from "./TagPicker.vue";
import { useDismiss } from "../composables/useDismiss";
import { useLibraryGrid } from "../composables/useLibraryGrid";
import { useMenuKeyboard } from "../composables/useMenuKeyboard";
import { copyText } from "../lib/clipboard";

const emit = defineEmits<{
  (e: "toast", text: string): void;
  (e: "details", bookId: number): void;
}>();

const { t } = useI18n();
const ui = useUi();
const qc = useQueryClient();

const SORTS: BookSort[] = ["recent", "added", "title", "author", "progress"];
const sortOpen = ref(false);
const sortEl = ref<HTMLDivElement>();
useDismiss(sortEl, () => {
  sortOpen.value = false;
}, { enabled: () => sortOpen.value });
const onSortKey = useMenuKeyboard(sortEl, sortOpen);
const importing = ref(false);
const dragging = ref(false);
// dragenter/leave fire on every child; a depth counter keeps the veil up
// until the pointer actually leaves the pane.
let dragDepth = 0;

// The grid filters as the user types, but every keystroke used to fire a
// Wails IPC round-trip. Debounce the *query* input; the input box itself still
// tracks ui.filterText live, so nothing about typing feels delayed.
const debouncedFilter = ref(ui.filterText);
let filterTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => ui.filterText,
  (v) => {
    clearTimeout(filterTimer);
    // Clearing must hit the query immediately — a 200ms empty flash of the
    // previous (empty) result reads as "search is broken".
    if (!v) {
      debouncedFilter.value = "";
      return;
    }
    filterTimer = setTimeout(() => (debouncedFilter.value = v), 200);
  },
);

const PAGE = 200;
const books = useInfiniteQuery({
  queryKey: computed(() => ["books", ui.query, ui.bookSort, debouncedFilter.value] as const),
  queryFn: ({ pageParam }) =>
    api.listBooks(ui.query, ui.bookSort, PAGE, pageParam, debouncedFilter.value),
  initialPageParam: 0,
  getNextPageParam: (lastPage, allPages) =>
    lastPage.length < PAGE ? undefined : allPages.reduce((n, p) => n + p.length, 0),
  // The shelf is stable between edits; keep the last fetch warm so switching
  // middle panes does not refetch the whole library on every remount.
  staleTime: 30_000,
});

const rawList = computed<Book[]>(() => books.data.value?.pages.flat() ?? []);
const FORMAT_FILTERS = ["all", "epub", "mobi", "azw3", "pdf", "txt", "md"] as const;
type FormatFilter = (typeof FORMAT_FILTERS)[number];
const formatFilter = ref<FormatFilter>("all");
const unreadOnly = ref(false);
const favOnly = ref(false);
watch(() => ui.query, () => {
  formatFilter.value = "all";
  unreadOnly.value = false;
  favOnly.value = false;
});

const canFilterUnread = computed(
  () => ui.query.kind === "all" || ui.query.kind === "collection" || ui.query.kind === "tag",
);
const unreadCount = computed(() => rawList.value.filter((b) => !b.isFinished && b.percent === 0).length);
const favCount = computed(() => rawList.value.filter((b) => b.isFavorite).length);

const formatCounts = computed<Record<string, number>>(() => {
  const countsMap: Record<string, number> = { all: rawList.value.length };
  for (const b of rawList.value) {
    const fmt = b.format.toLowerCase();
    countsMap[fmt] = (countsMap[fmt] ?? 0) + 1;
  }
  return countsMap;
});

const visibleFormats = computed<FormatFilter[]>(() =>
  FORMAT_FILTERS.filter(
    (fmt) => fmt === "all" || (formatCounts.value[fmt] ?? 0) > 0 || formatFilter.value === fmt,
  ),
);

const list = computed<Book[]>(() => {
  let rows = rawList.value;
  if (formatFilter.value !== "all") {
    rows = rows.filter((b) => b.format.toLowerCase() === formatFilter.value);
  }
  if (unreadOnly.value) {
    rows = rows.filter((b) => !b.isFinished && b.percent === 0);
  }
  if (favOnly.value) {
    rows = rows.filter((b) => b.isFavorite);
  }
  return rows;
});
const hasLocalFilter = computed(
  () => formatFilter.value !== "all" || unreadOnly.value || favOnly.value || ui.filterText.trim().length > 0,
);

function resetAllLocalFilters() {
  ui.setFilterText("");
  formatFilter.value = "all";
  unreadOnly.value = false;
  favOnly.value = false;
}

function pickRandomBook() {
  const pool = list.value.filter((b) => !b.isFinished);
  const candidates = pool.length ? pool : list.value;
  if (!candidates.length) return;
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  previewBookId.value = picked.id;
}
const focusedId = ref<number | null>(null);

// Bento "Continue Reading" hero card + Scrolltide-inspired 3D fanned showcase:
// surface the most recent in-progress book on the default "All books" grid view
// when no filter is active (falling back to the top book so new/finished
// libraries still get the showcase stage).
const heroBook = computed<Book | null>(() => {
  if (ui.viewMode !== "grid" || ui.query.kind !== "all" || hasLocalFilter.value) return null;
  return list.value.find((b) => !b.isFinished && b.percent > 0) ?? list.value[0] ?? null;
});
const fanBooks = computed<Book[]>(() => {
  if (!heroBook.value) return [];
  const rest = list.value.filter((b) => b.id !== heroBook.value!.id);
  return [heroBook.value, ...rest].slice(0, 5);
});
const previewBookId = ref<number | null>(null);

watch(list, (rows) => {
  if (focusedId.value != null && rows.some((b) => b.id === focusedId.value)) return;
  focusedId.value = rows[0]?.id ?? null;
});

// A library-changed event means an import, a delete or a flag flip landed —
// anywhere in the app, or from hiread-cli in another process.
let offLibrary: (() => void) | null = null;
let offImported: (() => void) | null = null;
// The scroll container the virtualizer scrolls and measures against.
const gridRef = ref<HTMLElement | null>(null);

// ── virtualized grid ────────────────────────────────────────────────────────
const {
  cols,
  rowTracks,
  virtualRows,
  virtualTotal,
  rowBooks,
  rowSig,
  measureRow,
  openFocused,
} = useLibraryGrid({
  gridRef,
  list,
  debouncedFilter,
  focusedId,
  hasNextPage: books.hasNextPage,
  isFetchingNextPage: books.isFetchingNextPage,
  fetchNextPage: () => books.fetchNextPage(),
  onRemoveBook: (b) => removeBook(b),
});

function onLibraryEscape(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  if (!isSelecting.value) return;
  if (document.querySelector(".cp-backdrop, .settings-backdrop, .modal-backdrop, .ctx-menu, .tag-picker, .reader-overlay")) return;
  e.preventDefault();
  e.stopPropagation();
  clearSelection();
}

onMounted(() => {
  window.addEventListener("keydown", onLibraryEscape);
  offLibrary = Events.On("library-changed", () => {
    qc.invalidateQueries({ queryKey: ["books"] });
    qc.invalidateQueries({ queryKey: ["libraryCounts"] });
    qc.invalidateQueries({ queryKey: ["collections"] });
    qc.invalidateQueries({ queryKey: ["tags"] });
  });
  offImported = Events.On("books-imported", (ev: { data?: unknown }) => {
    const raw = ev && typeof ev === "object" && "data" in ev ? ev.data : ev;
    reportImport(Array.isArray(raw) ? (raw as ImportResult[]) : []);
  });
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onLibraryEscape);
  offLibrary?.();
  offImported?.();
  clearTimeout(filterTimer);
});

// ── import ──

/** Report an import batch as one toast: the common case is "n books added",
 *  and only the failures need naming. */
function reportImport(results: ImportResult[]) {
  const added = results.filter((r) => !r.error && !r.duplicate);
  const dupes = results.filter((r) => r.duplicate);
  const failed = results.filter((r) => r.error);
  if (added.length) {
    emit("toast", added.length === 1 ? t("library.imported", { title: added[0].title }) : t("library.importedN", { n: added.length }));
  }
  if (dupes.length) {
    emit("toast", t("library.alreadyInLibrary", { n: dupes.length }));
  }
  for (const f of failed) {
    toast.error(t("library.importFailed", { file: f.fileName, reason: t(`error.${f.error}`) }));
  }
  if (added.length) {
    qc.invalidateQueries({ queryKey: ["books"] });
    void placeOnCurrentShelf(added);
  }
}

async function placeOnCurrentShelf(added: ImportResult[]) {
  const q = ui.query;
  if (q.kind !== "collection" && q.kind !== "tag") return;
  for (const r of added) {
    if (!r.bookId) continue;
    try {
      if (q.kind === "collection") await api.setBookCollection(r.bookId, q.value);
      else await api.setBookTag(r.bookId, q.value, true);
    } catch (e) {
      reportError(e);
    }
  }
  qc.invalidateQueries({ queryKey: ["books"] });
  qc.invalidateQueries({ queryKey: ["collections"] });
  qc.invalidateQueries({ queryKey: ["tags"] });
}

async function pickBooks() {
  if (importing.value) return;
  importing.value = true;
  try {
    reportImport(await api.pickAndImport());
  } catch (e) {
    reportError(e);
  } finally {
    importing.value = false;
  }
}

/** True only for a drag carrying files from outside the app — dragging a shelf
 *  across the library must not raise the "drop books here" overlay. */
function hasFiles(ev: DragEvent): boolean {
  return Array.from(ev.dataTransfer?.types ?? []).includes("Files");
}

function onFileDragEnter(ev: DragEvent) {
  if (!hasFiles(ev)) return;
  dragDepth += 1;
  dragging.value = true;
}

function onFileDragOver(ev: DragEvent) {
  if (!hasFiles(ev)) {
    dragging.value = false;
    return;
  }
  ev.preventDefault();
  dragging.value = true;
}

function onFileDragLeave(ev: DragEvent) {
  if (!hasFiles(ev)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dragging.value = false;
}

const emptyCopy = computed(() => {
  switch (ui.query.kind) {
    case "favorite":
      return { title: t("library.emptyFavorites"), hint: t("library.emptyFavoritesHint"), add: false };
    case "finished":
      return { title: t("library.emptyFinished"), hint: t("library.emptyFinishedHint"), add: false };
    case "reading":
      return { title: t("library.emptyReading"), hint: t("library.emptyReadingHint"), add: false };
    case "collection":
      return { title: t("library.emptyShelf"), hint: t("library.emptyShelfHint"), add: true };
    case "tag":
      return { title: t("library.emptyTag"), hint: t("library.emptyTagHint"), add: false };
    default:
      return { title: t("library.emptyTitle"), hint: t("library.emptyHint"), add: true };
  }
});

/** A drop onto the window. The webview hands over File objects rather than
 *  paths, so the bytes are shipped across the bridge. */
const MAX_DROP_BYTES = 200 * 1024 * 1024;

async function onDrop(ev: DragEvent) {
  dragDepth = 0;
  dragging.value = false;
  const files = Array.from(ev.dataTransfer?.files ?? []);
  if (!files.length) return;
  importing.value = true;
  try {
    const results: ImportResult[] = [];
    for (const file of files) {
      if (file.size === 0) {
        results.push({ fileName: file.name, title: "", bookId: 0, duplicate: false, error: "fileEmpty" });
        continue;
      }
      if (file.size > MAX_DROP_BYTES) {
        results.push({ fileName: file.name, title: "", bookId: 0, duplicate: false, error: "fileTooLarge" });
        continue;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      results.push(await api.importBytes(file.name, bytes));
    }
    reportImport(results);
  } catch (e) {
    reportError(e);
  } finally {
    importing.value = false;
  }
}

// ── per-book actions ──

const menu = ref<{ x: number; y: number; book: Book } | null>(null);
const tagPick = ref<{ x: number; y: number; book: Book } | null>(null);
const shelfPick = ref<{ x: number; y: number; book: Book } | null>(null);
const collections = useQuery({ queryKey: ["collections"], queryFn: api.listCollections, staleTime: 30_000 });
const tags = useQuery({ queryKey: ["tags"], queryFn: api.listTags, staleTime: 30_000 });
const counts = useQuery({ queryKey: ["libraryCounts"], queryFn: api.libraryCounts, staleTime: 30_000 });

const titleEyebrow = computed(() => {
  if (ui.query.kind === "collection") return t("library.eyebrowShelf");
  if (ui.query.kind === "tag") return t("library.eyebrowTag");
  return t("library.eyebrowLibrary");
});

const timeGreeting = computed(() => {
  const hr = new Date().getHours();
  if (hr < 6) return t("library.greetLateNight");
  if (hr < 12) return t("library.greetMorning");
  if (hr < 18) return t("library.greetAfternoon");
  return t("library.greetEvening");
});

/** Shelf total, not the loaded page. A 450-book library used to say "200+". */
const titleCount = computed(() => {
  if (ui.filterText.trim()) {
    return { n: list.value.length, more: !!books.hasNextPage.value };
  }
  const q = ui.query;
  if (q.kind === "collection") {
    const n = collections.data.value?.find((c) => c.id === q.value)?.bookCount;
    if (n != null) return { n, more: false };
  }
  if (q.kind === "tag") {
    const n = tags.data.value?.find((tg) => tg.id === q.value)?.bookCount;
    if (n != null) return { n, more: false };
  }
  const c = counts.data.value;
  if (c) {
    if (q.kind === "all") return { n: c.all, more: false };
    if (q.kind === "reading") return { n: c.reading, more: false };
    if (q.kind === "finished") return { n: c.finished, more: false };
    if (q.kind === "favorite") return { n: c.favorite, more: false };
  }
  return { n: list.value.length, more: !!books.hasNextPage.value };
});

function openMenu(ev: MouseEvent, book: Book) {
  menu.value = { ...anchorFromEvent(ev), book };
}

function toggleFlag(book: Book, flag: "finished" | "favorite") {
  const next = flag === "finished" ? !book.isFinished : !book.isFavorite;
  api
    .setBookFlag(book.id, flag, next)
    .then(() => qc.invalidateQueries({ queryKey: ["books"] }))
    .catch(reportError);
}

/** Deleting a book destroys its highlights and reading position too, so it goes
 *  through the undo window rather than a confirm dialog: one gesture to undo
 *  beats one gesture to confirm every single time. The row is hidden from every
 *  refetch meanwhile (pendingBookDeletes), so a background invalidation cannot
 *  make it flicker back. */
function removeBook(book: Book) {
  withUndo({
    text: t("library.deleted", { title: book.title }),
    apply: () => {
      pendingBookDeletes.add(book.id);
      if (ui.selectedBookId === book.id) ui.openBook(null);
      qc.invalidateQueries({ queryKey: ["books"] });
    },
    revert: () => {
      pendingBookDeletes.delete(book.id);
      qc.invalidateQueries({ queryKey: ["books"] });
    },
    commit: () => {
      api
        .deleteBook(book.id)
        .catch(reportError)
        .finally(() => {
          pendingBookDeletes.delete(book.id);
          qc.invalidateQueries({ queryKey: ["books"] });
          qc.invalidateQueries({ queryKey: ["libraryCounts"] });
        });
    },
  });
}

/** The right-click menu for one book. */
function menuItems(book: Book): MenuEntry[] {
  return [
    { icon: "book", label: t("library.read"), onClick: () => ui.openBook(book.id) },
    { icon: "eye", label: t("library.preview"), onClick: () => (previewBookId.value = book.id) },
    {
      icon: book.isFavorite ? "star-fill" : "star",
      label: book.isFavorite ? t("library.unfavorite") : t("library.favorite"),
      onClick: () => toggleFlag(book, "favorite"),
    },
    {
      icon: "check",
      label: book.isFinished ? t("library.markUnfinished") : t("library.markFinished"),
      onClick: () => toggleFlag(book, "finished"),
    },
    { separator: true },
    {
      icon: "tag",
      label: t("tagPicker.title"),
      onClick: () => (tagPick.value = { x: menu.value?.x ?? 0, y: menu.value?.y ?? 0, book }),
    },
    {
      icon: "folder",
      label: t("library.moveToShelf"),
      onClick: () => (shelfPick.value = { x: menu.value?.x ?? 0, y: menu.value?.y ?? 0, book }),
    },
    { icon: "text", label: t("library.details"), onClick: () => emit("details", book.id) },
    { icon: "trash", label: t("common.delete"), danger: true, onClick: () => removeBook(book) },
  ];
}

function moveToShelf(book: Book, collectionId: number | null) {
  api
    .setBookCollection(book.id, collectionId)
    .then(() => {
      qc.invalidateQueries({ queryKey: ["books"] });
      qc.invalidateQueries({ queryKey: ["collections"] });
    })
    .catch(reportError);
}

function shelfMenuItems(book: Book): MenuEntry[] {
  const rows: Collection[] = collections.data.value ?? [];
  return [
    {
      icon: book.collectionId == null ? "check" : "folder",
      label: t("library.noShelf"),
      onClick: () => moveToShelf(book, null),
    },
    ...rows.map((c): MenuEntry => ({
      icon: book.collectionId === c.id ? "check" : "folder",
      label: c.name,
      onClick: () => moveToShelf(book, c.id),
    })),
  ];
}

// ── multi-select batch actions ──
const selectedIds = ref<Set<number>>(new Set());
const selectingMode = ref(false);
const lastAnchorId = ref<number | null>(null);
const batchShelfPick = ref<{ x: number; y: number } | null>(null);
const isSelecting = computed(() => selectingMode.value || selectedIds.value.size > 0);
const selectedBooks = computed(() => list.value.filter((b) => selectedIds.value.has(b.id)));
const allSelectedFav = computed(() => selectedBooks.value.length > 0 && selectedBooks.value.every((b) => b.isFavorite));
const allSelectedFinished = computed(() => selectedBooks.value.length > 0 && selectedBooks.value.every((b) => b.isFinished));

function clearSelection() {
  selectedIds.value = new Set();
  selectingMode.value = false;
  lastAnchorId.value = null;
  batchShelfPick.value = null;
}

watch([() => ui.query, debouncedFilter, formatFilter], () => {
  clearSelection();
});

function toggleBookSelect(book: Book, ev: MouseEvent | KeyboardEvent) {
  const next = new Set(selectedIds.value);
  if (ev.shiftKey && lastAnchorId.value != null) {
    const rows = list.value;
    const a = rows.findIndex((b) => b.id === lastAnchorId.value);
    const b = rows.findIndex((b) => b.id === book.id);
    if (a >= 0 && b >= 0) {
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      for (let i = lo; i <= hi; i++) next.add(rows[i].id);
      selectedIds.value = next;
      return;
    }
  }
  if (next.has(book.id)) next.delete(book.id);
  else next.add(book.id);
  selectedIds.value = next;
  lastAnchorId.value = book.id;
}

function selectAllBooks() {
  selectedIds.value = new Set(list.value.map((b) => b.id));
}

function rowSelectSig(row: number): string {
  return `${isSelecting.value ? 1 : 0}:${rowBooks(row).map((b) => (selectedIds.value.has(b.id) ? 1 : 0)).join("")}`;
}

async function batchToggleFlag(flag: "favorite" | "finished") {
  const targets = selectedBooks.value;
  if (!targets.length) return;
  const next = flag === "favorite" ? !allSelectedFav.value : !allSelectedFinished.value;
  try {
    await Promise.all(targets.map((b) => api.setBookFlag(b.id, flag, next)));
    qc.invalidateQueries({ queryKey: ["books"] });
    qc.invalidateQueries({ queryKey: ["libraryCounts"] });
  } catch (e) {
    reportError(e);
  }
}

function openBatchShelfMenu(ev: MouseEvent) {
  const el = ev.currentTarget as HTMLElement | null;
  const r = el?.getBoundingClientRect();
  batchShelfPick.value = r ? { x: r.left, y: Math.max(12, r.top - 8) } : anchorFromEvent(ev);
}

function batchMoveToShelf(collectionId: number | null) {
  const ids = [...selectedIds.value];
  if (!ids.length) return;
  Promise.all(ids.map((id) => api.setBookCollection(id, collectionId)))
    .then(() => {
      qc.invalidateQueries({ queryKey: ["books"] });
      qc.invalidateQueries({ queryKey: ["collections"] });
      clearSelection();
    })
    .catch(reportError);
}

function batchShelfMenuItems(): MenuEntry[] {
  const rows: Collection[] = collections.data.value ?? [];
  return [
    {
      icon: "folder",
      label: t("library.noShelf"),
      onClick: () => batchMoveToShelf(null),
    },
    ...rows.map((c): MenuEntry => ({
      icon: "folder",
      label: c.name,
      onClick: () => batchMoveToShelf(c.id),
    })),
  ];
}

async function copySelectedReadingList() {
  const targets = selectedBooks.value;
  if (!targets.length) return;
  const lines = targets.map((b) => {
    const author = b.author ? ` — ${b.author}` : "";
    const pct = b.isFinished ? t("library.finishedBadge") : `${Math.round(b.percent * 100)}%`;
    return `- **${b.title}**${author} (${b.format.toUpperCase()}, ${pct})`;
  });
  try {
    if (!(await copyText(lines.join("\n")))) { throw new Error("copy"); }
    toast.show(t("library.listCopied", { count: targets.length }));
  } catch (e) {
    reportError(e);
  }
}

function removeSelectedBooks() {
  const targets = selectedBooks.value;
  if (!targets.length) return;
  if (targets.length === 1) {
    clearSelection();
    removeBook(targets[0]);
    return;
  }
  const ids = targets.map((b) => b.id);
  clearSelection();
  withUndo({
    text: t("library.deletedN", { count: ids.length }),
    apply: () => {
      for (const id of ids) {
        pendingBookDeletes.add(id);
        if (ui.selectedBookId === id) ui.openBook(null);
      }
      qc.invalidateQueries({ queryKey: ["books"] });
    },
    revert: () => {
      for (const id of ids) pendingBookDeletes.delete(id);
      qc.invalidateQueries({ queryKey: ["books"] });
    },
    commit: () => {
      Promise.all(ids.map((id) => api.deleteBook(id)))
        .catch(reportError)
        .finally(() => {
          for (const id of ids) pendingBookDeletes.delete(id);
          qc.invalidateQueries({ queryKey: ["books"] });
          qc.invalidateQueries({ queryKey: ["libraryCounts"] });
        });
    },
  });
}

defineExpose({ pickBooks });
</script>

<template>
  <section
    class="list library"
    :class="{ 'drop-active': dragging }"
    @dragenter="onFileDragEnter"
    @dragover="onFileDragOver"
    @dragleave="onFileDragLeave"
    @drop.prevent="onDrop"
  >
    <header class="list-header">
      <div class="list-header-top">
        <div class="list-title-group">
          <div class="library-eyebrow-row">
            <span class="list-eyebrow">{{ titleEyebrow }}</span>
            <span class="library-greeting">· {{ timeGreeting }}</span>
          </div>
          <h1 class="list-title">
            {{ ui.queryLabel }}
            <span v-if="titleCount.n" class="count">{{ titleCount.n }}<template v-if="titleCount.more">+</template></span>
          </h1>
        </div>
        <div class="list-meta">
          <label class="list-meta-search" :class="{ on: ui.filterText.length > 0 }">
            <Icon name="search" :size="12" />
            <input
              type="search"
              :value="ui.filterText"
              :placeholder="t('library.filterPlaceholder')"
              :aria-label="t('library.filterPlaceholder')"
              @input="ui.setFilterText(($event.target as HTMLInputElement).value)"
              @keydown.escape.prevent="ui.filterText ? ui.setFilterText('') : undefined"
            />
            <button
              v-if="ui.filterText"
              type="button"
              class="list-meta-search-clear"
              :aria-label="t('library.clearSearch')"
              :title="t('library.clearSearch')"
              @click="ui.setFilterText('')"
            >
              <Icon name="x" :size="11" />
            </button>
          </label>
          <div class="library-view-seg" role="group" :aria-label="t('settings.appearance.listStyle')">
            <button
              type="button"
              class="list-meta-btn"
              :class="{ on: ui.viewMode === 'grid' }"
              :aria-pressed="ui.viewMode === 'grid'"
              :title="t('settings.appearance.listStyleGrid')"
              :aria-label="t('settings.appearance.listStyleGrid')"
              @click="ui.setViewMode('grid')"
            >
              <Icon name="grid" :size="13" />
            </button>
            <button
              type="button"
              class="list-meta-btn"
              :class="{ on: ui.viewMode === 'list' }"
              :aria-pressed="ui.viewMode === 'list'"
              :title="t('settings.appearance.listStyleList')"
              :aria-label="t('settings.appearance.listStyleList')"
              @click="ui.setViewMode('list')"
            >
              <Icon name="list" :size="13" />
            </button>
          </div>
          <button
            v-if="list.length > 1"
            type="button"
            class="list-meta-btn library-random-btn"
            :title="t('library.randomPick')"
            @click="pickRandomBook"
          >
            <Icon name="sparkle" :size="12" />
            {{ t("library.randomPick") }}
          </button>
          <button
            v-if="list.length > 0"
            type="button"
            class="list-meta-btn"
            :class="{ on: isSelecting }"
            :aria-pressed="isSelecting"
            @click="isSelecting ? clearSelection() : (selectingMode = true)"
          >
            <Icon name="check" :size="13" />
            {{ t("library.select") }}
          </button>
          <div class="library-sort" ref="sortEl">
            <button
              type="button"
              class="list-meta-btn"
              @click="sortOpen = !sortOpen"
              :aria-expanded="sortOpen"
              aria-haspopup="menu"
              :title="t('library.sort')"
            >
              <Icon name="sort" :size="13" />
              {{ t(`library.sort_${ui.bookSort}`) }}
            </button>
            <div v-if="sortOpen" class="ctx-menu library-sort-menu" role="menu" @keydown="onSortKey">
              <button
                type="button"
                v-for="s in SORTS"
                :key="s"
                class="ctx-item"
                role="menuitemradio"
                :aria-checked="ui.bookSort === s"
                @click="ui.setBookSort(s); sortOpen = false"
              >
                {{ t(`library.sort_${s}`) }}
                <Icon v-if="ui.bookSort === s" name="check" :size="13" />
              </button>
            </div>
          </div>
        </div>
      </div>
      <div v-if="rawList.length > 0" class="library-strip-row">
        <div class="library-format-strip" role="group" :aria-label="t('studio.allFormats')">
          <button
            v-for="fmt in visibleFormats"
            :key="fmt"
            type="button"
            class="library-format-pill"
            :class="{ active: formatFilter === fmt }"
            @click="formatFilter = fmt"
          >
            <span class="library-format-name">{{ fmt === 'all' ? t('studio.allFormats') : fmt.toUpperCase() }}</span>
            <span class="library-format-count">{{ formatCounts[fmt] ?? 0 }}</span>
          </button>
          <button
            v-if="canFilterUnread && (unreadCount > 0 || unreadOnly)"
            type="button"
            class="library-unread-pill"
            :class="{ active: unreadOnly }"
            :aria-pressed="unreadOnly"
            @click="unreadOnly = !unreadOnly"
          >
            <span class="library-format-name">{{ t('library.unread') }}</span>
            <span class="library-format-count">{{ unreadCount }}</span>
          </button>
          <button
            v-if="canFilterUnread && (favCount > 0 || favOnly)"
            type="button"
            class="library-unread-pill"
            :class="{ active: favOnly }"
            :aria-pressed="favOnly"
            @click="favOnly = !favOnly"
          >
            <span class="library-format-name">{{ t('smart.favorite') }}</span>
            <span class="library-format-count">{{ favCount }}</span>
          </button>
          <button
            v-if="hasLocalFilter && list.length > 0"
            type="button"
            class="library-filter-summary"
            :title="t('library.resetFilters')"
            @click="resetAllLocalFilters"
          >
            <span>{{ t('library.showingCount', { shown: list.length, total: rawList.length }) }}</span>
            <Icon name="x" :size="10" />
          </button>
        </div>
        <div
          v-if="ui.query.kind === 'all' && counts.data.value && counts.data.value.all > 0"
          class="library-pulse-strip"
        >
          <button
            type="button"
            class="library-pulse-chip"
            @click="ui.select({ kind: 'reading' }, t('smart.reading'))"
          >
            <span class="library-pulse-dot" aria-hidden="true" />
            {{ t("library.pulseReading", { n: counts.data.value.reading }) }}
          </button>
          <button
            type="button"
            class="library-pulse-chip"
            @click="ui.select({ kind: 'finished' }, t('smart.finished'))"
          >
            {{ t("library.pulseFinished", { done: counts.data.value.finished, total: counts.data.value.all }) }}
          </button>
          <button
            v-if="counts.data.value.highlights > 0"
            type="button"
            class="library-pulse-chip"
            @click="ui.showHighlights()"
          >
            <Icon name="highlighter" :size="11" />
            {{ t("library.pulseHighlights", { n: counts.data.value.highlights }) }}
          </button>
          <button
            type="button"
            class="library-pulse-chip"
            @click="ui.showStats()"
          >
            <Icon name="chart" :size="11" />
            {{ t("smart.stats") }}
          </button>
        </div>
      </div>
    </header>

    <div ref="gridRef" class="list-scroll">
      <div v-if="books.isPending.value" class="library-grid" aria-hidden="true">
        <div v-for="i in 12" :key="i" class="book-card skeleton">
          <div class="book-cover sk-line" />
          <div class="sk-line" :style="{ width: '80%', height: '11px' }" />
          <div class="sk-line" :style="{ width: '50%', height: '10px' }" />
        </div>
      </div>

      <div v-else-if="books.isError.value" class="empty">
        <div class="glyph"><Icon name="alert" :size="22" /></div>
        <div>{{ t("library.loadError") }}</div>
        <button type="button" class="empty-retry" @click="books.refetch()">
          <Icon name="refresh" :size="12" />
          {{ t("common.retry") }}
        </button>
      </div>

      <div v-else-if="!list.length" class="empty">
        <div class="glyph"><Icon name="book" :size="22" /></div>
        <template v-if="ui.filterText">
          <div class="empty-title">{{ t("library.noMatches") }}</div>
          <div class="empty-actions">
            <button
              v-if="formatFilter !== 'all'"
              type="button"
              class="empty-retry primary"
              @click="ui.setFilterText(''); formatFilter = 'all'"
            >
              {{ t("library.resetFilters") }}
            </button>
            <button type="button" class="empty-retry" @click="ui.setFilterText('')">
              {{ t("library.clearSearch") }}
            </button>
            <button
              v-if="formatFilter !== 'all'"
              type="button"
              class="empty-retry"
              @click="formatFilter = 'all'"
            >
              {{ t("studio.resetFormat") }}
            </button>
          </div>
        </template>
        <template v-else-if="formatFilter !== 'all' || unreadOnly || favOnly">
          <div class="empty-title">{{ formatFilter !== 'all' ? t("studio.noFormatMatches") : t("library.noMatches") }}</div>
          <button type="button" class="empty-retry" @click="resetAllLocalFilters">
            {{ t("library.resetFilters") }}
          </button>
        </template>
        <template v-else>
          <div class="empty-title">{{ emptyCopy.title }}</div>
          <div class="empty-hint">{{ emptyCopy.hint }}</div>
          <button type="button" v-if="emptyCopy.add" class="empty-retry" @click="pickBooks" :disabled="importing">
            <Icon name="plus" :size="12" />
            {{ t("library.addBooks") }}
          </button>
        </template>
      </div>

      <!-- Virtualized rows: only the rows inside the scroll window (plus
           overscan) mount, so a big library does not build every card and its
           cover query at once. -->
      <template v-else>
        <ShelfShowcase
          v-if="heroBook"
          :hero-book="heroBook"
          :fan-books="fanBooks"
          @open="openFocused"
          @preview="(id: number) => (previewBookId = id)"
          @details="(id: number) => emit('details', id)"
        />

        <div
          :key="ui.viewMode"
          class="library-grid-virtual"
          :class="{ 'as-list': ui.viewMode === 'list' }"
          :style="{ height: virtualTotal + 'px' }"
        >
          <div
            v-for="vrow in virtualRows"
            :key="String(vrow.key)"
            v-memo="[vrow.key, vrow.start, vrow.size, rowTracks, focusedId, rowSig(vrow.index), rowSelectSig(vrow.index)]"
            :data-index="vrow.index"
            :ref="measureRow"
            class="library-row"
            :style="{
              transform: `translateY(${vrow.start}px)`,
              gridTemplateColumns: rowTracks,
            }"
          >
            <BookCard
              v-for="b in rowBooks(vrow.index)"
              :key="b.id"
              :book="b"
              :selected="focusedId === b.id"
              :checkable="true"
              :selecting="isSelecting"
              :checked="selectedIds.has(b.id)"
              @open="openFocused(b.id)"
              @preview="previewBookId = b.id"
              @menu="(ev: MouseEvent) => openMenu(ev, b)"
              @toggle-flag="(flag) => toggleFlag(b, flag)"
              @toggle="(ev: MouseEvent | KeyboardEvent) => toggleBookSelect(b, ev)"
            />
          </div>
        </div>
        <button
          v-if="ui.viewMode === 'grid' && !hasLocalFilter && ui.query.kind === 'all'"
          type="button"
          class="library-import-strip"
          :disabled="importing"
          @click="pickBooks"
        >
          <Icon name="plus" :size="14" />
          <span>{{ t("library.importLocalBooks") }}</span>
          <span class="library-import-formats">EPUB · MOBI · AZW3 · PDF · TXT · MD</span>
        </button>
      </template>
    </div>

    <Transition name="hlsel-pop">
      <div
        v-if="selectedIds.size > 0"
        class="hlsel-bar libsel-bar"
        role="toolbar"
        :aria-label="t('library.selectedCount', { count: selectedIds.size })"
      >
        <span class="hlsel-count">{{ t("library.selectedCount", { count: selectedIds.size }) }}</span>
        <button type="button" class="s-btn" @click="selectAllBooks">
          {{ t("library.selectAll") }}
        </button>
        <button type="button" class="s-btn" @click="openBatchShelfMenu">
          <Icon name="folder" :size="12" />
          {{ t("library.moveToShelf") }}
        </button>
        <button type="button" class="s-btn" @click="batchToggleFlag('favorite')">
          <Icon :name="allSelectedFav ? 'star-fill' : 'star'" :size="12" />
          {{ allSelectedFav ? t("library.unfavorite") : t("library.favorite") }}
        </button>
        <button type="button" class="s-btn" @click="batchToggleFlag('finished')">
          <Icon name="check" :size="12" />
          {{ allSelectedFinished ? t("library.markUnfinished") : t("library.markFinished") }}
        </button>
        <button type="button" class="s-btn" @click="copySelectedReadingList">
          <Icon name="copy" :size="12" />
          {{ t("library.copyList") }}
        </button>
        <button type="button" class="s-btn hlsel-del" @click="removeSelectedBooks">
          <Icon name="trash" :size="12" />
          {{ t("common.delete") }}
        </button>
        <button
          type="button"
          class="hlsel-close"
          :title="t('common.cancel')"
          :aria-label="t('common.cancel')"
          @click="clearSelection"
        >
          <Icon name="x" :size="13" />
        </button>
      </div>
    </Transition>

    <div v-if="dragging" class="library-drop-veil" aria-hidden="true">
      <Icon name="plus" :size="26" />
      <span>{{ t("library.dropHere") }}</span>
    </div>

    <ContextMenu
      v-if="menu"
      :x="menu.x"
      :y="menu.y"
      :items="menuItems(menu.book)"
      :on-close="() => (menu = null)"
    />
    <TagPicker
      v-if="tagPick"
      :book-id="tagPick.book.id"
      :attached="(tagPick.book.tags ?? []).map((tg) => tg.id)"
      :x="tagPick.x"
      :y="tagPick.y"
      :on-close="() => (tagPick = null)"
    />
    <ContextMenu
      v-if="shelfPick"
      :x="shelfPick.x"
      :y="shelfPick.y"
      :items="shelfMenuItems(shelfPick.book)"
      :on-close="() => (shelfPick = null)"
    />
    <ContextMenu
      v-if="batchShelfPick"
      :x="batchShelfPick.x"
      :y="batchShelfPick.y"
      :items="batchShelfMenuItems()"
      :on-close="() => (batchShelfPick = null)"
    />
    <BookPreviewModal
      v-if="previewBookId != null"
      :book-id="previewBookId"
      @close="previewBookId = null"
      @edit-details="(id: number) => emit('details', id)"
    />
  </section>
</template>
