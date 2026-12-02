<script setup lang="ts">
// Left column: the icon rail (smart shelves + global actions) and the panel
// beneath it (user shelves and tags). The rail is always visible; the panel is
// what the resize handle in App.vue sizes.

import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import * as api from "../api";
import { useUi } from "../stores/ui";
import { isMac, modCombo } from "../lib/platform";
import { safeGet, safeSet } from "../lib/storage";
import { reportError, withUndo } from "../stores/toasts";
import { pendingCollectionDeletes, pendingTagDeletes } from "../lib/pendingDeletes";
import { TAG_PALETTE, tagColor } from "../lib/tagColors";
import { useLibraryDragDrop } from "../composables/useLibraryDragDrop";
import type { Collection, LibraryQuery, Tag } from "../types";
import ContextMenu, { type MenuEntry } from "./ContextMenu.vue";
import Icon from "./Icon.vue";
import PromptDialog from "./PromptDialog.vue";

const emit = defineEmits<{
  (e: "add-books"): void;
  (e: "open-settings"): void;
  (e: "search-click"): void;
  (e: "select-highlights"): void;
  (e: "select-stats"): void;
  (e: "ai-assistant"): void;
}>();

const { t } = useI18n();
const ui = useUi();
const qc = useQueryClient();

const counts = useQuery({ queryKey: ["libraryCounts"], queryFn: api.libraryCounts, staleTime: 30_000 });
const collections = useQuery({ queryKey: ["collections"], queryFn: api.listCollections, staleTime: 30_000 });
const tags = useQuery({ queryKey: ["tags"], queryFn: api.listTags, staleTime: 30_000 });

const showCounts = computed(() => ui.prefs.showSidebarCounts);
const isHighlightsPane = computed(() => ui.middlePane === "highlights");
const isStatsPane = computed(() => ui.middlePane === "stats");

const sbFilter = ref("");
const totalShelvesAndTags = computed(
  () => (collections.data.value?.length ?? 0) + (tags.data.value?.length ?? 0),
);
const filteredCollections = computed(() => {
  const list = collections.data.value ?? [];
  const q = sbFilter.value.trim().toLowerCase();
  return q ? list.filter((c) => c.name.toLowerCase().includes(q)) : list;
});
const filteredTags = computed(() => {
  const list = tags.data.value ?? [];
  const q = sbFilter.value.trim().toLowerCase();
  return q ? list.filter((tg) => tg.name.toLowerCase().includes(q)) : list;
});
const completionPct = computed(() => {
  const c = counts.data.value;
  if (!c || !c.all) return 0;
  return Math.round((c.finished / c.all) * 100);
});

const shelvesCollapsed = ref(safeGet("sidebar.shelvesCollapsed") === "1");
const tagsCollapsed = ref(safeGet("sidebar.tagsCollapsed") === "1");
const showShelves = computed(() => !shelvesCollapsed.value || !!sbFilter.value.trim());
const showTags = computed(() => !tagsCollapsed.value || !!sbFilter.value.trim());

function toggleShelves() {
  shelvesCollapsed.value = !shelvesCollapsed.value;
  safeSet("sidebar.shelvesCollapsed", shelvesCollapsed.value ? "1" : "0");
}

function toggleTags() {
  tagsCollapsed.value = !tagsCollapsed.value;
  safeSet("sidebar.tagsCollapsed", tagsCollapsed.value ? "1" : "0");
}

const newShelf = ref(false);
const newTag = ref(false);
const renaming = ref<Collection | null>(null);
const renamingTag = ref<Tag | null>(null);
const menu = ref<{ x: number; y: number; items: MenuEntry[] } | null>(null);

function isActive(q: LibraryQuery): boolean {
  if (ui.middlePane !== "library") return false;
  if (ui.query.kind !== q.kind) return false;
  const a = "value" in ui.query ? ui.query.value : null;
  const b = "value" in q ? q.value : null;
  return a === b;
}

function selectQuery(q: LibraryQuery, label: string) {
  ui.select(q, label);
}

function invalidateShelves() {
  qc.invalidateQueries({ queryKey: ["collections"] });
  qc.invalidateQueries({ queryKey: ["tags"] });
  qc.invalidateQueries({ queryKey: ["books"] });
}

const {
  drag,
  bookDropOver,
  onDragStart,
  onDragOver,
  onBookDragLeave,
  dropEdge,
  onDrop,
  clearDrag,
} = useLibraryDragDrop(collections.data, tags.data, invalidateShelves);

function createShelf(name: string) {
  api.createCollection(name).then(invalidateShelves).catch(reportError);
}

