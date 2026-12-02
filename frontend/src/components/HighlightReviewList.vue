<script setup lang="ts">
// Review tab body: 3 fixed lookback windows (3 days / 2 weeks / 2 months),
// each showing up to 5 randomly-sampled highlights. The sample is seeded by
// today's date plus a "reshuffle" counter, so re-opening the tab on the same
// day shows the same set until the user explicitly asks for a new one — see
// bucketize()/sample() in lib/highlightBuckets.ts for the determinism
// contract this depends on.

import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { bucketize, sample } from "../lib/highlightBuckets";
import { useUi } from "../stores/ui";
import { toast } from "../stores/toasts";
import type { HighlightWithContext } from "../types";
import HighlightCard from "./HighlightCard.vue";
import Icon from "./Icon.vue";
import { copyText } from "../lib/clipboard";

const props = defineProps<{ allRows: HighlightWithContext[] }>();
const emit = defineEmits<{
  (e: "select", h: HighlightWithContext): void;
  (e: "open-external", h: HighlightWithContext): void;
  (e: "menu", h: HighlightWithContext, ev: MouseEvent): void;
  (e: "ask-ai", h: HighlightWithContext): void;
  (e: "card", h: HighlightWithContext): void;
}>();

const { t } = useI18n();
const ui = useUi();

const selectedId = ref<number | null>(null);
const reshuffleCount = ref(0);
const reviewedIds = ref<Set<number>>(new Set());
// One-shot spin on the Shuffle icon — the resample itself is an instant,
// purely client-side computed re-run with no loading state of its own, so
// without this the click has zero visible feedback and reads as dead.
const justReshuffled = ref(false);

const dateSeed = new Date().toISOString().slice(0, 10);
const seed = computed(() => `${dateSeed}#${reshuffleCount.value}`);

interface Bucket {
  key: "threeDays" | "twoWeeks" | "twoMonths";
  label: string;
  items: HighlightWithContext[];
}

const buckets = computed<Bucket[]>(() => {
  const b = bucketize(props.allRows);
  const list: Bucket[] = [
    { key: "threeDays", label: t("highlights.review.buckets.threeDays"), items: sample(b.threeDays, seed.value, 5) },
    { key: "twoWeeks", label: t("highlights.review.buckets.twoWeeks"), items: sample(b.twoWeeks, seed.value, 5) },
    { key: "twoMonths", label: t("highlights.review.buckets.twoMonths"), items: sample(b.twoMonths, seed.value, 5) },
  ];
  return list.filter((bucket) => bucket.items.length > 0);
});

const isEmpty = computed(() => buckets.value.length === 0);
const totalDeckCards = computed(() =>
  buckets.value.reduce((sum, b) => sum + b.items.length, 0),
);
const reviewedCount = computed(() => {
  let n = 0;
  for (const b of buckets.value) {
    for (const h of b.items) {
      if (reviewedIds.value.has(h.id)) n += 1;
    }
  }
  return n;
});
const reviewRatio = computed(() =>
  totalDeckCards.value > 0 ? reviewedCount.value / totalDeckCards.value : 0,
);
const allReviewed = computed(
  () => totalDeckCards.value > 0 && reviewedCount.value >= totalDeckCards.value,
);

