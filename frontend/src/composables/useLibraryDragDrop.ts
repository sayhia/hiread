import { ref, type Ref } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import * as api from "../api";
import { reportError } from "../stores/toasts";
import type { Collection, Tag } from "../types";

export type DragKind = "collection" | "tag";

export interface DragState {
  kind: DragKind;
  id: number;
  overId: number | null;
  below: boolean;
}

/**
 * Handles drag-and-drop reordering for user shelves and tags in the sidebar,
 * as well as dropping books from the library grid onto shelves or tags.
 */
export function useLibraryDragDrop(
  collectionsData: Ref<Collection[] | undefined>,
  tagsData: Ref<Tag[] | undefined>,
  invalidateShelves: () => void,
) {
  const qc = useQueryClient();
  const drag = ref<DragState | null>(null);
  const bookDropOver = ref<{ kind: DragKind; id: number } | null>(null);

  const rowsOf = (kind: DragKind): { id: number }[] =>
    (kind === "collection" ? collectionsData.value : tagsData.value) ?? [];

  function onDragStart(kind: DragKind, id: number, ev: DragEvent): void {
    drag.value = { kind, id, overId: null, below: false };
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = "move";
      ev.dataTransfer.setData("text/plain", String(id));
    }
  }

  function isBookDrag(ev: DragEvent): boolean {
    return Array.from(ev.dataTransfer?.types ?? []).includes("application/x-hiread-book");
  }

  function onDragOver(kind: DragKind, id: number, ev: DragEvent): void {
    if (isBookDrag(ev)) {
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
      bookDropOver.value = { kind, id };
      return;
    }
    const d = drag.value;
    if (!d || d.kind !== kind) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
    const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    drag.value = { ...d, overId: id, below: ev.clientY > box.top + box.height / 2 };
  }

  function onBookDragLeave(kind: DragKind, id: number, ev: DragEvent): void {
    if (bookDropOver.value?.kind !== kind || bookDropOver.value.id !== id) return;
    const next = ev.relatedTarget as Node | null;
    if (!next || !(ev.currentTarget as HTMLElement).contains(next)) {
      bookDropOver.value = null;
    }
  }

  function dropEdge(kind: DragKind, id: number): "above" | "below" | null {
    const d = drag.value;
    if (!d || d.kind !== kind || d.overId !== id || d.id === id) return null;
    return d.below ? "below" : "above";
  }

  function clearDrag(): void {
    drag.value = null;
    bookDropOver.value = null;
  }

  async function onDrop(kind: DragKind, targetId: number, ev?: DragEvent): Promise<void> {
    bookDropOver.value = null;
    const bookRaw = ev?.dataTransfer?.getData("application/x-hiread-book")
      || ev?.dataTransfer?.getData("text/plain")
      || "";
    const bookId = bookRaw.startsWith("book:") ? Number(bookRaw.slice(5)) : Number(bookRaw);
    if (Number.isFinite(bookId) && bookId > 0 && !drag.value) {
      try {
        if (kind === "collection") await api.setBookCollection(bookId, targetId);
        else await api.setBookTag(bookId, targetId, true);
        invalidateShelves();
      } catch (e) {
        reportError(e);
      }
      return;
    }

    const d = drag.value;
    drag.value = null;
    if (!d || d.kind !== kind || d.id === targetId) return;

    const rows = rowsOf(kind);
    const ids = rows.map((r) => r.id).filter((id) => id !== d.id);
    const at = ids.indexOf(targetId);
    if (at === -1) return;
    ids.splice(d.below ? at + 1 : at, 0, d.id);

    const key = kind === "collection" ? ["collections"] : ["tags"];
    const byId = new Map(rows.map((r) => [r.id, r]));
    qc.setQueryData(
      key,
      ids.map((id) => byId.get(id)),
    );
    try {
      await (kind === "collection" ? api.reorderCollections(ids) : api.reorderTags(ids));
    } catch (e) {
      reportError(e);
    } finally {
      qc.invalidateQueries({ queryKey: key });
    }
  }

  return {
    drag,
    bookDropOver,
    onDragStart,
    onDragOver,
    onBookDragLeave,
    dropEdge,
    onDrop,
    clearDrag,
  };
}
