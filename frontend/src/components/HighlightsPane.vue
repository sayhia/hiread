<script lang="ts">
// Ids whose delete is still inside its 6s undo window (backend untouched
// until commit). Module-scoped, not setup-scoped: the withUndo timers live in
// the global toast store and keep running if this pane unmounts (switching
// views), so a remounted pane must still filter these out of fresh fetches.
// Maintained by removeHighlight / removeChecked (apply adds, commit/revert
// removes); consumed by the list queryFn's post-filter.
const pendingDeleteIds = new Set<number>();
</script>

<script setup lang="ts">
// Global Highlights browser. Renders in the middle pane when ui.middlePane ===
// "highlights". Three modes (toggle/input combine):
//   - default: time-desc list
//   - "Group by article" toggle: same data, regrouped per article
//   - search: typing filters via SearchHighlights LIKE
// Click on a card emits `open-highlight`; App.vue's listener opens the
// reader and stashes the highlight id in ui.pendingHighlightId.

import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import * as api from "../api";
import { useUi } from "../stores/ui";
import { reportError, toast, withUndo } from "../stores/toasts";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import { useHighlightMultiSelect } from "../composables/useHighlightMultiSelect";
import { anchorFromEvent, clampToViewport } from "../lib/viewport";
import { HIGHLIGHT_COLORS } from "../lib/highlightColors";
import { filterRange, resolveHighlightRange, type RangeKey } from "../lib/highlightBuckets";
import type { HighlightWithContext } from "../types";
import HighlightCard from "./HighlightCard.vue";
import HighlightReviewList from "./HighlightReviewList.vue";
import HighlightsBentoStrip from "./highlights/HighlightsBentoStrip.vue";
import HighlightRangePopover from "./highlights/HighlightRangePopover.vue";
import ContextMenu, { type MenuEntry } from "./ContextMenu.vue";
import QuoteCardModal from "./QuoteCardModal.vue";
import Icon from "./Icon.vue";
import { copyText as copyToClipboard } from "../lib/clipboard";

const { t, locale } = useI18n();
const ui = useUi();

const emit = defineEmits<{
  (e: "open-highlight", payload: { highlightId: number; bookId: number; chapterIndex: number }): void;
}>();

// ── Tabs ─────────────────────────────────────────────────────────────────
// Browse keeps every existing ref/computed below untouched — Review has its
// own state, living inside its own component (HighlightReviewList) and
// receiving the full unfiltered row set as a prop. There used to be a third
// "This Week" tab; it was folded into Browse's own time-range dropdown (see
// "Time-range filter" below) because a tab literally named "This Week" that
// could ALSO show "Last week"/"This month"/a custom range once you opened it
// was a standing contradiction — the tab's own label lied about its content
// the moment you picked anything else inside it.
type PaneTab = "browse" | "review";
const activeTab = ref<PaneTab>("browse");
const cardHighlight = ref<HighlightWithContext | null>(null);

const search = ref("");
const debounced = ref("");
let searchTimer: number | undefined;
watch(search, (v) => {
  if (searchTimer !== undefined) window.clearTimeout(searchTimer);
  const next = v.trim();
  if (!next) {
    debounced.value = "";
    return;
  }
  searchTimer = window.setTimeout(() => {
    debounced.value = next;
  }, 200);
});

onBeforeUnmount(() => {
  if (searchTimer !== undefined) window.clearTimeout(searchTimer);
});

const groupByArticle = ref(false);

// Color filter: null = "all", or one of the HIGHLIGHT_COLORS keys.
// Filtering is purely client-side — the existing list/search query already
// gives us every highlight; a backend `WHERE color = ?` would just add
// round-trips for a few-thousand-row sort.
const colorFilter = ref<string | null>(null);

// One query handles both list and search; cache key changes when the debounced
// term changes, so vue-query swaps cleanly.
const list = useQuery({
  queryKey: ["highlights", "list", debounced] as const,
  // Post-filter every fetch through the pending-delete set: rows whose delete
  // is still inside its undo window must never re-enter the rendered data,
  // no matter what triggers a refetch (window focus, another delete's commit
  // invalidating ["highlights"], a search-key change...). Without this, the
  // backend — untouched until commit — happily resurrects them.
  queryFn: () =>
    (debounced.value === "" ? api.listAllHighlights() : api.searchHighlights(debounced.value)).then(
      (rows) => rows.filter((r) => !pendingDeleteIds.has(r.id)),
    ),
  // Highlights rarely change under the pane; keep the last fetch warm so a
  // middle-pane switch does not re-download thousands of rows every time.
  staleTime: 30_000,
});