function toggleReviewed(id: number): void {
  const next = new Set(reviewedIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  reviewedIds.value = next;
}

function reshuffle(): void {
  reshuffleCount.value += 1;
  selectedId.value = null;
  reviewedIds.value = new Set();
  justReshuffled.value = false;
  requestAnimationFrame(() => { justReshuffled.value = true; });
}
function onReshuffleSpinEnd(): void {
  justReshuffled.value = false;
}

async function copyDeckMarkdown(): Promise<void> {
  if (isEmpty.value) return;
  const sections = buckets.value.map((b) => {
    const lines = b.items.map((h) => {
      const note = h.note.trim() ? `\n\n${h.note.trim()}` : "";
      return `> ${h.quote}${note}\n\n— *${h.bookTitle}*`;
    });
    return `## ${b.label}\n\n${lines.join("\n\n---\n\n")}`;
  });
  try {
    if (!(await copyText(sections.join("\n\n")))) { throw new Error("copy"); }
    toast.show(t("highlights.selectedCopied", { count: totalDeckCards.value }));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

function synthesizeDeck(): void {
  if (isEmpty.value) return;
  const flat = buckets.value.flatMap((b) => b.items).slice(0, 10);
  const quotes = flat
    .map((h, idx) => `${idx + 1}. [${h.bookTitle}] "${h.quote}"${h.note.trim() ? ` (Note: ${h.note.trim()})` : ""}`)
    .join("\n");
  ui.requestAi(t("highlights.review.synthesizePrompt", { quotes }), "ask");
}

function onSelect(h: HighlightWithContext): void {
  emit("select", h);
}
function onOpenExternal(h: HighlightWithContext): void {
  emit("open-external", h);
}
function onMenu(h: HighlightWithContext, ev: MouseEvent): void {
  selectedId.value = h.id;
  emit("menu", h, ev);
}
</script>

<template>
  <div class="hl-review">
    <div class="list-meta hl-review-bar">
      <div class="hl-review-actions">
        <button type="button" class="list-meta-btn" :disabled="isEmpty" @click="reshuffle">
          <span
            class="hl-reshuffle-ico"
            :class="{ 'hl-reshuffle-spin': justReshuffled }"
            @animationend="onReshuffleSpinEnd"
          >
            <Icon name="refresh" :size="12" />
          </span>
          {{ t("highlights.review.reshuffle") }}
        </button>
        <button type="button" class="list-meta-btn" :disabled="isEmpty" @click="copyDeckMarkdown">
          <Icon name="copy" :size="12" />
          {{ t("highlights.copySelected") }}
        </button>
        <button type="button" class="list-meta-btn hl-review-ai-btn" :disabled="isEmpty" @click="synthesizeDeck">
          <Icon name="sparkle" :size="12" />
          {{ t("highlights.review.synthesize") }}
        </button>
      </div>
      <div v-if="!isEmpty" class="hl-review-status">
        <span v-if="reviewedCount > 0" class="hl-review-progress-pill" :class="{ complete: allReviewed }">
          <Icon name="check" :size="11" />
          {{ allReviewed ? t("highlights.review.allDone") : t("highlights.review.reviewedProgress", { done: reviewedCount, total: totalDeckCards }) }}
        </span>
        <span class="hl-review-deck-pill">
          {{ t("highlights.review.deckSummary", { count: totalDeckCards }) }}
        </span>
      </div>
    </div>
    <div v-if="!isEmpty" class="hl-review-progress-track" aria-hidden="true">
      <div class="hl-review-progress-fill" :class="{ complete: allReviewed }" :style="{ transform: `scaleX(${reviewRatio})` }" />
    </div>

    <div v-if="isEmpty" class="empty" style="min-height: 320px">
      <div class="glyph"><Icon name="highlighter" :size="22" /></div>
      <div class="hl-empty-title">{{ t("highlights.review.empty") }}</div>
    </div>

    <div v-else>
      <section v-for="(bucket, idx) in buckets" :key="bucket.key" class="hl-group">
        <header class="hl-group-head">
          <span class="hl-group-num">{{ String(idx + 1).padStart(2, "0") }}</span>
          <span class="hl-group-title">{{ bucket.label }}</span>
          <span class="hl-group-count">{{ bucket.items.length }}</span>
        </header>
        <ul class="hl-list">
          <li
            v-for="h in bucket.items"
            :key="h.id"
            :data-hl-row="h.id"
            class="hl-review-item"
            :class="{ reviewed: reviewedIds.has(h.id) }"
          >
            <HighlightCard
              :highlight="h"
              :selected="h.id === selectedId"
              @select="onSelect"
              @open-external="onOpenExternal"
              @menu="onMenu"
              @ask-ai="(hl) => emit('ask-ai', hl)"
              @card="(hl) => emit('card', hl)"
            />
            <button
              type="button"
              class="hl-review-check-btn"
              :class="{ done: reviewedIds.has(h.id) }"
              :aria-pressed="reviewedIds.has(h.id)"
              :title="reviewedIds.has(h.id) ? t('highlights.review.unmarkReviewed') : t('highlights.review.markReviewed')"
              :aria-label="reviewedIds.has(h.id) ? t('highlights.review.unmarkReviewed') : t('highlights.review.markReviewed')"
              @click.stop="toggleReviewed(h.id)"
            >
              <Icon name="check" :size="11" />
            </button>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
