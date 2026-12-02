<script setup lang="ts">
// Scrolltide-inspired Shelf Spotlight: pairs the Bento "Continue Reading" card
// with an interactive 3D fanned book arc (Oeuvre / Sable inspiration) so
// returning readers can resume immediately or flip across their top shelf books.

import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useQueryClient } from "@tanstack/vue-query";
import * as api from "../api";
import { useUi } from "../stores/ui";
import { reportError } from "../stores/toasts";
import { useBookCover } from "../composables/useBookCover";
import { bookBindingTone, bookInitials, estimateMinutesLeft } from "../lib/bookMeta";
import type { Book } from "../types";
import Icon from "./Icon.vue";
import ShowcaseCover from "./ShowcaseCover.vue";

const props = defineProps<{
  heroBook: Book;
  fanBooks: Book[];
}>();

const emit = defineEmits<{
  (e: "open", bookId: number): void;
  (e: "preview", bookId: number): void;
  (e: "details", bookId: number): void;
}>();

const { t } = useI18n();
const ui = useUi();
const qc = useQueryClient();

// Default to heroBook so initial load always spotlights the most recent active read;
// clicking covers in the fanned arc temporarily previews them in the spotlight card.
const pickedId = ref<number | null>(null);
watch(
  () => props.heroBook.id,
  () => {
    pickedId.value = null;
  },
);

const activeBook = computed<Book>(() => {
  if (pickedId.value != null) {
    const found = props.fanBooks.find((b) => b.id === pickedId.value);
    if (found) return found;
  }
  return props.heroBook;
});

const { coverUrl } = useBookCover(
  computed(() => activeBook.value.id),
  computed(() => !!activeBook.value.hasCover && ui.prefs.showCovers),
);

const pct = computed(() => Math.round(activeBook.value.percent * 100));
const minutesLeft = computed(() =>
  estimateMinutesLeft(activeBook.value.charCount, activeBook.value.percent),
);
const totalMinutes = computed(() => estimateMinutesLeft(activeBook.value.charCount, 0));
const initials = computed(() => bookInitials(activeBook.value.title));
const bindingTone = computed(() => bookBindingTone(activeBook.value));

const isReading = computed(() => !activeBook.value.isFinished && activeBook.value.percent > 0);
const activeFanIndex = computed(() => {
  const idx = props.fanBooks.findIndex((b) => b.id === activeBook.value.id);
  return idx >= 0 ? idx : 0;
});

async function toggleHeroFavorite() {
  const b = activeBook.value;
  try {
    await api.setBookFlag(b.id, "favorite", !b.isFavorite);
    qc.invalidateQueries({ queryKey: ["books"] });
    qc.invalidateQueries({ queryKey: ["libraryCounts"] });
  } catch (e) {
    reportError(e);
  }
}

function stepFan(delta: number) {
  const list = props.fanBooks;
  if (list.length <= 1) return;
  const next = (activeFanIndex.value + delta + list.length) % list.length;
  pickedId.value = list[next].id;
}

let lastWheelAt = 0;
function onFanWheel(e: WheelEvent) {
  if (props.fanBooks.length <= 1) return;
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(delta) < 12) return;
  const now = Date.now();
  if (now - lastWheelAt < 180) return;
  lastWheelAt = now;
  stepFan(delta > 0 ? 1 : -1);
}

function onFanKeydown(e: KeyboardEvent) {
  const list = props.fanBooks;
  if (list.length <= 1) return;
  const idx = list.findIndex((b) => b.id === activeBook.value.id);
  let next = -1;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % list.length;
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (idx - 1 + list.length) % list.length;
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = list.length - 1;
  if (next < 0) return;
  e.preventDefault();
  e.stopPropagation();
  pickedId.value = list[next].id;
  const host = e.currentTarget as HTMLElement | null;
  host?.querySelectorAll<HTMLElement>(".showcase-fan-item")[next]?.focus();
}
</script>

