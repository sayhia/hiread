<script setup lang="ts">
// Scrolltide-inspired quick-preview modal (#t-oeuvre / #c-trail-pamphlet / /ebook#look-inside):
// lets readers inspect a book's 3D edition cover, metadata, tags, and chapter index
// without losing their scroll position in the library grid.

import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import * as api from "../api";
import { useUi } from "../stores/ui";
import { reportError, toast } from "../stores/toasts";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import { useBookCover } from "../composables/useBookCover";
import {
  bookBindingTone,
  bookInitials,
  estimateChapterMinutes,
  estimateMinutesLeft,
  formatFileSize,
} from "../lib/bookMeta";
import { tagColor } from "../lib/tagColors";
import { HIGHLIGHT_COLORS } from "../lib/highlightColors";
import type { Chapter, HighlightWithContext } from "../types";
import Icon from "./Icon.vue";
import { copyText } from "../lib/clipboard";
import { safeGet } from "../lib/storage";

const props = defineProps<{ bookId: number }>();
const emit = defineEmits<{
  (e: "close"): void;
  (e: "edit-details", bookId: number): void;
}>();

const { t } = useI18n();
const ui = useUi();
const qc = useQueryClient();

const panel = ref<HTMLDivElement>();
useFocusTrap(panel);

const book = useQuery({
  queryKey: computed(() => ["book", props.bookId] as const),
  queryFn: () => api.getBook(props.bookId),
  staleTime: 30_000,
});
const collections = useQuery({
  queryKey: ["collections"],
  queryFn: api.listCollections,
  staleTime: 30_000,
});
const bookHighlights = useQuery({
  queryKey: computed(() => ["book-highlights", props.bookId] as const),
  queryFn: () =>
    typeof api.listBookHighlights === "function"
      ? api.listBookHighlights(props.bookId)
      : Promise.resolve([] as HighlightWithContext[]),
  staleTime: 30_000,
});
const recentHighlights = computed(() => (bookHighlights.data.value ?? []).slice(0, 3));
const totalHighlightsCount = computed(() => (bookHighlights.data.value ?? []).length);
function hlSwatch(color: string): string {
  return HIGHLIGHT_COLORS.find((c) => c.key === color)?.swatch ?? HIGHLIGHT_COLORS[0].swatch;
}
function openHighlight(hl: HighlightWithContext) {
  emit("close");
  ui.pendingHighlightId = hl.id;
  ui.openBookAt(props.bookId, hl.chapterIndex);
}
function openAllBookHighlights() {
  emit("close");
  ui.showHighlights();
}

const b = computed(() => book.data.value ?? null);

const { coverUrl } = useBookCover(
  computed(() => props.bookId),
  computed(() => !!b.value?.hasCover && ui.prefs.showCovers),
);

const initials = computed(() => bookInitials(b.value?.title ?? ""));
const bindingTone = computed(() =>
  b.value ? bookBindingTone(b.value) : "forest",
);
const pct = computed(() => Math.round((b.value?.percent ?? 0) * 100));
const sizeText = computed(() => formatFileSize(b.value?.fileSize ?? 0));
const minutesLeft = computed(() =>
  b.value ? estimateMinutesLeft(b.value.charCount, b.value.percent) : 0,
);
const totalMinutes = computed(() => {
  const chars = b.value?.charCount ?? 0;
  return chars > 0 ? Math.max(1, Math.round(chars / 300)) : 0;
});
const shelfName = computed(() => {
  const cid = b.value?.collectionId;
  if (cid == null) return null;
  return collections.data.value?.find((c) => c.id === cid)?.name ?? null;
});

const statusLabel = computed(() => {
  if (!b.value) return "";
  if (b.value.isFinished) return t("library.finishedBadge");
  if (pct.value > 0) return t("library.inProgress", { pct: pct.value });
  return t("library.unread");
});

const showAllChapters = ref(false);
const chapterFilter = ref("");
const chapters = computed<Chapter[]>(() => b.value?.chapters ?? []);
const filteredChapters = computed<Chapter[]>(() => {
  const q = chapterFilter.value.trim().toLowerCase();
  if (!q) return chapters.value;
  return chapters.value.filter(
    (ch) => ch.title.toLowerCase().includes(q) || String(ch.index + 1).includes(q),
  );
});
const visibleChapters = computed<Chapter[]>(() =>
  chapterFilter.value.trim() || showAllChapters.value
    ? filteredChapters.value
    : filteredChapters.value.slice(0, 6),
);