const allRows = computed<HighlightWithContext[]>(() => list.data.value ?? []);
const annotatedOnly = ref(false);
const annotatedCount = computed(() => allRows.value.filter((h) => h.note.trim().length > 0).length);
const rows = computed<HighlightWithContext[]>(() => {
  let out = colorFilter.value === null
    ? allRows.value
    : allRows.value.filter((h) => h.color === colorFilter.value);
  if (annotatedOnly.value) {
    out = out.filter((h) => h.note.trim().length > 0);
  }
  return out;
});
// Per-color counts for the filter dots — drives the small numbers next to
// each swatch and the disabled state when a colour has no highlights.
const colorCounts = computed<Record<string, number>>(() => {
  const out: Record<string, number> = {};
  for (const c of HIGHLIGHT_COLORS) out[c.key] = 0;
  for (const h of allRows.value) {
    if (out[h.color] !== undefined) out[h.color] += 1;
  }
  return out;
});

function toggleColorFilter(colorKey: string): void {
  colorFilter.value = colorFilter.value === colorKey ? null : colorKey;
}

function toggleAnnotatedFilter(): void {
  annotatedOnly.value = !annotatedOnly.value;
}

function toggleBookSearch(bookTitle: string): void {
  search.value = search.value.trim() === bookTitle ? "" : bookTitle;
}

// ── Time-range filter (Browse toolbar dropdown) ─────────────────────────
// Was previously a whole separate "This Week" tab with its own 4 chips;
// folded in here so it composes with the search/color filter above instead
// of living in a page whose own name ("This Week") stopped matching its
// content the moment you picked "Last week" inside it.
const activeRange = ref<RangeKey>("all");
const customFrom = ref(""); // "YYYY-MM-DD", <input type="date">'s native format
const customTo = ref("");
const customApplied = ref<{ from: string; to: string } | null>(null);

const sortOrder = ref<"newest" | "oldest">("newest");

const rangeInstants = computed<{ from: string; to: string } | null>(() =>
  resolveHighlightRange(activeRange.value, locale.value, customApplied.value),
);

const rangeFiltered = computed<HighlightWithContext[]>(() => {
  const base = rangeInstants.value === null
    ? rows.value
    : filterRange(rows.value, rangeInstants.value.from, rangeInstants.value.to);
  return sortOrder.value === "oldest" ? [...base].reverse() : base;
});

const rangeLabel = computed(() => {
  if (activeRange.value === "all") return t("highlights.rangeFilter.all");
  if (activeRange.value === "thisWeek") return t("highlights.rangeFilter.thisWeek");
  if (activeRange.value === "lastWeek") return t("highlights.rangeFilter.lastWeek");
  if (activeRange.value === "thisMonth") return t("highlights.rangeFilter.thisMonth");
  return customApplied.value
    ? `${customApplied.value.from} → ${customApplied.value.to}`
    : t("highlights.rangeFilter.custom");
});

// Dropdown trigger + menu — reuses ContextMenu.vue (a plain x/y-anchored
// popover, not exclusively a right-click affordance; Sidebar.vue already
// opens it from a left click the same way).
const rangeBtnRef = ref<HTMLButtonElement>();
const rangeMenu = ref<{ x: number; y: number; items: MenuEntry[] } | null>(null);
function openRangeMenu(): void {
  const btn = rangeBtnRef.value;
  const r = btn?.getBoundingClientRect();
  const x = r ? r.left : 0;
  const y = r ? r.bottom + 4 : 0;
  const entry = (key: RangeKey, label: string): MenuEntry => ({
    label,
    onClick: () => { activeRange.value = key; },
  });
  rangeMenu.value = {
    x,
    y,
    items: [
      entry("all", t("highlights.rangeFilter.all")),
      entry("thisWeek", t("highlights.rangeFilter.thisWeek")),
      entry("lastWeek", t("highlights.rangeFilter.lastWeek")),
      entry("thisMonth", t("highlights.rangeFilter.thisMonth")),
      { separator: true },
      {
        label: t("highlights.rangeFilter.custom"),
        onClick: () => openCustomPopover(x, y),
      },
    ],
  };
}

// Custom-range date popover (HighlightRangePopover.vue)
const showCustomPopover = ref(false);
const customPopoverPos = ref({ left: 0, top: 0 });
function openCustomPopover(x: number, y: number): void {
  customPopoverPos.value = clampToViewport({ x, y, width: 236, height: 140 });
  showCustomPopover.value = true;
}
function applyCustomRange(): void {
  if (!customFrom.value || !customTo.value || customFrom.value > customTo.value) return;
  customApplied.value = { from: customFrom.value, to: customTo.value };
  activeRange.value = "custom";
  showCustomPopover.value = false;
}

// Warn when the list grows past the threshold from the spec; we do not
// upgrade search until/unless this fires for real users.
watch(rangeFiltered, (rs) => {
  if (rs.length >= 5000) {
    // eslint-disable-next-line no-console
    console.warn(
      `[hiread] Highlights count = ${rs.length}; consider upgrading the LIKE search to FTS5.`,
    );
  }
});

