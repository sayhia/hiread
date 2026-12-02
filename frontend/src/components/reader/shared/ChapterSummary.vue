<script setup lang="ts">
// The per-chapter AI summary, shown inline above the chapter body. Streams from
// the backend the first time it is opened for a chapter, accumulating tokens
// into `text`; a completed summary is cached backend-side, so the parent seeds
// this component from it and reopening costs nothing.
//
// The parent keys this by (book, chapter), so turning the page remounts it and
// the state re-initialises from the new chapter's stored summary.

import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useQueryClient } from "@tanstack/vue-query";
import * as api from "../../../api";
import { useUi } from "../../../stores/ui";
import { reportError, toast } from "../../../stores/toasts";
import { renderMarkdown } from "../../../lib/markdown";
import type { AiEvent } from "../../../types";
import type { StreamHandle } from "../../../api";
import Icon from "../../Icon.vue";
import QuoteCardModal from "../../QuoteCardModal.vue";
import { copyText } from "../../../lib/clipboard";

const props = defineProps<{
  bookId: number;
  chapterIndex: number;
  /** The cached summary, when the chapter already has one. */
  initial: string | null;
  onClose: () => void;
  /** Opens settings at the AI section — used by the missing-key state so the
   *  user can fix the cause without hunting through menus. */
  onOpenSettings: () => void;
}>();

const { t } = useI18n();
const ui = useUi();
const qc = useQueryClient();

const text = ref<string | null>(props.initial);
const busy = ref(false);
let lastGood = props.initial;
const failure = ref<"none" | "noKey" | "noText" | "generic">("none");
let handle: StreamHandle | null = null;
let cancelled = false;

function generate() {
  if (busy.value) return;
  busy.value = true;
  failure.value = "none";
  cancelled = false;
  lastGood = text.value;
  text.value = "";
  handle = api.aiSummarize(props.bookId, props.chapterIndex, (e: AiEvent) => {
    if (e.type === "delta") text.value = (text.value ?? "") + e.data;
    else if (e.type === "error") failure.value = classify(e.data);
  });
  handle
    .catch((e: unknown) => (failure.value = classify(e)))
    .finally(() => {
      if (cancelled) return;
      busy.value = false;
      handle = null;
      if (failure.value !== "none") text.value = lastGood;
      if (failure.value === "none") {
        qc.invalidateQueries({ queryKey: ["chapter", props.bookId, props.chapterIndex] });
      }
    });
}

function stopGenerate() {
  cancelled = true;
  handle?.cancel();
  handle = null;
  busy.value = false;
  text.value = lastGood;
}

function classify(err: unknown): "noKey" | "noText" | "generic" {
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  if (code === "noAiKey" || code === "noApiKey") return "noKey";
  if (code === "noChapterText") return "noText";
  const message =
    err && typeof err === "object" && "detail" in err
      ? String((err as { detail?: unknown }).detail ?? "")
      : String(err ?? "");
  if (message.includes("noAiKey") || message.includes("noApiKey") || message.includes("apiKey")) {
    return "noKey";
  }
  if (message.includes("noChapterText")) return "noText";
  return "generic";
}

if (!text.value) generate();

const charCount = computed(() => (text.value ?? "").replace(/\s+/g, "").length);
const estMinutes = computed(() => (charCount.value >= 250 ? Math.max(1, Math.round(charCount.value / 300)) : 0));
const collapsed = ref(false);
const showSummaryCard = ref(false);
const summaryCardTitle = ref("");
function openSummaryCard() {
  if (!text.value) return;
  summaryCardTitle.value =
    document.querySelector(".reader-tb-book")?.textContent?.trim() || t("reader.summaryTitle");
  showSummaryCard.value = true;
}

function askDeepDive() {
  if (!text.value) return;
  const excerpt = text.value.trim().slice(0, 600);
  ui.requestAi(t("reader.summaryAskPrompt", { summary: excerpt }), "ask", props.bookId);
}

const copied = ref(false);
let copiedTimer = 0;

