<script setup lang="ts">
// Floating tag editor: toggle existing tags on an article, or create a new one
// and attach it in a single step. Stays open across toggles.

import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import * as api from "../api";
import { useDismiss } from "../composables/useDismiss";
import { reportError } from "../stores/toasts";
import { tagColor } from "../lib/tagColors";
import { clampToViewport } from "../lib/viewport";
import type { Tag } from "../types";
import Icon from "./Icon.vue";

const props = defineProps<{
  bookId: number;
  /** Ids of tags already attached to the article. */
  attached: number[];
  /** Anchor point (viewport coords) the popover opens from. */
  x: number;
  y: number;
  onClose: () => void;
}>();

const { t } = useI18n();
const qc = useQueryClient();
const ref_ = ref<HTMLDivElement>();
const draft = ref("");
const filterText = ref("");

const tags = useQuery({ queryKey: ["tags"], queryFn: api.listTags, staleTime: 30_000 });
const book = useQuery({
  queryKey: computed(() => ["book", props.bookId] as const),
  queryFn: () => api.getBook(props.bookId),
  staleTime: 30_000,
});
const tagList = computed(() => tags.data.value ?? []);
const filteredTags = computed(() => {
  const q = filterText.value.trim().toLowerCase();
  if (!q) return tagList.value;
  return tagList.value.filter((tg) => tg.name.toLowerCase().includes(q));
});
const canQuickCreateFromFilter = computed(() => {
  const q = filterText.value.trim();
  if (!q) return false;
  const lower = q.toLowerCase();
  return !tagList.value.some((tg) => tg.name.toLowerCase() === lower);
});
const attachedSet = computed(() => {
  const live = book.data.value?.tags?.map((tg) => tg.id);
  return new Set(live ?? props.attached);
});

// Tabbing past the popover's last control dismisses it, the way a click outside
// does — otherwise it floats over the page, orphaned from the keyboard.
useDismiss(ref_, () => props.onClose(), { onFocusOut: true });

// The trigger (toolbar tag button) captured at open, so focus can be restored
// to it on close.
let trigger: HTMLElement | null = null;

// Move focus into the popover on open so it is keyboard-reachable, and restore
// it to the trigger on close.
onMounted(() => {
  trigger = document.activeElement as HTMLElement | null;
  ref_.value?.querySelector<HTMLElement>(".tag-picker-row, input")?.focus();
});
onBeforeUnmount(() => trigger?.focus?.());

const sync = () => {
  qc.invalidateQueries({ queryKey: ["book", props.bookId] });
  qc.invalidateQueries({ queryKey: ["tags"] });
  qc.invalidateQueries({ queryKey: ["books"] });
};

const toggle = (tagId: number, on: boolean) =>
  api
    .setBookTag(props.bookId, tagId, on)
    .then(sync)
    .catch((e) => reportError(e));

const clearAll = async () => {
  const ids = [...attachedSet.value];
  if (!ids.length) return;
  try {
    await Promise.all(ids.map((id) => api.setBookTag(props.bookId, id, false)));
    sync();
  } catch (e) {
    reportError(e);
  }
};

const createAndAttach = async (explicitName?: string) => {
  const name = (explicitName ?? draft.value).trim();
  if (!name) return;
  try {
    const id = await api.createTag(name);
    await api.setBookTag(props.bookId, id, true);
    if (explicitName != null) filterText.value = "";
    else draft.value = "";
    sync();
  } catch (e) {
    reportError(e);
  }
};

// Clamp inside the viewport with the shared two-sided helper. The popover is
// ~232px wide and ~320px tall; the 248/320 footprint plus the 0px margin
// reproduces the historical pull-back while flooring the top-left corner so a
// narrow/short window can't push the popover off-screen.
const { left, top } = clampToViewport({ x: props.x, y: props.y, width: 248, height: 320, margin: 0 });

const isOn = (tag: Tag) => attachedSet.value.has(tag.id);

// Skip the Enter that confirms an IME candidate (CJK input) so a half-composed
// draft isn't turned into a tag. `isComposing` is read off the native event.
const onDraftKeydown = (e: KeyboardEvent) => {
  if (e.key === "Enter" && !e.isComposing) createAndAttach();
};
</script>

<template>
  <Teleport to="body">
  <div class="tag-picker" ref="ref_" :style="{ left: left + 'px', top: top + 'px' }">
    <div class="tag-picker-head">
      <span>{{ t("tagPicker.title") }}</span>
      <span class="tag-picker-head-right">
        <span v-if="attachedSet.size > 0" class="tag-picker-badge">{{ attachedSet.size }}</span>
        <button
          v-if="attachedSet.size > 0"
          type="button"
          class="tag-picker-clear"
          @click="clearAll"
        >
          {{ t("tagPicker.clearAll") }}
        </button>
      </span>
    </div>
    <div v-if="tagList.length >= 4 || filterText" class="tag-picker-search">
      <Icon name="search" :size="11" />
      <input
        v-model="filterText"
        type="search"
        :placeholder="t('tagPicker.filterPlaceholder')"
        :aria-label="t('tagPicker.filterPlaceholder')"
        @keydown.escape.stop.prevent="filterText ? (filterText = '') : onClose()"
      />
    </div>
    <div class="tag-picker-list">
      <button
        v-for="tag in filteredTags"
        :key="tag.id"
        type="button"
        :class="['tag-picker-row', isOn(tag) ? 'on' : '']"
        :aria-pressed="isOn(tag)"
        @click="toggle(tag.id, !isOn(tag))"
      >
        <span class="tag-dot" :style="{ background: tagColor(tag.color) }" />
        <span class="tag-picker-name">{{ tag.name }}</span>
        <span v-if="tag.bookCount" class="tag-picker-count">{{ tag.bookCount }}</span>
        <Icon v-if="isOn(tag)" name="check" :size="13" />
      </button>
      <button
        v-if="canQuickCreateFromFilter"
        type="button"
        class="tag-picker-quick-create"
        @click="createAndAttach(filterText)"
      >
        <Icon name="plus" :size="12" />
        <span>{{ filterText.trim() }}</span>
      </button>
      <div v-if="tagList.length === 0" class="tag-picker-empty">
        {{ t("tagPicker.empty") }}
      </div>
      <div v-else-if="filteredTags.length === 0 && !canQuickCreateFromFilter" class="tag-picker-empty">
        {{ t("library.noMatches") }}
      </div>
    </div>
    <div class="tag-picker-create">
      <input
        v-model="draft"
        @keydown="onDraftKeydown"
        :placeholder="t('tagPicker.createPlaceholder')"
        :aria-label="t('tagPicker.createPlaceholder')"
      />
      <button
        type="button"
        @click="createAndAttach()"
        :disabled="!draft.trim()"
        :aria-label="t('library.addTags')"
        :title="t('library.addTags')"
      >
        <Icon name="plus" :size="13" />
      </button>
    </div>
  </div>
  </Teleport>
</template>