// Subtle pointer-reactive 3D tilt on the specimen stage (disabled under reduceMotion).
const tiltX = ref(0);
const tiltY = ref(-10);
function onStageMove(ev: PointerEvent) {
  if (ui.prefs.reduceMotion) return;
  const el = ev.currentTarget as HTMLElement | null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const nx = (ev.clientX - rect.left) / rect.width - 0.5;
  const ny = (ev.clientY - rect.top) / rect.height - 0.5;
  tiltY.value = -10 + nx * 18;
  tiltX.value = -ny * 12;
}
function onStageLeave() {
  tiltX.value = 0;
  tiltY.value = -10;
}

const book3dStyle = computed(() =>
  ui.prefs.reduceMotion
    ? undefined
    : {
        transform: `perspective(900px) rotateX(${tiltX.value.toFixed(2)}deg) rotateY(${tiltY.value.toFixed(2)}deg)`,
      },
);

function openReader() {
  emit("close");
  ui.openBook(props.bookId);
}

function openChapter(chapterIndex: number) {
  emit("close");
  ui.openBookAt(props.bookId, chapterIndex);
}

function openDetails() {
  emit("close");
  emit("edit-details", props.bookId);
}

function openAskAi() {
  emit("close");
  ui.requestAi(undefined, "ask", props.bookId);
}

function jumpToShelf() {
  if (b.value?.collectionId == null || !shelfName.value) return;
  emit("close");
  ui.select({ kind: "collection", value: b.value.collectionId }, shelfName.value);
}

function jumpToTag(id: number, name: string) {
  emit("close");
  ui.select({ kind: "tag", value: id }, name);
}

async function copyCitation() {
  if (!b.value) return;
  const parts = [b.value.title];
  if (b.value.author) parts.push(b.value.author);
  const citation = `${parts.join(" — ")} (${b.value.format.toUpperCase()})`;
  try {
    if (!(await copyText(citation))) { throw new Error("copy"); }
    toast.show(t("library.citationCopied"));
  } catch (e) {
    reportError(e);
  }
}

async function copyOutline() {
  if (!b.value || !chapters.value.length) return;
  const lines = [
    `# ${b.value.title}${b.value.author ? ` — ${b.value.author}` : ""}`,
    "",
    ...chapters.value.map((ch) => `- ${chapterIndexLabel(ch.index)}. ${ch.title}`),
  ];
  try {
    if (!(await copyText(lines.join("\n")))) { throw new Error("copy"); }
    toast.show(t("library.outlineCopied"));
  } catch (e) {
    reportError(e);
  }
}

function toggleFlag(flag: "favorite" | "finished") {
  if (!b.value) return;
  const next = flag === "finished" ? !b.value.isFinished : !b.value.isFavorite;
  api
    .setBookFlag(props.bookId, flag, next)
    .then(() => {
      qc.invalidateQueries({ queryKey: ["book", props.bookId] });
      qc.invalidateQueries({ queryKey: ["books"] });
      qc.invalidateQueries({ queryKey: ["libraryCounts"] });
    })
    .catch(reportError);
}

function chapterIndexLabel(idx: number): string {
  return String(idx + 1).padStart(2, "0");
}

function chapterMetaLabel(ch: Chapter): string {
  const mins = estimateChapterMinutes(ch.charCount);
  if (mins > 0) return t("library.readingTimeMin", { n: mins });
  return t("library.pageShort", { n: ch.index + 1 });
}

const reviewRating = ref(0);
const reviewText = ref("");
const reviewUpdatedAt = ref("");

function reviewStorageKey(id: number): string {
  return `hiread.bookReview.${id}`;
}