interface Group { bookId: number; bookTitle: string; items: HighlightWithContext[] }

const grouped = computed<Group[]>(() => {
  const byId = new Map<number, Group>();
  const out: Group[] = [];
  for (const r of rangeFiltered.value) {
    let g = byId.get(r.bookId);
    if (!g) {
      g = { bookId: r.bookId, bookTitle: r.bookTitle, items: [] };
      byId.set(r.bookId, g);
      out.push(g);
    }
    g.items.push(r);
  }
  return out;
});

function onSelect(h: HighlightWithContext): void {
  emit("open-highlight", { highlightId: h.id, bookId: h.bookId, chapterIndex: h.chapterIndex });
}

// ── Keyboard navigation ──────────────────────────────────────────────────
// J/K + ArrowUp/ArrowDown move the selection within the visible list (in
// rendered order — flat list when grouping is off, group-walk order when
// on); Home/End jump to the ends; Enter opens the selected card. The
// selection survives toggling group-by-article because the whole list
// stays the same set of ids.
const selectedId = ref<number | null>(null);
const flatVisible = computed<HighlightWithContext[]>(() => {
  // `rangeFiltered` is already in newest-first order; grouped mode walks the
  // same array in group order, but each highlight appears exactly once in
  // both shapes so a single index works for both renderings.
  return rangeFiltered.value;
});

function pickRandomHighlight(): void {
  const visible = flatVisible.value;
  if (visible.length === 0) return;
  const pool = visible.length > 1 ? visible.filter((h) => h.id !== selectedId.value) : visible;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  if (!chosen) return;
  selectedId.value = chosen.id;
  toast.show(t("highlights.randomPicked", { title: chosen.bookTitle }));
  queueMicrotask(() => {
    document
      .querySelector<HTMLElement>(`[data-hl-row="${chosen.id}"]`)
      ?.scrollIntoView?.({ block: "center" });
  });
}

