import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComponentPublicInstance, type Ref } from "vue";
import { useVirtualizer } from "@tanstack/vue-virtual";
import { useUi } from "../stores/ui";
import type { Book } from "../types";

const MIN_CARD = 152;

export interface LibraryGridOptions {
  gridRef: Ref<HTMLElement | null>;
  list: Ref<Book[]>;
  debouncedFilter: Ref<string>;
  focusedId: Ref<number | null>;
  hasNextPage: Ref<boolean>;
  isFetchingNextPage: Ref<boolean>;
  fetchNextPage: () => Promise<unknown>;
  onRemoveBook: (book: Book) => void;
}

/**
 * Manages the virtualized library grid/list layout, throttled ResizeObserver
 * column count measurement, infinite scrolling triggers, and keyboard arrow
 * navigation across rows and columns.
 */
export function useLibraryGrid(opts: LibraryGridOptions) {
  const ui = useUi();
  const measuredCols = ref(1);
  const cols = computed(() => (ui.viewMode === "list" ? 1 : measuredCols.value));
  const rowTracks = computed(() =>
    ui.viewMode === "list" ? "1fr" : `repeat(${cols.value}, minmax(0, 1fr))`,
  );

  let colObserver: ResizeObserver | null = null;
  let colRaf = 0;

  function measureCols(): void {
    const el = opts.gridRef.value;
    if (!el || ui.viewMode === "list") return;
    const gap = parseFloat(getComputedStyle(el).getPropertyValue("--list-px")) || 16;
    const width = Math.max(0, el.clientWidth - gap * 2);
    measuredCols.value = Math.max(1, Math.floor((width + gap) / (MIN_CARD + gap)));
  }

  const virtualizer = useVirtualizer<HTMLElement, HTMLElement>(
    computed(() => ({
      count: Math.ceil(opts.list.value.length / Math.max(1, cols.value)),
      getScrollElement: () => opts.gridRef.value,
      estimateSize: () => (ui.viewMode === "list" ? 56 : 280),
      overscan: 3,
      getItemKey: (index) => {
        const id = opts.list.value[index * Math.max(1, cols.value)]?.id ?? `row-${index}`;
        return `${ui.viewMode}:${ui.density}:${cols.value}:${id}`;
      },
      measureElement: (el) => el.offsetHeight,
    })),
  );

  watch([() => ui.viewMode, () => ui.density], async () => {
    measureCols();
    if (opts.gridRef.value) opts.gridRef.value.scrollTop = 0;
    await nextTick();
    virtualizer.value.measure();
    requestAnimationFrame(() => virtualizer.value.measure());
  });

  const virtualRows = computed(() => (opts.gridRef.value ? virtualizer.value.getVirtualItems() : []));
  const virtualTotal = computed(() => (opts.gridRef.value ? virtualizer.value.getTotalSize() + 40 : 0));

  watch(virtualRows, (rows) => {
    if (!rows.length || !opts.hasNextPage.value || opts.isFetchingNextPage.value) return;
    const last = rows[rows.length - 1];
    const rowCount = Math.ceil(opts.list.value.length / Math.max(1, cols.value));
    if (last.index >= rowCount - 4) void opts.fetchNextPage();
  });

  watch(
    [opts.debouncedFilter, opts.hasNextPage, opts.isFetchingNextPage],
    ([q, more, busy]) => {
      if (q && more && !busy) void opts.fetchNextPage();
    },
  );

  const rowBooks = (row: number): Book[] => {
    const start = row * cols.value;
    return opts.list.value.slice(start, start + cols.value);
  };

  function rowSig(row: number): string {
    return rowBooks(row)
      .map((b) =>
        [
          b.id,
          b.isFavorite ? 1 : 0,
          b.isFinished ? 1 : 0,
          Math.round(b.percent * 1000),
          b.title,
          b.author ?? "",
          b.collectionId ?? "",
          (b.tags ?? []).map((tg) => tg.id).join(","),
        ].join(":"),
      )
      .join("|");
  }

  function measureRow(el: Element | ComponentPublicInstance | null): void {
    if (el instanceof HTMLElement) virtualizer.value.measureElement(el);
  }

  function openFocused(id: number): void {
    opts.focusedId.value = id;
    ui.openBook(id);
  }

  function focusAt(index: number): void {
    const book = opts.list.value[index];
    if (!book) return;
    opts.focusedId.value = book.id;
    virtualizer.value.scrollToIndex(Math.floor(index / Math.max(1, cols.value)), { align: "auto" });
  }

  function onLibraryKeydown(e: KeyboardEvent): void {
    if (ui.middlePane !== "library") return;
    if (ui.selectedBookId != null || document.querySelector(".reader-overlay")) return;
    if (document.querySelector(".settings-backdrop, .cp-backdrop, .modal-backdrop, .ctx-menu, .tag-picker, .hl-popover, .image-viewer")) return;
    const t = e.target;
    if (t instanceof HTMLElement && t.closest("input, textarea, select, [contenteditable]")) return;
    const n = opts.list.value.length;
    if (n === 0) return;

    if (e.key === "Enter") {
      if (opts.focusedId.value != null) {
        e.preventDefault();
        ui.openBook(opts.focusedId.value);
      }
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      focusAt(0);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      focusAt(n - 1);
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      const book = opts.list.value.find((b) => b.id === opts.focusedId.value);
      if (book) {
        e.preventDefault();
        opts.onRemoveBook(book);
      }
      return;
    }
    const dirs: Record<string, string> = {
      ArrowLeft: "left",
      ArrowRight: "right",
      ArrowUp: "up",
      ArrowDown: "down",
    };
    const dir = dirs[e.key];
    if (!dir) return;
    const c = cols.value;
    if (c < 1) return;
    let cur = opts.list.value.findIndex((b) => b.id === opts.focusedId.value);
    if (cur < 0) cur = 0;
    const row = Math.floor(cur / c);
    const col = cur % c;
    let target = -1;
    if (dir === "left" && col > 0) target = cur - 1;
    else if (dir === "right" && col < c - 1 && cur + 1 < n) target = cur + 1;
    else if (dir === "up" && row > 0) target = cur - c;
    else if (dir === "down" && row < Math.ceil(n / c) - 1) target = Math.min(cur + c, n - 1);
    if (target < 0) return;
    e.preventDefault();
    focusAt(target);
  }

  onMounted(() => {
    window.addEventListener("keydown", onLibraryKeydown);
    measureCols();
    if (opts.gridRef.value) {
      colObserver = new ResizeObserver(() => {
        cancelAnimationFrame(colRaf);
        colRaf = requestAnimationFrame(measureCols);
      });
      colObserver.observe(opts.gridRef.value);
    }
    virtualizer.value._willUpdate();
  });

  onBeforeUnmount(() => {
    window.removeEventListener("keydown", onLibraryKeydown);
    colObserver?.disconnect();
    cancelAnimationFrame(colRaf);
  });

  return {
    cols,
    rowTracks,
    virtualRows,
    virtualTotal,
    rowBooks,
    rowSig,
    measureRow,
    openFocused,
    focusAt,
  };
}