function loadBookReview(id: number) {
  const raw = safeGet(reviewStorageKey(id));
  if (!raw) {
    reviewRating.value = 0;
    reviewText.value = "";
    reviewUpdatedAt.value = "";
    return;
  }
  try {
    const parsed = JSON.parse(raw) as { rating?: number; text?: string; updatedAt?: string };
    reviewRating.value = Math.min(5, Math.max(0, Number(parsed.rating) || 0));
    reviewText.value = typeof parsed.text === "string" ? parsed.text : "";
    reviewUpdatedAt.value = typeof parsed.updatedAt === "string" ? parsed.updatedAt : "";
  } catch {
    reviewRating.value = 0;
    reviewText.value = "";
    reviewUpdatedAt.value = "";
  }
}

watch(() => props.bookId, (id) => loadBookReview(id), { immediate: true });

function saveBookReview(notify = true) {
  const payload = {
    rating: reviewRating.value,
    text: reviewText.value.trim(),
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  reviewUpdatedAt.value = payload.updatedAt;
  try {
    localStorage.setItem(reviewStorageKey(props.bookId), JSON.stringify(payload));
    if (notify) toast.show(t("library.reviewSaved"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

function setRating(stars: number) {
  reviewRating.value = reviewRating.value === stars ? 0 : stars;
  saveBookReview(false);
}

async function copyBookReview() {
  if (!b.value) return;
  const stars = reviewRating.value > 0 ? "★".repeat(reviewRating.value) + "☆".repeat(5 - reviewRating.value) : "";
  const body = [
    `${b.value.title}${b.value.author ? ` — ${b.value.author}` : ""}`,
    stars,
    reviewText.value.trim(),
  ]
    .filter(Boolean)
    .join("\n");
  try {
    if (!(await copyText(body))) { throw new Error("copy"); }
    toast.show(t("library.reviewCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

useEscapeKey(() => emit("close"));
</script>

<template>
  <div class="modal-backdrop preview-backdrop" @click.self="emit('close')">
    <div
      ref="panel"
      class="modal preview-modal"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="b ? 'preview-modal-title' : undefined"
      :aria-label="b ? undefined : t('library.preview')"
    >
      <div
        class="preview-stage"
        :data-binding="bindingTone"
        @pointermove="onStageMove"
        @pointerleave="onStageLeave"
      >
        <div class="preview-stage-top">
          <div class="preview-stage-pills">
            <span v-if="b" class="preview-format-pill">
              {{ b.format.toUpperCase() }} · {{ sizeText }}
            </span>
          </div>
          <button
            type="button"
            class="preview-close-btn"
            :title="t('common.close')"
            :aria-label="t('common.close')"
            @click="emit('close')"
          >
            <Icon name="x" :size="15" />
          </button>
        </div>

        <div v-if="b" class="preview-book-3d" :style="book3dStyle">
          <div class="preview-book-cover" :data-format="b.format" :data-binding="bindingTone">
            <img v-if="coverUrl" :src="coverUrl" alt="" />
            <div v-else class="book-cover-fallback cloth-edition" :data-binding="bindingTone">
              <span class="cloth-frame" aria-hidden="true" />
              <span class="book-cover-initials">{{ initials }}</span>
              <span class="book-cover-format">{{ b.format.toUpperCase() }}</span>
            </div>
            <div v-if="pct > 0 && !b.isFinished" class="book-progress" aria-hidden="true">
              <div class="book-progress-fill" :style="{ transform: `scaleX(${b.percent})` }" />
            </div>
          </div>
          <div class="preview-book-pages" aria-hidden="true" />
        </div>
        <div v-else class="preview-stage-loading">
          <div class="sk-line" style="width: 120px; height: 180px; border-radius: 8px" />
        </div>
      </div>

      <div v-if="b" class="preview-body">
        <div class="preview-badges">
          <span class="preview-pill" :class="{ accent: pct > 0 && !b.isFinished, done: b.isFinished }">
            {{ statusLabel }}
          </span>
          <button
            v-if="shelfName"
            type="button"
            class="preview-pill preview-pill-btn"
            @click="jumpToShelf"
          >
            <Icon name="folder" :size="11" />
            {{ shelfName }}
          </button>
        </div>

        <h2 id="preview-modal-title" class="preview-title">{{ b.title }}</h2>
        <p class="preview-author">{{ b.author || t("library.unknownAuthor") }}</p>
        <p class="preview-desc">
          {{ b.description || t("library.noDescription") }}
        </p>

        <div class="preview-actions">
          <button type="button" class="preview-cta-primary" @click="openReader">
            <span>{{ pct > 0 && !b.isFinished ? t("library.continueReading") : t("library.startReading") }}</span>
            <Icon name="chevron-right" :size="14" />
          </button>
          <button type="button" class="preview-cta-secondary" @click="openDetails">
            <Icon name="text" :size="13" />
            <span>{{ t("library.editDetails") }}</span>
          </button>
          <button
            type="button"
            class="preview-icon-btn preview-ai-btn"
            :title="t('ai.ask')"
            :aria-label="t('ai.ask')"
            @click="openAskAi"
          >
            <Icon name="sparkle" :size="15" />
          </button>
          <button
            type="button"
            class="preview-icon-btn preview-copy-btn"
            :title="t('library.copyCitation')"
            :aria-label="t('library.copyCitation')"
            @click="copyCitation"
          >
            <Icon name="copy" :size="14" />
          </button>
          <button
            type="button"
            class="preview-icon-btn"
            :class="{ on: b.isFavorite }"
            :title="b.isFavorite ? t('library.unfavorite') : t('library.favorite')"
            :aria-label="b.isFavorite ? t('library.unfavorite') : t('library.favorite')"
            @click="toggleFlag('favorite')"
          >
            <Icon :name="b.isFavorite ? 'star-fill' : 'star'" :size="15" />
          </button>
          <button
            type="button"
            class="preview-icon-btn"
            :class="{ on: b.isFinished }"
            :title="b.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
            :aria-label="b.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
            @click="toggleFlag('finished')"
          >
            <Icon name="check" :size="15" />
          </button>
        </div>

        <div class="preview-chips">
          <span class="preview-chip">{{ b.format.toUpperCase() }}</span>
          <span v-if="b.format === 'pdf' && b.pageCount" class="preview-chip">
            {{ t("library.pagesCount", { n: b.pageCount }).toUpperCase() }}
          </span>
          <span v-else-if="b.chapterCount" class="preview-chip">
            {{ t("library.chaptersCount", { n: b.chapterCount }).toUpperCase() }}
          </span>
          <span v-if="minutesLeft > 0 && !b.isFinished && pct > 0" class="preview-chip">
            {{ t("library.minutesLeft", { n: minutesLeft }).toUpperCase() }}
          </span>
          <span v-else-if="totalMinutes > 0 && !b.isFinished" class="preview-chip">
            {{ t("library.readingTimeMin", { n: totalMinutes }).toUpperCase() }}
          </span>
          <span v-if="b.publishedAt" class="preview-chip">{{ b.publishedAt }}</span>
          <button
            v-for="tg in b.tags ?? []"
            :key="tg.id"
            type="button"
            class="preview-chip preview-chip-tag preview-chip-btn"
            :style="{ '--tag': tagColor(tg.color) }"
            @click="jumpToTag(tg.id, tg.name)"
          >
            <span class="preview-chip-dot" />
            {{ tg.name.toUpperCase() }}
          </button>
        </div>

        <div class="preview-review-box">
          <div class="preview-review-head">
            <span class="preview-look-eyebrow">{{ t("library.myReview") }}</span>
            <span v-if="reviewUpdatedAt" class="preview-review-date">{{ reviewUpdatedAt }}</span>
            <button
              v-if="reviewRating > 0 || reviewText.trim()"
              type="button"
              class="preview-look-copy"
              @click="copyBookReview"
            >
              <Icon name="copy" :size="11" />
              {{ t("library.copyReview") }}
            </button>
          </div>
          <div class="preview-stars" role="group" :aria-label="t('library.myReview')">
            <button
              v-for="n in 5"
              :key="n"
              type="button"
              class="preview-star-btn"
              :class="{ on: n <= reviewRating }"
              :aria-pressed="n <= reviewRating"
              :aria-label="`${n} / 5`"
              @click="setRating(n)"
            >
              <Icon :name="n <= reviewRating ? 'star-fill' : 'star'" :size="14" />
            </button>
          </div>
          <div class="preview-review-editor">
            <textarea
              v-model="reviewText"
              class="preview-review-input"
              rows="2"
              :placeholder="t('library.reviewPlaceholder')"
              :aria-label="t('library.myReview')"
            />
            <button type="button" class="s-btn preview-review-save" @click="saveBookReview(true)">
              {{ t("common.save") }}
            </button>
          </div>
        </div>

        <div v-if="recentHighlights.length" class="preview-highlights-box">
          <div class="preview-look-head">
            <span class="preview-look-eyebrow">{{ t("library.bookHighlights") }}</span>
            <div class="preview-look-head-right">
              <button
                type="button"
                class="preview-look-copy"
                @click="openAllBookHighlights"
              >
                {{ t("library.showAllHighlights") }}
              </button>
              <span class="preview-look-count">{{ totalHighlightsCount }}</span>
            </div>
          </div>
          <div class="preview-hl-list">
            <button
              v-for="hl in recentHighlights"
              :key="hl.id"
              type="button"
              class="preview-hl-item"
              @click="openHighlight(hl)"
            >
              <span class="preview-hl-bar" :style="{ background: hlSwatch(hl.color) }" aria-hidden="true" />
              <span class="preview-hl-content">
                <span class="preview-hl-quote">{{ hl.quote }}</span>
                <span v-if="hl.note.trim()" class="preview-hl-note">{{ hl.note }}</span>
              </span>
            </button>
          </div>
        </div>

        <div class="preview-look-inside">
          <div class="preview-look-head">
            <span class="preview-look-eyebrow">{{ t("library.lookInside") }}</span>
            <div class="preview-look-head-right">
              <button
                v-if="chapters.length"
                type="button"
                class="preview-look-copy"
                :title="t('library.copyOutline')"
                :aria-label="t('library.copyOutline')"
                @click="copyOutline"
              >
                <Icon name="copy" :size="11" />
                {{ t("library.copyOutline") }}
              </button>
              <span v-if="chapters.length" class="preview-look-count">
                {{ chapterFilter.trim() ? `${filteredChapters.length} / ${chapters.length}` : chapters.length }}
              </span>
            </div>
          </div>

          <label v-if="chapters.length > 8" class="preview-toc-search">
            <Icon name="search" :size="12" />
            <input
              v-model="chapterFilter"
              type="search"
              :placeholder="t('library.filterChapters')"
              :aria-label="t('library.filterChapters')"
              @keydown.escape.stop.prevent="chapterFilter ? (chapterFilter = '') : undefined"
            />
            <button
              v-if="chapterFilter"
              type="button"
              class="preview-toc-search-clear"
              :aria-label="t('library.clearSearch')"
              @click="chapterFilter = ''"
            >
              <Icon name="x" :size="11" />
            </button>
          </label>

          <div v-if="chapters.length" class="preview-toc-list">
            <template v-if="visibleChapters.length">
              <button
                v-for="ch in visibleChapters"
                :key="ch.index"
                type="button"
                class="preview-toc-row"
                :class="{ current: b.progress?.chapterIndex === ch.index && pct > 0 }"
                @click="openChapter(ch.index)"
              >
                <span class="preview-toc-num">{{ chapterIndexLabel(ch.index) }}</span>
                <span class="preview-toc-title">{{ ch.title }}</span>
                <span class="preview-toc-leader" aria-hidden="true" />
                <span class="preview-toc-meta">{{ chapterMetaLabel(ch) }}</span>
              </button>

              <button
                v-if="!chapterFilter.trim() && chapters.length > 6"
                type="button"
                class="preview-toc-more"
                @click="showAllChapters = !showAllChapters"
              >
                {{
                  showAllChapters
                    ? t("library.showFewerChapters")
                    : t("library.showAllChapters", { n: chapters.length })
                }}
              </button>
            </template>
            <div v-else class="preview-toc-empty">
              {{ t("library.noChapterMatches") }}
            </div>
          </div>
          <div v-else class="preview-toc-empty">
            {{ t("library.noChapters") }}
          </div>
        </div>
      </div>

      <div v-else-if="book.isError.value" class="preview-body">
        <div class="empty">
          <div>{{ t("library.loadError") }}</div>
          <button type="button" class="empty-retry" @click="book.refetch()">
            {{ t("common.retry") }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