async function copySummary() {
  if (!text.value) return;
  try {
    if (!(await copyText(text.value))) { throw new Error("copy"); }
    toast.show(t("reader.summaryCopied"));
    copied.value = true;
    window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => (copied.value = false), 1500);
  } catch (e) {
    reportError(e);
  }
}

onBeforeUnmount(() => {
  window.clearTimeout(copiedTimer);
  stopGenerate();
});
</script>

<template>
  <section class="chapter-summary" :class="{ collapsed }" :aria-busy="busy">
    <header class="chapter-summary-head">
      <Icon name="sparkle" :size="13" />
      <span>{{ t("reader.summaryTitle") }}</span>
      <span v-if="busy" class="ai-generating">{{ t("ai.generating") }}</span>
      <span v-else-if="text && charCount > 0" class="chapter-summary-meta">
        {{ t("reader.chapterChars", { n: charCount }) }}<template v-if="estMinutes > 0"> · {{ t("reader.minutes", { n: estMinutes }) }}</template>
      </span>
      <button
        v-if="text && !busy"
        type="button"
        class="chapter-summary-ask-btn"
        @click="askDeepDive"
        :title="t('reader.askAboutSummary')"
        :aria-label="t('reader.askAboutSummary')"
      >
        <Icon name="sparkle" :size="11" />
        {{ t("highlights.askAi") }}
      </button>
      <button
        v-if="text && !busy"
        type="button"
        class="tb-btn chapter-summary-card-btn"
        @click="openSummaryCard"
        :title="t('cards.quoteTitle')"
        :aria-label="t('cards.quoteTitle')"
      >
        <Icon name="book" :size="13" />
      </button>
      <button
        v-if="text && !busy"
        type="button"
        class="tb-btn"
        @click="copySummary"
        :title="t('reader.copySummary')"
        :aria-label="t('reader.copySummary')"
      >
        <Icon :name="copied ? 'check' : 'copy'" :size="13" />
      </button>
      <button
        v-if="text && !busy"
        type="button"
        class="tb-btn chapter-summary-collapse-btn"
        :aria-expanded="!collapsed"
        :title="collapsed ? t('reader.summaryExpand') : t('reader.summaryCollapse')"
        :aria-label="collapsed ? t('reader.summaryExpand') : t('reader.summaryCollapse')"
        @click="collapsed = !collapsed"
      >
        <Icon name="chevron-down" :size="13" :style="{ transform: collapsed ? 'rotate(-90deg)' : undefined }" />
      </button>
      <button
        v-if="busy"
        type="button"
        class="tb-btn"
        @click="stopGenerate"
        :title="t('ai.stop')"
        :aria-label="t('ai.stop')"
      >
        <Icon name="x" :size="13" />
      </button>
      <button
        v-else
        type="button"
        class="tb-btn"
        @click="generate"
        :title="t('ai.regenerate')"
        :aria-label="t('ai.regenerate')"
      >
        <Icon name="refresh" :size="13" />
      </button>
      <button type="button" class="tb-btn" @click="onClose" :aria-label="t('common.close')">
        <Icon name="x" :size="13" />
      </button>
    </header>

    <template v-if="!collapsed">
      <div v-if="failure === 'noKey'" class="ai-error">
        {{ t("ai.noKey") }}
        <button type="button" class="empty-retry" @click="onOpenSettings">{{ t("ai.openSettings") }}</button>
      </div>
      <div v-else-if="failure === 'noText'" class="ai-error">{{ t("ai.noChapterText") }}</div>
      <div v-else-if="failure === 'generic'" class="ai-error">
        {{ t("ai.failed") }}
        <button type="button" class="empty-retry" @click="generate">{{ t("common.retry") }}</button>
      </div>
      <div v-else-if="text" class="ai-body" v-html="renderMarkdown(text)" />
      <div v-else class="ai-loading">
        <span class="ai-dot" /><span class="ai-dot" /><span class="ai-dot" />
      </div>
    </template>
    <QuoteCardModal
      v-if="showSummaryCard && text"
      :quote="text.replace(/[#*_>`]/g, '').trim().slice(0, 260)"
      :book-title="summaryCardTitle"
      :chapter-title="t('reader.summaryTitle')"
      @close="showSummaryCard = false"
    />
  </section>
</template>