function createTag(name: string) {
  api.createTag(name).then(invalidateTags).catch(reportError);
}

function renameShelf(name: string) {
  const target = renaming.value;
  renaming.value = null;
  if (!target) return;
  api.renameCollection(target.id, name).then(invalidateShelves).catch(reportError);
}

function invalidateTags() {
  qc.invalidateQueries({ queryKey: ["tags"] });
  // A tag's name and colour show on every book card that carries it.
  qc.invalidateQueries({ queryKey: ["books"] });
}

function renameTag(name: string) {
  const target = renamingTag.value;
  renamingTag.value = null;
  if (!target) return;
  api.renameTag(target.id, name).then(invalidateTags).catch(reportError);
}

function recolourTag(tag: Tag, color: string) {
  api.setTagColor(tag.id, color).then(invalidateTags).catch(reportError);
}

/** Deleting a shelf keeps its books — only the grouping goes — so it needs no
 *  confirmation, just an undo window. */
function deleteShelf(shelf: Collection) {
  withUndo({
    text: t("sidebar.shelfDeleted", { name: shelf.name }),
    apply: () => {
      pendingCollectionDeletes.add(shelf.id);
      if (isActive({ kind: "collection", value: shelf.id })) {
        ui.select({ kind: "all" }, t("smart.all"));
      }
      qc.invalidateQueries({ queryKey: ["collections"] });
    },
    revert: () => {
      pendingCollectionDeletes.delete(shelf.id);
      qc.invalidateQueries({ queryKey: ["collections"] });
    },
    commit: () => {
      api
        .deleteCollection(shelf.id)
        .catch(reportError)
        .finally(() => {
          pendingCollectionDeletes.delete(shelf.id);
          invalidateShelves();
        });
    },
  });
}

function deleteTag(tag: Tag) {
  withUndo({
    text: t("sidebar.tagDeleted", { name: tag.name }),
    apply: () => {
      pendingTagDeletes.add(tag.id);
      if (isActive({ kind: "tag", value: tag.id })) ui.select({ kind: "all" }, t("smart.all"));
      qc.invalidateQueries({ queryKey: ["tags"] });
    },
    revert: () => {
      pendingTagDeletes.delete(tag.id);
      qc.invalidateQueries({ queryKey: ["tags"] });
    },
    commit: () => {
      api
        .deleteTag(tag.id)
        .catch(reportError)
        .finally(() => {
          pendingTagDeletes.delete(tag.id);
          qc.invalidateQueries({ queryKey: ["tags"] });
          qc.invalidateQueries({ queryKey: ["books"] });
        });
    },
  });
}

function shelfMenu(ev: MouseEvent, shelf: Collection) {
  menu.value = {
    x: ev.clientX,
    y: ev.clientY,
    items: [
      { icon: "text", label: t("common.rename"), onClick: () => (renaming.value = shelf) },
      { icon: "trash", label: t("common.delete"), danger: true, onClick: () => deleteShelf(shelf) },
    ],
  };
}

function tagMenu(ev: MouseEvent, tag: Tag) {
  menu.value = {
    x: ev.clientX,
    y: ev.clientY,
    items: [
      { icon: "text", label: t("common.rename"), onClick: () => (renamingTag.value = tag) },
      {
        swatches: Object.entries(TAG_PALETTE).map(([value, color]) => ({ value, color })),
        current: tag.color,
        onPick: (color: string) => recolourTag(tag, color),
      },
      { separator: true },
      { icon: "trash", label: t("common.delete"), danger: true, onClick: () => deleteTag(tag) },
    ],
  };
}
</script>