<template>
  <div class="library-hero-wrap">
    <div
      class="library-hero-card showcase-stage"
      @click="emit('open', activeBook.id)"
    >
      <div
        class="library-hero-cover"
        :data-format="activeBook.format"
        :data-binding="bindingTone"
      >
        <img v-if="coverUrl" :src="coverUrl" alt="" />
        <div v-else class="book-cover-fallback cloth-edition" :data-binding="bindingTone">
          <span class="cloth-frame" aria-hidden="true" />
          <span class="book-cover-initials">{{ initials }}</span>
        </div>
      </div>

      <div class="library-hero-body">
        <div class="library-hero-eyebrow">
          <span class="library-hero-badge">
            <span class="library-hero-dot" aria-hidden="true" />
            {{ isReading ? t("library.continueReading") : t("library.showcaseEyebrow") }}
          </span>
          <span class="library-hero-format">{{ activeBook.format.toUpperCase() }}</span>
          <span v-if="activeBook.isFinished" class="library-hero-meta-chip done">
            <Icon name="check" :size="10" />
            {{ t("library.finishedBadge") }}
          </span>
          <span v-if="activeBook.format === 'pdf' && activeBook.pageCount" class="library-hero-meta-chip">
            {{ t("library.pagesCount", { n: activeBook.pageCount }) }}
          </span>
          <span v-else-if="activeBook.chapterCount" class="library-hero-meta-chip">
            {{ t("library.chaptersCount", { n: activeBook.chapterCount }) }}
          </span>
        </div>

        <div class="library-hero-title">{{ activeBook.title }}</div>
        <div class="library-hero-author">
          {{ activeBook.author || t("library.unknownAuthor") }}
        </div>

        <div class="library-hero-foot">
          <div class="library-hero-progress-wrap">
            <div class="library-hero-progress" aria-hidden="true">
              <div
                class="library-hero-progress-fill"
                :style="{ transform: `scaleX(${activeBook.percent})` }"
              />
            </div>
            <div class="library-hero-stats">
              <span class="library-hero-pct">{{ pct }}%</span>
              <span v-if="ui.prefs.showReadingTime && pct > 0 && minutesLeft > 0">
                · {{ t("library.minutesLeft", { n: minutesLeft }) }}
              </span>
              <span v-else-if="ui.prefs.showReadingTime && pct === 0 && totalMinutes > 0">
                · {{ t("library.readingTimeMin", { n: totalMinutes }) }}
              </span>
            </div>
          </div>

          <div class="library-hero-actions" @click.stop>
            <button
              type="button"
              class="library-hero-preview-btn"
              :title="t('library.preview')"
              @click.stop="emit('preview', activeBook.id)"
            >
              <Icon name="eye" :size="13" />
              <span>{{ t("library.preview") }}</span>
            </button>
            <button
              type="button"
              class="library-hero-detail-btn library-hero-fav-btn"
              :class="{ on: activeBook.isFavorite }"
              :aria-pressed="activeBook.isFavorite"
              :title="activeBook.isFavorite ? t('library.unfavorite') : t('library.favorite')"
              :aria-label="activeBook.isFavorite ? t('library.unfavorite') : t('library.favorite')"
              @click.stop="toggleHeroFavorite"
            >
              <Icon name="star" :size="13" />
            </button>
            <button
              type="button"
              class="library-hero-detail-btn library-hero-ai-btn"
              :title="t('ai.ask')"
              :aria-label="t('ai.ask')"
              @click.stop="ui.requestAi(undefined, 'ask', activeBook.id)"
            >
              <Icon name="sparkle" :size="13" />
            </button>
            <button
              type="button"
              class="library-hero-detail-btn"
              :title="t('library.details')"
              :aria-label="t('library.details')"
              @click.stop="emit('details', activeBook.id)"
            >
              <Icon name="text" :size="13" />
            </button>
            <button
              type="button"
              class="library-hero-cta"
              @click.stop="emit('open', activeBook.id)"
            >
              {{ isReading ? t("library.resume") : t("library.startReading") }}
              <Icon name="chevron-right" :size="12" />
            </button>
          </div>
        </div>
      </div>

      <div v-if="fanBooks.length > 1" class="showcase-fan-col" @click.stop>
        <div
          class="showcase-fan"
          :aria-label="t('library.showcaseEyebrow')"
          @keydown="onFanKeydown"
          @wheel.prevent="onFanWheel"
        >
          <ShowcaseCover
            v-for="(fb, idx) in fanBooks"
            :key="fb.id"
            :book="fb"
            :index="idx"
            :total="fanBooks.length"
            :active="fb.id === activeBook.id"
            @select="pickedId = fb.id"
            @open="emit('open', fb.id)"
          />
        </div>
        <div class="showcase-fan-nav">
          <button
            type="button"
            class="showcase-fan-btn"
            :title="t('reader.prevPage')"
            :aria-label="t('reader.prevPage')"
            @click="stepFan(-1)"
          >
            <Icon name="chevron-right" :size="12" :style="{ transform: 'rotate(180deg)' }" />
          </button>
          <div class="showcase-fan-dots" role="tablist" :aria-label="t('library.showcaseEyebrow')">
            <button
              v-for="(fb, idx) in fanBooks"
              :key="fb.id"
              type="button"
              role="tab"
              class="showcase-fan-dot"
              :class="{ active: fb.id === activeBook.id }"
              :aria-selected="fb.id === activeBook.id"
              :title="fb.title"
              :aria-label="`${idx + 1}. ${fb.title}`"
              @click="pickedId = fb.id"
            />
          </div>
          <span class="showcase-fan-idx">{{ activeFanIndex + 1 }} / {{ fanBooks.length }}</span>
          <button
            type="button"
            class="showcase-fan-btn"
            :title="t('reader.nextPage')"
            :aria-label="t('reader.nextPage')"
            @click="stepFan(1)"
          >
            <Icon name="chevron-right" :size="12" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
