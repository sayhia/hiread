<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useUi } from "../../../stores/ui";
import Icon from "../../Icon.vue";

const props = defineProps<{
  bookId?: number;
  currentPage: number;
  pageCount: number;
  zoom: number;
  cropped: boolean;
  showPage: boolean;
  clockText: string;
}>();

const emit = defineEmits<{
  (e: "page-by", delta: number): void;
  (e: "go-to-page", page: number): void;
  (e: "set-zoom", zoom: number): void;
  (e: "fit-width"): void;
  (e: "toggle-crop"): void;
  (e: "copy-page"): void;
}>();

const { t } = useI18n();
const ui = useUi();

const pageRatio = computed(() =>
  props.pageCount > 0 ? Math.min(1, Math.max(0, props.currentPage / props.pageCount)) : 0,
);
const pagePct = computed(() => Math.round(pageRatio.value * 100));

function scrubToPage(ev: MouseEvent) {
  if (props.pageCount <= 1) return;
  const el = ev.currentTarget as HTMLElement | null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (!rect.width) return;
  const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
  const target = Math.min(props.pageCount, Math.max(1, Math.round(ratio * (props.pageCount - 1)) + 1));
  emit("go-to-page", target);
}
</script>

<template>
  <div class="pdf-bar-hotzone" aria-hidden="true" />
  <div class="pdf-bar">
    <div
      v-if="pageCount > 0"
      class="pdf-bar-progress pdf-bar-scrubber"
      role="slider"
      :aria-label="t('reader.goToPage')"
      :aria-valuemin="1"
      :aria-valuemax="pageCount"
      :aria-valuenow="currentPage"
      @click="scrubToPage"
    >
      <div class="pdf-bar-progress-fill" :style="{ transform: `scaleX(${pageRatio})` }" />
    </div>
    <button
      v-if="pageCount > 2"
      type="button"
      class="tb-btn pdf-edge-btn"
      :disabled="currentPage <= 1"
      @click="emit('go-to-page', 1)"
      :aria-label="t('reader.firstPage')"
      :title="`${t('reader.firstPage')} (Home)`"
    >
      <Icon name="skip-back" :size="13" />
    </button>
    <button
      type="button"
      class="tb-btn"
      :disabled="currentPage <= 1"
      @click="emit('page-by', -1)"
      :aria-label="t('reader.prevPage')"
      :title="t('reader.prevPage')"
    >
      <Icon name="chevron-right" :size="14" :style="{ transform: 'rotate(180deg)' }" />
    </button>
    <span class="pdf-jump">
      <input
        class="pdf-jump-input"
        type="text"
        inputmode="numeric"
        :value="currentPage"
        :aria-label="t('reader.goToPage')"
        @change="emit('go-to-page', Number(($event.target as HTMLInputElement).value))"
        @keydown.enter="emit('go-to-page', Number(($event.target as HTMLInputElement).value))"
      />
      <span class="pdf-jump-total">/ {{ pageCount }}</span>
      <span v-if="pageCount > 0" class="pdf-pct-pill">{{ pagePct }}%</span>
    </span>
    <button
      type="button"
      class="tb-btn"
      :disabled="currentPage >= pageCount"
      @click="emit('page-by', 1)"
      :aria-label="t('reader.nextPage')"
      :title="t('reader.nextPage')"
    >
      <Icon name="chevron-right" :size="14" />
    </button>
    <button
      v-if="pageCount > 2"
      type="button"
      class="tb-btn pdf-edge-btn"
      :disabled="currentPage >= pageCount"
      @click="emit('go-to-page', pageCount)"
      :aria-label="t('reader.lastPage')"
      :title="`${t('reader.lastPage')} (End)`"
    >
      <Icon name="skip-back" :size="13" :style="{ transform: 'rotate(180deg)' }" />
    </button>

    <span class="pdf-bar-sep" />

    <button
      type="button"
      class="tb-btn"
      @click="emit('set-zoom', zoom - 0.2)"
      :aria-label="t('reader.zoomOut')"
      :title="t('reader.zoomOut')"
    >
      <Icon name="arrow-down" :size="14" />
    </button>
    <button
      type="button"
      class="pdf-zoom pdf-zoom-btn"
      :disabled="Math.abs(zoom - 1) < 0.01"
      :aria-label="t('reader.resetZoom')"
      :title="t('reader.resetZoom')"
      @click="emit('set-zoom', 1)"
    >
      {{ Math.round(zoom * 100) }}%
    </button>
    <button
      type="button"
      class="tb-btn"
      @click="emit('set-zoom', zoom + 0.2)"
      :aria-label="t('reader.zoomIn')"
      :title="t('reader.zoomIn')"
    >
      <Icon name="arrow-up" :size="14" />
    </button>
    <button type="button" class="pdf-fit" @click="emit('fit-width')" :title="t('reader.fitWidth')">
      {{ t("reader.fitWidth") }}
    </button>
    <button
      type="button"
      :class="['pdf-fit', cropped ? 'on' : '']"
      @click="emit('toggle-crop')"
      :title="t('reader.trimMarginsHint')"
      :aria-pressed="cropped"
    >
      {{ t("reader.trimMargins") }}
    </button>
    <button
      type="button"
      class="tb-btn pdf-copy-btn"
      :title="t('reader.copyPageText')"
      :aria-label="t('reader.copyPageText')"
      @click="emit('copy-page')"
    >
      <Icon name="copy" :size="13" />
    </button>
    <button
      type="button"
      class="tb-btn pdf-theme-btn"
      :title="t('studio.toggleTheme')"
      :aria-label="t('studio.toggleTheme')"
      @click="ui.setTheme(ui.resolvedTheme === 'dark' ? 'light' : 'dark')"
    >
      <Icon :name="ui.resolvedTheme === 'dark' ? 'sun' : 'moon'" :size="13" />
    </button>
    <button
      v-if="bookId != null"
      type="button"
      class="tb-btn pdf-ai-btn"
      :title="t('ai.ask')"
      :aria-label="t('ai.ask')"
      @click="ui.requestAi(undefined, 'ask', bookId)"
    >
      <Icon name="sparkle" :size="13" />
    </button>
    <span v-if="showPage || clockText" class="pdf-meta">
      <span v-if="showPage" class="pdf-pageno">{{ t("reader.pageOf", { n: currentPage, total: pageCount }) }}</span>
      <span v-if="clockText">{{ clockText }}</span>
    </span>
  </div>
</template>
