<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useUi } from "../../stores/ui";
import { HIGHLIGHT_COLORS } from "../../lib/highlightColors";
import type { HighlightWithContext } from "../../types";

const props = defineProps<{
  rows: HighlightWithContext[];
  colorCounts: Record<string, number>;
  colorFilter: string | null;
  annotatedOnly?: boolean;
  activeSearch?: string;
}>();

const emit = defineEmits<{
  (e: "toggle-color", colorKey: string): void;
  (e: "toggle-annotated"): void;
  (e: "filter-book", bookTitle: string): void;
}>();

const { t } = useI18n();
const ui = useUi();

const stats = computed(() => {
  const rowsList = props.rows;
  const total = rowsList.length;
  let annotated = 0;
  const byBook = new Map<number, { title: string; count: number }>();
  for (const h of rowsList) {
    if (h.note && h.note.trim()) annotated += 1;
    const prev = byBook.get(h.bookId);
    if (prev) prev.count += 1;
    else byBook.set(h.bookId, { title: h.bookTitle, count: 1 });
  }
  let topBookTitle = "";
  let topBookCount = 0;
  for (const entry of byBook.values()) {
    if (entry.count > topBookCount) {
      topBookCount = entry.count;
      topBookTitle = entry.title;
    }
  }
  const colorBars = HIGHLIGHT_COLORS.map((c) => {
    const count = props.colorCounts[c.key] ?? 0;
    return {
      key: c.key,
      swatch: c.swatch,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  }).filter((b) => b.count > 0);
  const bookCount = byBook.size;
  const avgPerBook = bookCount > 0 ? Math.round((total / bookCount) * 10) / 10 : 0;
  const annotatedPct = total > 0 ? Math.round((annotated / total) * 100) : 0;
  return {
    total,
    annotated,
    annotatedPct,
    bookCount,
    avgPerBook,
    topBookTitle,
    colorBars,
  };
});
</script>

<template>
  <div v-if="stats.total > 0" class="hl-bento-strip">
    <div class="hl-bento-cell">
      <div class="hl-bento-label-row">
        <span class="hl-bento-label">{{ t("highlights.bentoTotal") }}</span>
        <span v-if="stats.annotated > 0" class="hl-bento-pct">{{ stats.annotatedPct }}%</span>
      </div>
      <div class="hl-bento-value-row">
        <strong class="hl-bento-num">{{ stats.total }}</strong>
        <button
          type="button"
          class="hl-bento-pill hl-bento-pill-btn"
          :class="{ active: annotatedOnly }"
          :aria-pressed="!!annotatedOnly"
          :disabled="stats.annotated === 0 && !annotatedOnly"
          :title="t('highlights.filterAnnotated')"
          @click="emit('toggle-annotated')"
        >
          {{ t("highlights.bentoWithNotes", { n: stats.annotated }) }}
        </button>
      </div>
    </div>
    <div class="hl-bento-cell">
      <div class="hl-bento-label-row">
        <span class="hl-bento-label">{{ t("highlights.bentoBooks") }}</span>
        <span v-if="stats.avgPerBook > 0" class="hl-bento-avg">
          {{ t("stats.avgNotesPerBook", { n: stats.avgPerBook }) }}
        </span>
      </div>
      <div class="hl-bento-value-row">
        <strong class="hl-bento-num">{{ stats.bookCount }}</strong>
        <button
          v-if="stats.topBookTitle"
          type="button"
          class="hl-bento-sub hl-bento-sub-btn"
          :class="{ active: activeSearch?.trim() === stats.topBookTitle }"
          :title="stats.topBookTitle"
          @click="emit('filter-book', stats.topBookTitle)"
        >
          {{ stats.topBookTitle }}
        </button>
      </div>
    </div>
    <div class="hl-bento-cell hl-bento-spectrum">
      <div class="hl-bento-label-row">
        <span class="hl-bento-label">{{ t("highlights.bentoPalette") }}</span>
        <button
          v-if="colorFilter"
          type="button"
          class="hl-bento-clear"
          @click="emit('toggle-color', colorFilter)"
        >
          {{ t("highlights.color." + colorFilter) }} ×
        </button>
        <button
          v-else
          type="button"
          class="hl-bento-stats-link"
          @click="ui.showStats()"
        >
          {{ t("smart.stats") }} →
        </button>
      </div>
      <div class="hl-bento-bar" role="group" :aria-label="t('highlights.filterByColor')">
        <button
          v-for="seg in stats.colorBars"
          :key="seg.key"
          type="button"
          class="hl-bento-seg"
          :class="{ active: colorFilter === seg.key, dimmed: colorFilter !== null && colorFilter !== seg.key }"
          :style="{ flexGrow: seg.count, background: seg.swatch }"
          :title="`${t('highlights.color.' + seg.key)} · ${seg.count} (${seg.pct}%)`"
          @click="emit('toggle-color', seg.key)"
        />
      </div>
    </div>
  </div>
</template>