function move(delta: number | "home" | "end"): void {
  const list = flatVisible.value;
  if (list.length === 0) return;
  const cur = list.findIndex((h) => h.id === selectedId.value);
  let next: number;
  if (delta === "home") next = 0;
  else if (delta === "end") next = list.length - 1;
  else if (cur < 0) next = delta > 0 ? 0 : list.length - 1;
  else next = Math.max(0, Math.min(list.length - 1, cur + delta));
  selectedId.value = list[next].id;
  // Scroll the selected row into view if it's outside the scroller.
  // queueMicrotask defers until after Vue applies the .active class.
  queueMicrotask(() => {
    document
      .querySelector<HTMLElement>(`[data-hl-row="${list[next].id}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  });
}
function onKeyDown(e: KeyboardEvent): void {
  // Ignore keystrokes typed into the search input or any editable target.
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
  if (document.querySelector(".cp-backdrop, .settings-backdrop, .modal-backdrop, .ctx-menu, .hl-digest-popover, .tag-picker")) return;
  switch (e.key) {
    case "ArrowDown":
    case "j":
      e.preventDefault();
      move(1);
      break;
    case "ArrowUp":
    case "k":
      e.preventDefault();
      move(-1);
      break;
    case "Home":
      e.preventDefault();
      move("home");
      break;
    case "End":
      e.preventDefault();
      move("end");
      break;
    case "Enter": {
      const h = flatVisible.value.find((x) => x.id === selectedId.value);
      if (h) {
        e.preventDefault();
        // Mirror the click routing: while a multi-select is in progress,
        // Enter toggles the cursor card's membership instead of navigating
        // away mid-flow (keyboard parity with plain click).
        if (isSelecting.value) toggleCheck(h, e);
        else onSelect(h);
      }
      break;
    }
    case "Delete":
    case "Backspace": {
      if (isSelecting.value) {
        e.preventDefault();
        removeChecked();
        break;
      }
      const h = flatVisible.value.find((x) => x.id === selectedId.value);
      if (h) {
        e.preventDefault();
        removeHighlight(h);
      }
      break;
    }
    case "Escape":
      // Clear an in-progress multi-select — but only when no floating layer
      // is open above us (their own Esc-dismiss listens at the window level,
      // which sits AFTER this bubbling handler; swallowing the key here
      // would leave the popover stuck open). App.vue's global handler runs
      // later still, so an un-swallowed Esc keeps its usual meaning.
      if (
        checked.value.size > 0 &&
        !document.querySelector(".ctx-menu, .hl-digest-popover")
      ) {
        e.preventDefault();
        e.stopPropagation();
        clearChecks();
      }
      break;
  }
}
// Reset selection when the visible set changes meaningfully (search, color
// filter, or time-range filter). We don't clear it on every refetch because
// that would fight the user's keyboard cursor.
watch(debounced, () => { selectedId.value = null; clearChecks(); });
watch(colorFilter, () => { selectedId.value = null; clearChecks(); });
watch(activeRange, () => { selectedId.value = null; clearChecks(); });

const {
  checked,
  isSelecting,
  clearChecks,
  pruneDeleted,
  toggleCheck,
  selectAllVisible,
} = useHighlightMultiSelect(flatVisible);

// ── Export ───────────────────────────────────────────────────────────────
// What gets exported is what is on screen: the ticked cards if any are
// ticked, otherwise every card the current search, colour and date filters
// leave visible — in the order they are shown. The backend cannot re-derive
// that set (it knows nothing of the colour filter, or of a delete still
// inside its undo window), so the ids are what we send.
const exportRows = computed<HighlightWithContext[]>(() =>
  checked.value.size === 0
    ? rangeFiltered.value
    : rangeFiltered.value.filter((h) => checked.value.has(h.id)),
);

const exporting = ref(false);
async function exportAll(): Promise<void> {
  if (exporting.value || exportRows.value.length === 0) return;
  exporting.value = true;
  try {
    // The backend opens a native save panel and writes the file (the Wails
    // WKWebView can't save a synthetic <a download>); it returns the chosen
    // path, or an empty string if the user cancelled. Mirrors OPML export.
    const savedPath = await api.exportSelectionMarkdown(exportRows.value.map((h) => h.id));
    if (!savedPath) return;
    toast.show(t("highlights.exported"));
  } catch (e) {
    reportError(e);
  } finally {
    exporting.value = false;
  }
}
// Leaving the browse tab ends the selection — otherwise it survives
// invisibly (the bar and checkboxes only render there), swallows Escape on
// the review tab, and ambushes the user on return.
watch(activeTab, () => clearChecks());

// ── Context menu (right-click) ───────────────────────────────────────────
const menu = ref<{ x: number; y: number; items: MenuEntry[] } | null>(null);
const qc = useQueryClient();

async function copyText(text: string, toastKey: string): Promise<void> {
  try {
    if (!(await copyToClipboard(text))) { throw new Error("copy"); }
    toast.show(t(toastKey));
  } catch (e) {
    reportError(e);
  }
}

async function copySelected(): Promise<void> {
  const list = exportRows.value;
  if (list.length === 0) return;
  const md = list
    .map((h) => {
      const quoteLines = h.quote
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join("\n");
      const note = h.note.trim() ? `\n\n${h.note.trim()}` : "";
      return `${quoteLines}${note}\n\n— *${h.bookTitle}*`;
    })
    .join("\n\n---\n\n");
  try {
    if (!(await copyToClipboard(md))) { throw new Error("copy"); }
    toast.show(t("highlights.selectedCopied", { count: list.length }));
  } catch (e) {
    reportError(e);
  }
}

async function copyObsidianCallouts(): Promise<void> {
  const list = exportRows.value;
  if (list.length === 0) return;
  const date = new Date().toISOString().slice(0, 10);
  const frontmatter = `---\ntags: [reading-notes, hiread]\ncount: ${list.length}\nexported: ${date}\n---\n`;
  const body = list
    .map((h) => {
      const quoteLines = h.quote
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join("\n");
      const meta = h.chapterTitle ? `${h.bookTitle} · ${h.chapterTitle}` : h.bookTitle;
      const note = h.note.trim() ? `\n\n${h.note.trim()}` : "";
      return `> [!quote] ${meta}\n${quoteLines}${note}`;
    })
    .join("\n\n");
  try {
    if (!(await copyToClipboard(`${frontmatter}\n${body}`))) { throw new Error("copy"); }
    toast.show(t("highlights.obsidianCopied", { count: list.length }));
  } catch (e) {
    reportError(e);
  }
}

async function recolor(h: HighlightWithContext, color: string): Promise<void> {
  if (color === h.color) return;
  try {
    await api.setHighlightColor(h.id, color);
    await qc.invalidateQueries({ queryKey: ["highlights"] });
    await qc.invalidateQueries({ queryKey: ["book-highlights", h.bookId] });
  } catch (e) {
    reportError(e);
  }
}

/** Shared optimistic delete with 6s undo window for single and batch removals. */
function deleteWithUndo(
  ids: Set<number>,
  toastText: string,
  commitFn: () => Promise<unknown>,
  nextSelectedId: number | null = null,
  bookIdToInvalidate?: number,
): void {
  if (ids.size === 0) return;
  withUndo({
    text: toastText,
    apply: () => {
      for (const id of ids) pendingDeleteIds.add(id);
      qc.setQueriesData<HighlightWithContext[]>({ queryKey: ["highlights", "list"] }, (old) =>
        old?.filter((x) => !ids.has(x.id)),
      );
      if (selectedId.value != null && ids.has(selectedId.value)) {
        selectedId.value = nextSelectedId;
      }
      pruneDeleted(ids);
    },
    commit: () => {
      commitFn()
        .catch(reportError)
        .finally(() => {
          for (const id of ids) pendingDeleteIds.delete(id);
          qc.invalidateQueries({ queryKey: ["highlights"] });
          if (bookIdToInvalidate != null) {
            qc.invalidateQueries({ queryKey: ["book-highlights", bookIdToInvalidate] });
          } else {
            qc.invalidateQueries({ queryKey: ["book-highlights"] });
          }
          qc.invalidateQueries({ queryKey: ["libraryCounts"] });
        });
    },
    revert: () => {
      for (const id of ids) pendingDeleteIds.delete(id);
      qc.invalidateQueries({ queryKey: ["highlights"] });
      qc.invalidateQueries({ queryKey: ["libraryCounts"] });
    },
  });
}

function removeHighlight(h: HighlightWithContext): void {
  let nextId: number | null = null;
  if (selectedId.value === h.id) {
    const list = flatVisible.value;
    const i = list.findIndex((x) => x.id === h.id);
    if (i >= 0) {
      nextId = (list[i + 1] ?? list[i - 1])?.id ?? null;
    }
  }
  deleteWithUndo(
    new Set([h.id]),
    t("highlights.deleted"),
    () => api.deleteHighlight(h.id),
    nextId,
    h.bookId,
  );
}

function removeChecked(): void {
  const ids = new Set(checked.value);
  if (ids.size === 0) return;
  deleteWithUndo(
    ids,
    t("highlights.deletedCount", { count: ids.size }),
    () => api.deleteHighlights([...ids]),
  );
}

const editingNote = ref<{ id: number; text: string } | null>(null);
const noteDialogRef = ref<HTMLDivElement>();
useFocusTrap(noteDialogRef, computed(() => editingNote.value != null));
useEscapeKey(() => (editingNote.value = null), () => editingNote.value != null);

watch(editingNote, (cur) => {
  if (!cur) return;
  void nextTick(() => noteDialogRef.value?.querySelector("textarea")?.focus());
});

function saveNote() {
  const cur = editingNote.value;
  if (!cur) return;
  api
    .updateHighlightNote(cur.id, cur.text)
    .then(() => {
      editingNote.value = null;
      qc.invalidateQueries({ queryKey: ["highlights"] });
      qc.invalidateQueries({ queryKey: ["book-highlights"] });
    })
    .catch(reportError);
}

function onMenu(h: HighlightWithContext, ev: MouseEvent): void {
  selectedId.value = h.id;
  const items: MenuEntry[] = [
    {
      icon: "open",
      label: t("articleList.menuOpen"),
      onClick: () => onSelect(h),
    },
    { separator: true },
    {
      icon: "copy",
      label: t("highlights.copyQuote"),
      onClick: () => copyText(h.quote, "highlights.quoteCopied"),
    },
    // "Copy quote + note" only appears when there's a note to combine —
    // otherwise it would just duplicate the row above. Output is the
    // quote, a blank line, then the note in italic-style block ('> '
    // would suggest more quote; plain text reads cleanest in chat / docs).
    ...(h.note.trim()
      ? [
          {
            icon: "copy" as const,
            label: t("highlights.copyQuoteAndNote"),
            onClick: () => copyText(`${h.quote}\n\n— ${h.note}`, "highlights.quoteAndNoteCopied"),
          },
          {
            icon: "copy" as const,
            label: t("highlights.copyNote"),
            onClick: () => copyText(h.note, "highlights.noteCopied"),
          },
        ]
      : []),
    { separator: true },
    {
      icon: "sparkle",
      label: t("highlights.askAi"),
      onClick: () => ui.requestAi(t("highlights.askAiPrompt", { quote: h.quote }), "ask", h.bookId),
    },
    {
      icon: "text",
      label: t("highlights.editTitle"),
      onClick: () => (editingNote.value = { id: h.id, text: h.note }),
    },
    { separator: true },
    {
      swatches: HIGHLIGHT_COLORS.map((c) => ({ value: c.key, color: c.swatch })),
      current: h.color,
      onPick: (color: string) => recolor(h, color),
    },
    { separator: true },
    {
      icon: "trash",
      label: t("highlights.delete"),
      danger: true,
      onClick: () => removeHighlight(h),
    },
  ];
  menu.value = { ...anchorFromEvent(ev), items };
}
</script>

<template>
  <section
    class="list hl-pane"
    role="region"
    aria-labelledby="hl-pane-title"
    :tabindex="0"
    @keydown="onKeyDown"
  >
    <header class="list-header">
      <div class="hl-header-top">
        <h1 class="list-title" id="hl-pane-title">
          {{ t("highlights.title") }}
          <span class="count">{{ activeTab === "browse" ? rangeFiltered.length : allRows.length }}</span>
        </h1>
        <div class="hl-tabs" role="tablist" :aria-label="t('highlights.title')">
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'browse'"
            :class="['hl-tab', { active: activeTab === 'browse' }]"
            @click="activeTab = 'browse'"
          >
            {{ t("highlights.tabs.browse") }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="activeTab === 'review'"
            :class="['hl-tab', { active: activeTab === 'review' }]"
            @click="activeTab = 'review'"
          >
            {{ t("highlights.tabs.review") }}
          </button>
        </div>
      </div>
      <div v-if="activeTab === 'browse'" class="list-meta hl-list-meta">
        <button
          type="button"
          :class="`list-meta-btn ${groupByArticle ? 'on' : ''}`"
          :aria-pressed="groupByArticle"
          @click="groupByArticle = !groupByArticle"
          :title="t('highlights.groupByArticle')"
        >
          <Icon name="list" :size="12" />
          {{ t("highlights.groupByArticle") }}
        </button>
        <button
          type="button"
          :class="`list-meta-btn ${sortOrder === 'oldest' ? 'on' : ''}`"
          :aria-pressed="sortOrder === 'oldest'"
          @click="sortOrder = sortOrder === 'newest' ? 'oldest' : 'newest'"
          :title="sortOrder === 'newest' ? t('highlights.sortOldest') : t('highlights.sortNewest')"
        >
          <Icon name="sort" :size="12" />
          {{ sortOrder === 'newest' ? t('highlights.sortNewest') : t('highlights.sortOldest') }}
        </button>
        <!-- Color filter: 5 dots, click to filter to that colour, click again to clear.
             Disabled when no highlight uses that colour. -->
        <div class="hl-color-filter" role="group" :aria-label="t('highlights.filterByColor')">
          <button
            v-for="c in HIGHLIGHT_COLORS"
            :key="c.key"
            type="button"
            class="hl-color-dot"
            :class="{ on: colorFilter === c.key }"
            :style="{ '--dot': c.swatch }"
            :disabled="colorCounts[c.key] === 0"
            :aria-pressed="colorFilter === c.key"
            :title="`${t('highlights.color.' + c.key)} · ${colorCounts[c.key]}`"
            @click="colorFilter = colorFilter === c.key ? null : c.key"
          />
        </div>
        <button
          type="button"
          :class="`list-meta-btn hl-annotated-btn ${annotatedOnly ? 'on' : ''}`"
          :disabled="annotatedCount === 0 && !annotatedOnly"
          :aria-pressed="annotatedOnly"
          :title="t('highlights.filterAnnotated')"
          @click="toggleAnnotatedFilter"
        >
          <Icon name="text" :size="12" />
          {{ t("highlights.annotatedOnly") }}
          <span v-if="annotatedCount > 0" class="hl-btn-badge">{{ annotatedCount }}</span>
        </button>
        <button
          type="button"
          class="list-meta-btn hl-random-btn"
          :disabled="rangeFiltered.length === 0"
          :title="t('highlights.randomPick')"
          @click="pickRandomHighlight"
        >
          <Icon name="sparkle" :size="12" />
          {{ t("highlights.randomPick") }}
        </button>
        <!-- Time-range filter: single dropdown trigger (was 4 separate chips
             on their own "This Week" tab) — see openRangeMenu(). -->
        <button
          ref="rangeBtnRef"
          type="button"
          :class="`list-meta-btn ${activeRange !== 'all' ? 'on' : ''}`"
          @click="openRangeMenu"
        >
          <Icon name="clock" :size="12" />
          {{ rangeLabel }}
          <Icon name="chevron-down" :size="10" />
        </button>
        <label class="list-meta-search" :class="{ on: search.length > 0 }">
          <Icon name="search" :size="12" />
          <input
            v-model="search"
            type="search"
            :placeholder="t('highlights.searchPlaceholder')"
            :aria-label="t('highlights.searchPlaceholder')"
            @keydown.escape.prevent="search ? (search = '') : undefined"
          />
          <button
            v-if="search.length > 0"
            type="button"
            class="list-meta-search-clear"
            :aria-label="t('highlights.clearSearch')"
            :title="t('highlights.clearSearch')"
            @click="search = ''"
          >
            <Icon name="x" :size="11" />
          </button>
        </label>
        <div style="flex: 1" />
        <button
          type="button"
          class="list-meta-btn"
          :disabled="exportRows.length === 0"
          @click="copySelected"
          :title="t('highlights.copySelected')"
        >
          <Icon name="copy" :size="12" />
          {{ t("highlights.copySelected") }}
        </button>
        <button
          type="button"
          class="list-meta-btn hl-obsidian-btn"
          :disabled="exportRows.length === 0"
          @click="copyObsidianCallouts"
          :title="t('highlights.copyObsidian')"
        >
          <Icon name="text" :size="12" />
          {{ t("highlights.copyObsidian") }}
        </button>
        <button
          type="button"
          class="list-meta-btn"
          :disabled="exporting || exportRows.length === 0"
          @click="exportAll"
          :title="t('highlights.exportCount', { count: exportRows.length })"
        >
          <Icon name="arrow-down" :size="12" />
          {{ t("highlights.exportAll") }}
        </button>
      </div>
    </header>

    <ContextMenu
      v-if="rangeMenu"
      :x="rangeMenu.x"
      :y="rangeMenu.y"
      :items="rangeMenu.items"
      :on-close="() => (rangeMenu = null)"
    />

    <HighlightRangePopover
      :visible="showCustomPopover"
      :pos="customPopoverPos"
      v-model:from="customFrom"
      v-model:to="customTo"
      @apply="applyCustomRange"
      @close="showCustomPopover = false"
    />

    <HighlightReviewList
      v-if="activeTab === 'review'"
      :all-rows="allRows"
      @select="onSelect"
      @menu="onMenu"
      @ask-ai="(h) => ui.requestAi(t('highlights.askAiPrompt', { quote: h.quote }), 'ask', h.bookId)"
      @card="cardHighlight = $event"
    />

    <div v-else class="list-scroll">
      <!-- Bento Telemetry Strip (Scrolltide UI Screens inspiration) -->
      <HighlightsBentoStrip
        v-if="!list.isPending.value && !list.isError.value"
        :rows="allRows"
        :color-counts="colorCounts"
        :color-filter="colorFilter"
        :annotated-only="annotatedOnly"
        :active-search="search"
        @toggle-color="toggleColorFilter"
        @toggle-annotated="toggleAnnotatedFilter"
        @filter-book="toggleBookSearch"
      />

      <!-- Loading: subtle skeleton cards (mirrors ArticleList's sk-art rows). -->
      <div v-if="list.isPending.value">
        <div v-for="i in 5" :key="i" class="hl-skeleton">
          <div class="sk-bar" style="width: 92%" />
          <div class="sk-bar" style="width: 78%; height: 11px; margin-top: 7px" />
          <div class="sk-bar" style="width: 36%; height: 9px; margin-top: 12px" />
        </div>
      </div>

      <!-- Error: ArticleList-style alert glyph + retry. -->
      <div
        v-else-if="list.isError.value"
        class="empty"
        style="height: 260px"
      >
        <div class="glyph"><Icon name="alert" :size="22" /></div>
        <div>{{ t("highlights.loadError") }}</div>
        <button
          type="button"
          class="empty-retry"
          @click="list.refetch()"
          :disabled="list.isFetching.value"
        >
          <Icon name="refresh" :size="12" />
          {{ t("common.retry") }}
        </button>
      </div>

      <!-- Empty (no highlights yet, nothing filtered): mark glyph + headline + hint + CTA. -->
      <div
        v-else-if="rangeFiltered.length === 0 && debounced === '' && activeRange === 'all' && colorFilter === null && !annotatedOnly"
        class="empty hl-empty-state"
      >
        <div class="glyph"><Icon name="highlighter" :size="22" /></div>
        <div class="hl-empty-title">{{ t("highlights.empty") }}</div>
        <div class="hl-empty-hint">{{ t("highlights.emptyHint") }}</div>
        <button
          type="button"
          class="empty-retry primary"
          @click="ui.select({ kind: 'all' }, t('smart.all'))"
        >
          <Icon name="books" :size="13" />
          {{ t("highlights.goToLibrary") }}
        </button>
      </div>

      <!-- Empty (annotated-only filter excludes everything). -->
      <div
        v-else-if="rangeFiltered.length === 0 && annotatedOnly"
        class="empty"
        style="height: 260px"
      >
        <div class="glyph"><Icon name="text" :size="22" /></div>
        <div>{{ t("highlights.annotatedEmpty") }}</div>
        <button type="button" class="empty-retry" @click="annotatedOnly = false">
          <Icon name="x" :size="12" />
          {{ t("highlights.clearAnnotated") }}
        </button>
      </div>

      <!-- Empty (no search match): smaller, with a clear-search button. -->
      <div
        v-else-if="rangeFiltered.length === 0 && debounced !== ''"
        class="empty"
        style="height: 260px"
      >
        <div class="glyph"><Icon name="search" :size="22" /></div>
        <div>{{ t("highlights.searchEmpty", { q: debounced }) }}</div>
        <button type="button" class="empty-retry" @click="search = ''">
          <Icon name="x" :size="12" />
          {{ t("highlights.clearSearch") }}
        </button>
      </div>

      <!-- Empty (color filter excludes everything). -->
      <div
        v-else-if="rangeFiltered.length === 0 && colorFilter !== null"
        class="empty"
        style="height: 260px"
      >
        <div class="glyph"><Icon name="highlighter" :size="22" /></div>
        <div>{{ t("highlights.colorEmpty") }}</div>
        <button type="button" class="empty-retry" @click="colorFilter = null">
          <Icon name="x" :size="12" />
          {{ t("highlights.clearColor") }}
        </button>
      </div>

      <!-- Empty (time-range filter excludes everything, search is empty). -->
      <div
        v-else-if="rangeFiltered.length === 0"
        class="empty"
        style="height: 260px"
      >
        <div class="glyph"><Icon name="clock" :size="22" /></div>
        <div>{{ t("highlights.rangeFilter.empty") }}</div>
        <button type="button" class="empty-retry" @click="activeRange = 'all'">
          <Icon name="x" :size="12" />
          {{ t("common.cancel") }}
        </button>
      </div>

      <!-- Flat list -->
      <ul v-else-if="!groupByArticle" class="hl-list">
        <li v-for="h in rangeFiltered" :key="h.id" :data-hl-row="h.id">
          <HighlightCard
            :highlight="h"
            :selected="h.id === selectedId"
            :checkable="true"
            :selecting="isSelecting"
            :checked="checked.has(h.id)"
            @select="onSelect"
            @menu="onMenu"
            @toggle="toggleCheck"
            @filter-book="toggleBookSearch"
            @ask-ai="(hl) => ui.requestAi(t('highlights.askAiPrompt', { quote: hl.quote }), 'ask', hl.bookId)"
            @card="cardHighlight = $event"
          />
        </li>
      </ul>

      <!-- Grouped by article — sticky article header per group, cards drop the
           per-row article title (it'd just repeat the group header). -->
      <div v-else>
        <section v-for="g in grouped" :key="g.bookId" class="hl-group">
          <header class="hl-group-head">
            <span class="hl-group-title">{{ g.bookTitle }}</span>
            <span class="hl-group-count">{{ g.items.length }}</span>
          </header>
          <ul class="hl-list">
            <li v-for="h in g.items" :key="h.id" :data-hl-row="h.id">
              <HighlightCard
                :highlight="h"
                :hide-article="true"
                :selected="h.id === selectedId"
                :checkable="true"
                :selecting="isSelecting"
                :checked="checked.has(h.id)"
                @select="onSelect"
                @menu="onMenu"
                @toggle="toggleCheck"
                @ask-ai="(hl) => ui.requestAi(t('highlights.askAiPrompt', { quote: hl.quote }), 'ask', hl.bookId)"
                @card="cardHighlight = $event"
              />
            </li>
          </ul>
        </section>
      </div>
    </div>

    <!-- Multi-select action bar — floats bottom-center while ≥1 card is
         checked (browse tab only; the review tab's cards aren't checkable). -->
    <Transition name="hlsel-pop">
      <div
        v-if="isSelecting && activeTab === 'browse'"
        class="hlsel-bar"
        role="toolbar"
        :aria-label="t('highlights.selectedCount', { count: checked.size })"
      >
        <span class="hlsel-count">{{ t("highlights.selectedCount", { count: checked.size }) }}</span>
        <button type="button" class="s-btn" @click="selectAllVisible">
          {{ t("highlights.selectAll") }}
        </button>
        <button type="button" class="s-btn" @click="copySelected">
          <Icon name="copy" :size="12" />
          {{ t("highlights.copySelected") }}
        </button>
        <button type="button" class="s-btn hlsel-del" @click="removeChecked">
          <Icon name="trash" :size="12" />
          {{ t("highlights.deleteSelected") }}
        </button>
        <button
          type="button"
          class="hlsel-close"
          :title="t('common.cancel')"
          :aria-label="t('common.cancel')"
          @click="clearChecks"
        >
          <Icon name="x" :size="13" />
        </button>
      </div>
    </Transition>

    <ContextMenu
      v-if="menu"
      :x="menu.x"
      :y="menu.y"
      :items="menu.items"
      :on-close="() => (menu = null)"
    />

    <Teleport to="body">
      <div v-if="editingNote" class="modal-backdrop" @click.self="editingNote = null">
        <div
          ref="noteDialogRef"
          class="modal"
          role="dialog"
          aria-modal="true"
          :aria-label="t('highlights.editTitle')"
          @click.stop
        >
          <h2>{{ t("highlights.editTitle") }}</h2>
          <textarea
            class="hl-note-input"
            v-model="editingNote.text"
            :placeholder="t('highlights.notePlaceholder')"
            :aria-label="t('highlights.notePlaceholder')"
            rows="5"
          />
          <div class="modal-actions">
            <button type="button" class="s-btn" @click="editingNote = null">{{ t("common.cancel") }}</button>
            <button type="button" class="s-btn primary" @click="saveNote">{{ t("common.save") }}</button>
          </div>
        </div>
      </div>
    </Teleport>

    <QuoteCardModal
      v-if="cardHighlight"
      :quote="cardHighlight.quote"
      :note="cardHighlight.note"
      :book-title="cardHighlight.bookTitle"
      :chapter-title="cardHighlight.chapterTitle"
      @close="cardHighlight = null"
    />
  </section>
</template>