<template>
  <div class="sidebar" role="navigation">
    <div v-if="isMac" class="titlebar" data-tauri-drag-region />

    <!-- Icon rail: brand mark, smart shelves, and global actions -->
    <div class="rail">
      <div class="rail-brand">
        <img class="rail-brand-mark" :src="ui.iconSrc" alt="Hiread" />
      </div>

      <div class="rail-nav">
        <button
          type="button"
          class="rail-item"
          :class="{ active: isActive({ kind: 'all' }) }"
          :aria-current="isActive({ kind: 'all' }) || undefined"
          :title="t('smart.all')"
          :aria-label="t('smart.all')"
          @click="selectQuery({ kind: 'all' }, t('smart.all'))"
        >
          <Icon name="books" :size="18" />
        </button>
        <button
          type="button"
          class="rail-item"
          :class="{ active: isActive({ kind: 'reading' }) }"
          :aria-current="isActive({ kind: 'reading' }) || undefined"
          :title="t('smart.reading')"
          :aria-label="t('smart.reading')"
          @click="selectQuery({ kind: 'reading' }, t('smart.reading'))"
        >
          <Icon name="book" :size="18" />
        </button>
        <button
          type="button"
          class="rail-item"
          :class="{ active: isActive({ kind: 'favorite' }) }"
          :aria-current="isActive({ kind: 'favorite' }) || undefined"
          :title="t('smart.favorite')"
          :aria-label="t('smart.favorite')"
          @click="selectQuery({ kind: 'favorite' }, t('smart.favorite'))"
        >
          <Icon name="star" :size="18" />
        </button>
        <button
          type="button"
          class="rail-item"
          :class="{ active: isActive({ kind: 'finished' }) }"
          :aria-current="isActive({ kind: 'finished' }) || undefined"
          :title="t('smart.finished')"
          :aria-label="t('smart.finished')"
          @click="selectQuery({ kind: 'finished' }, t('smart.finished'))"
        >
          <Icon name="check-all" :size="18" />
        </button>
        <button
          class="rail-item"
          :class="{ active: isHighlightsPane }"
          :aria-current="isHighlightsPane || undefined"
          :title="t('smart.highlights')"
          :aria-label="t('smart.highlights')"
          type="button"
          @click="emit('select-highlights')"
        >
          <Icon name="highlighter" :size="18" />
        </button>
        <button
          class="rail-item"
          :class="{ active: isStatsPane }"
          :aria-current="isStatsPane || undefined"
          :title="t('smart.stats')"
          :aria-label="t('smart.stats')"
          type="button"
          @click="emit('select-stats')"
        >
          <Icon name="chart" :size="18" />
        </button>
      </div>

      <div class="rail-spacer" />

      <div class="rail-foot">
        <button
          type="button"
          class="rail-item"
          :title="t('library.addBooks')"
          :aria-label="t('library.addBooks')"
          @click="emit('add-books')"
        >
          <Icon name="plus" :size="18" />
        </button>
        <button
          type="button"
          class="rail-item"
          :title="t('ai.title')"
          :aria-label="t('ai.title')"
          @click="emit('ai-assistant')"
        >
          <Icon name="sparkle" :size="18" />
        </button>
        <button
          type="button"
          class="rail-item"
          :title="`${t('sidebar.settings')} (${modCombo(',')})`"
          :aria-label="t('sidebar.settings')"
          @click="emit('open-settings')"
        >
          <Icon name="settings" :size="18" />
        </button>
      </div>
    </div>

    <!-- Shelves / tags panel -->
    <div class="sidebar-panel">
      <div class="sb-brand">
        <span class="sb-brand-name">{{ t("app.name") }}</span>
      </div>

      <button type="button" class="sidebar-search" @click="emit('search-click')">
        <Icon name="search" :size="13" />
        <span>{{ t("sidebar.search") }}</span>
        <kbd>{{ modCombo("K") }}</kbd>
      </button>

      <div class="sidebar-scroll">
        <div class="sb-browse">
          <div class="sb-section-title">{{ t("sidebar.browse") }}</div>
          <button
            type="button"
            class="sb-item"
            :class="{ active: isActive({ kind: 'all' }) }"
            @click="selectQuery({ kind: 'all' }, t('smart.all'))"
          >
            <span class="sb-ico"><Icon name="books" :size="15" /></span>
            <span class="sb-label">{{ t("smart.all") }}</span>
            <span v-if="showCounts && counts.data.value?.all" class="sb-count">{{ counts.data.value.all }}</span>
          </button>
          <button
            type="button"
            class="sb-item"
            :class="{ active: isActive({ kind: 'reading' }) }"
            @click="selectQuery({ kind: 'reading' }, t('smart.reading'))"
          >
            <span class="sb-ico"><Icon name="book" :size="15" /></span>
            <span class="sb-label">{{ t("smart.reading") }}</span>
            <span v-if="showCounts && counts.data.value?.reading" class="sb-count">{{ counts.data.value.reading }}</span>
          </button>
          <button
            type="button"
            class="sb-item"
            :class="{ active: isActive({ kind: 'favorite' }) }"
            @click="selectQuery({ kind: 'favorite' }, t('smart.favorite'))"
          >
            <span class="sb-ico"><Icon name="star" :size="15" /></span>
            <span class="sb-label">{{ t("smart.favorite") }}</span>
            <span v-if="showCounts && counts.data.value?.favorite" class="sb-count">{{ counts.data.value.favorite }}</span>
          </button>
          <button
            type="button"
            class="sb-item"
            :class="{ active: isActive({ kind: 'finished' }) }"
            @click="selectQuery({ kind: 'finished' }, t('smart.finished'))"
          >
            <span class="sb-ico"><Icon name="check-all" :size="15" /></span>
            <span class="sb-label">{{ t("smart.finished") }}</span>
            <span v-if="showCounts && counts.data.value?.finished" class="sb-count">{{ counts.data.value.finished }}</span>
          </button>
          <button
            type="button"
            class="sb-item"
            :class="{ active: isHighlightsPane }"
            @click="emit('select-highlights')"
          >
            <span class="sb-ico"><Icon name="highlighter" :size="15" /></span>
            <span class="sb-label">{{ t("smart.highlights") }}</span>
          </button>
          <button
            type="button"
            class="sb-item"
            :class="{ active: isStatsPane }"
            @click="emit('select-stats')"
          >
            <span class="sb-ico"><Icon name="chart" :size="15" /></span>
            <span class="sb-label">{{ t("smart.stats") }}</span>
          </button>
        </div>

        <label v-if="totalShelvesAndTags >= 6 || sbFilter" class="sb-filter-wrap">
          <Icon name="search" :size="11" />
          <input
            v-model="sbFilter"
            type="search"
            class="sb-filter-input"
            :placeholder="t('sidebar.filterShelves')"
            :aria-label="t('sidebar.filterShelves')"
            @keydown.escape.stop.prevent="sbFilter = ''"
          />
          <button
            v-if="sbFilter"
            type="button"
            class="sb-filter-clear"
            :aria-label="t('library.clearSearch')"
            @click="sbFilter = ''"
          >
            <Icon name="x" :size="10" />
          </button>
        </label>

        <div class="sb-section-title">
          <button
            type="button"
            class="sb-section-toggle"
            data-section="shelves"
            :aria-expanded="showShelves"
            @click="toggleShelves"
          >
            <Icon name="chevron-down" :size="11" class="sb-section-chev" :class="{ collapsed: !showShelves }" />
            <span>{{ t("sidebar.shelves") }}</span>
          </button>
          <span class="sb-section-actions">
            <button type="button" :title="t('sidebar.newShelf')" :aria-label="t('sidebar.newShelf')" @click="newShelf = true">
              <Icon name="plus" :size="13" />
            </button>
          </span>
        </div>

        <template v-if="showShelves">
          <button
            v-if="!collections.data.value?.length"
            type="button"
            class="sb-empty sb-empty-card"
            @click="newShelf = true"
          >
            <Icon name="plus" :size="12" />
            <span>{{ t("sidebar.noShelves") }}</span>
          </button>
          <button
            type="button"
            v-for="c in filteredCollections"
            :key="c.id"
            class="sb-item"
            :class="[
              { active: isActive({ kind: 'collection', value: c.id }), dragging: drag?.id === c.id && drag?.kind === 'collection' },
              { 'drop-book': bookDropOver?.kind === 'collection' && bookDropOver?.id === c.id },
              dropEdge('collection', c.id) ? `drop-${dropEdge('collection', c.id)}` : '',
            ]"
            draggable="true"
            @dragstart="onDragStart('collection', c.id, $event)"
            @dragover="onDragOver('collection', c.id, $event)"
            @dragleave="onBookDragLeave('collection', c.id, $event)"
            @drop.prevent="onDrop('collection', c.id, $event)"
            @dragend="clearDrag"
            @click="selectQuery({ kind: 'collection', value: c.id }, c.name)"
            @dblclick.stop="renaming = c"
            @contextmenu.prevent="shelfMenu($event, c)"
          >
            <span class="sb-ico"><Icon name="folder" :size="15" /></span>
            <span class="sb-label">{{ c.name }}</span>
            <span v-if="showCounts && c.bookCount" class="sb-count">{{ c.bookCount }}</span>
          </button>
        </template>

        <div class="sb-section-title">
          <button
            type="button"
            class="sb-section-toggle"
            data-section="tags"
            :aria-expanded="showTags"
            @click="toggleTags"
          >
            <Icon name="chevron-down" :size="11" class="sb-section-chev" :class="{ collapsed: !showTags }" />
            <span>{{ t("sidebar.tags") }}</span>
          </button>
          <span class="sb-section-actions">
            <button type="button" :title="t('sidebar.newTag')" :aria-label="t('sidebar.newTag')" @click="newTag = true">
              <Icon name="plus" :size="13" />
            </button>
          </span>
        </div>
        <template v-if="showTags">
          <button
            v-if="!tags.data.value?.length"
            type="button"
            class="sb-empty sb-empty-card"
            @click="newTag = true"
          >
            <Icon name="plus" :size="12" />
            <span>{{ t("sidebar.noTags") }}</span>
          </button>
          <template v-if="filteredTags.length">
            <button
              type="button"
              v-for="tg in filteredTags"
              :key="tg.id"
              class="sb-item"
              :class="[
                { active: isActive({ kind: 'tag', value: tg.id }), dragging: drag?.id === tg.id && drag?.kind === 'tag' },
                { 'drop-book': bookDropOver?.kind === 'tag' && bookDropOver?.id === tg.id },
                dropEdge('tag', tg.id) ? `drop-${dropEdge('tag', tg.id)}` : '',
              ]"
              draggable="true"
              @dragstart="onDragStart('tag', tg.id, $event)"
              @dragover="onDragOver('tag', tg.id, $event)"
              @dragleave="onBookDragLeave('tag', tg.id, $event)"
              @drop.prevent="onDrop('tag', tg.id, $event)"
              @dragend="clearDrag"
              @click="selectQuery({ kind: 'tag', value: tg.id }, tg.name)"
              @dblclick.stop="renamingTag = tg"
              @contextmenu.prevent="tagMenu($event, tg)"
            >
              <span class="sb-ico"><span class="tag-dot" :style="{ background: tagColor(tg.color) }" /></span>
              <span class="sb-label">{{ tg.name }}</span>
              <span v-if="showCounts && tg.bookCount" class="sb-count">{{ tg.bookCount }}</span>
            </button>
          </template>
        </template>
      </div>

      <div v-if="showCounts && counts.data.value" class="sidebar-stats-foot">
        <div
          v-if="counts.data.value.all > 0"
          class="sidebar-stats-progress"
          aria-hidden="true"
        >
          <div class="sidebar-stats-progress-fill" :style="{ width: `${completionPct}%` }" />
        </div>
        <button
          type="button"
          class="sidebar-stat-item"
          :class="{ active: isActive({ kind: 'all' }) }"
          :title="t('smart.all')"
          :aria-label="t('smart.all')"
          @click="selectQuery({ kind: 'all' }, t('smart.all'))"
        >
          <span class="sidebar-stat-val">{{ counts.data.value.all ?? 0 }}</span>
          <span class="sidebar-stat-lbl">{{ t('studio.library') }}</span>
        </button>
        <div class="sidebar-stat-sep" aria-hidden="true" />
        <button
          type="button"
          class="sidebar-stat-item"
          :class="{ active: isActive({ kind: 'reading' }) }"
          :title="t('smart.reading')"
          :aria-label="t('smart.reading')"
          @click="selectQuery({ kind: 'reading' }, t('smart.reading'))"
        >
          <span class="sidebar-stat-val">{{ counts.data.value.reading ?? 0 }}</span>
          <span class="sidebar-stat-lbl">{{ t('smart.reading') }}</span>
        </button>
        <div class="sidebar-stat-sep" aria-hidden="true" />
        <button
          type="button"
          class="sidebar-stat-item"
          :class="{ active: isActive({ kind: 'finished' }) }"
          :title="t('smart.finished')"
          :aria-label="t('smart.finished')"
          @click="selectQuery({ kind: 'finished' }, t('smart.finished'))"
        >
          <span class="sidebar-stat-val">{{ counts.data.value.finished ?? 0 }}</span>
          <span class="sidebar-stat-lbl">{{ t('smart.finished') }}</span>
        </button>
      </div>
    </div>

    <ContextMenu
      v-if="menu"
      :x="menu.x"
      :y="menu.y"
      :items="menu.items"
      :on-close="() => (menu = null)"
    />

    <PromptDialog
      v-if="newShelf"
      :title="t('sidebar.newShelfTitle')"
      :placeholder="t('sidebar.shelfNamePlaceholder')"
      @submit="(v: string) => { createShelf(v); newShelf = false; }"
      @cancel="newShelf = false"
    />

    <PromptDialog
      v-if="newTag"
      :title="t('sidebar.newTagTitle')"
      :placeholder="t('sidebar.tagNamePlaceholder')"
      @submit="(v: string) => { createTag(v); newTag = false; }"
      @cancel="newTag = false"
    />

    <PromptDialog
      v-if="renaming"
      :title="t('sidebar.renameShelfTitle')"
      :placeholder="t('sidebar.shelfNamePlaceholder')"
      :initial="renaming.name"
      @submit="renameShelf"
      @cancel="renaming = null"
    />

    <PromptDialog
      v-if="renamingTag"
      :title="t('sidebar.renameTagTitle')"
      :placeholder="t('sidebar.tagNamePlaceholder')"
      :initial="renamingTag.name"
      @submit="renameTag"
      @cancel="renamingTag = null"
    />
  </div>
</template>
