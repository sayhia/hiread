<script setup lang="ts">
// One book in the library grid: its cover (or a cloth-bound typographic stand-in
// when the file carried none), title, author, quick-preview pill, and progress.

import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useUi } from "../stores/ui";
import { useBookCover } from "../composables/useBookCover";
import { bookBindingTone, bookInitials, estimateMinutesLeft } from "../lib/bookMeta";
import type { Book } from "../types";
import { tagColor } from "../lib/tagColors";
import Icon from "./Icon.vue";

const props = defineProps<{
  book: Book;
  selected?: boolean;
  checkable?: boolean;
  selecting?: boolean;
  checked?: boolean;
}>();

const emit = defineEmits<{
  (e: "open"): void;
  (e: "preview"): void;
  (e: "menu", ev: MouseEvent): void;
  (e: "toggle-flag", flag: "favorite" | "finished"): void;
  (e: "toggle", ev: MouseEvent | KeyboardEvent): void;
}>();

const { t } = useI18n();
const ui = useUi();

const { coverUrl } = useBookCover(
  computed(() => props.book.id),
  computed(() => !!props.book.hasCover && ui.prefs.showCovers),
);

const initials = computed(() => bookInitials(props.book.title));
const bindingTone = computed(() => bookBindingTone(props.book));
const percent = computed(() => Math.round(props.book.percent * 100));
const minutesLeft = computed(() =>
  estimateMinutesLeft(props.book.charCount, props.book.percent),
);
const totalMinutes = computed(() =>
  props.book.charCount > 0 ? Math.max(1, Math.round(props.book.charCount / 300)) : 0,
);

const visibleTags = computed(() => (props.book.tags ?? []).slice(0, 2));
const extraTagCount = computed(() => Math.max(0, (props.book.tags ?? []).length - 2));

function onCardDragStart(ev: DragEvent) {
  if (!ev.dataTransfer) return;
  ev.dataTransfer.effectAllowed = "copy";
  ev.dataTransfer.setData("application/x-hiread-book", String(props.book.id));
  ev.dataTransfer.setData("text/plain", `book:${props.book.id}`);
}

function onCardClick(ev: MouseEvent) {
  if (props.checkable && (props.selecting || ev.metaKey || ev.ctrlKey || ev.shiftKey)) {
    emit("toggle", ev);
    return;
  }
  emit("open");
}

function onCheckClick(ev: MouseEvent) {
  ev.stopPropagation();
  emit("toggle", ev);
}
</script>

<template>
  <div
    class="book-card"
    :class="{ selected, checkable, selecting, checked }"
    draggable="true"
    @click="onCardClick"
    @contextmenu.prevent="$emit('menu', $event)"
    @dragstart="onCardDragStart"
  >
    <div class="book-cover" :data-format="book.format" :data-binding="bindingTone">
      <button
        type="button"
        class="book-cover-hit"
        :aria-label="book.title"
        @click.stop="onCardClick"
      />
      <button
        v-if="checkable"
        type="button"
        class="book-check"
        :title="t('library.select')"
        :aria-label="`${t('library.select')}: ${book.title}`"
        :aria-pressed="checked"
        tabindex="-1"
        @click="onCheckClick"
      >
        <Icon v-if="checked" name="check" :size="11" />
      </button>
      <img v-if="coverUrl" :src="coverUrl" alt="" loading="lazy" />
      <div v-else class="book-cover-fallback cloth-edition" :data-binding="bindingTone">
        <span class="cloth-frame" aria-hidden="true" />
        <span class="book-cover-initials">{{ initials }}</span>
        <span class="book-cover-format">{{ book.format.toUpperCase() }}</span>
      </div>
      <span v-if="book.isFavorite" class="book-flag favorite" aria-hidden="true">
        <Icon name="star-fill" :size="12" />
      </span>
      <span v-if="book.isFinished" class="book-flag finished" aria-hidden="true">
        <Icon name="check" :size="12" />
      </span>
      <span v-if="coverUrl" class="book-format-badge">{{ book.format.toUpperCase() }}</span>

      <button
        v-if="!selecting"
        type="button"
        class="book-preview-pill"
        :title="t('library.preview')"
        :aria-label="`${t('library.preview')}: ${book.title}`"
        @click.stop="$emit('preview')"
      >
        <span>{{ t("library.preview") }}</span>
        <Icon name="chevron-right" :size="11" />
      </button>

      <div v-if="!selecting" class="book-quick-actions" @click.stop>
        <button
          type="button"
          class="book-qa-btn"
          :class="{ on: book.isFavorite }"
          :title="book.isFavorite ? t('library.unfavorite') : t('library.favorite')"
          :aria-label="book.isFavorite ? t('library.unfavorite') : t('library.favorite')"
          @click.stop="$emit('toggle-flag', 'favorite')"
        >
          <Icon :name="book.isFavorite ? 'star-fill' : 'star'" :size="12" />
        </button>
        <button
          type="button"
          class="book-qa-btn"
          :class="{ on: book.isFinished }"
          :title="book.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
          :aria-label="book.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
          @click.stop="$emit('toggle-flag', 'finished')"
        >
          <Icon name="check" :size="12" />
        </button>
        <button
          type="button"
          class="book-qa-btn book-qa-ai"
          :title="t('ai.ask')"
          :aria-label="t('ai.ask')"
          @click.stop="ui.requestAi(undefined, 'ask', book.id)"
        >
          <Icon name="sparkle" :size="12" />
        </button>
        <button
          type="button"
          class="book-qa-btn"
          :title="t('studio.moreActions')"
          :aria-label="t('studio.moreActions')"
          @click.stop="$emit('menu', $event)"
        >
          <Icon name="more" :size="12" />
        </button>
      </div>
      <div v-if="percent > 0 && !book.isFinished" class="book-progress" aria-hidden="true">
        <div class="book-progress-fill" :style="{ transform: `scaleX(${book.percent})` }" />
      </div>
    </div>
    <div class="book-title">{{ book.title }}</div>
    <div class="book-sub">
      <span v-if="book.author" class="book-author">{{ book.author }}</span>
      <span v-else class="book-author book-author-unknown">{{ t("library.unknownAuthor") }}</span>
      <div v-if="visibleTags.length" class="book-tags">
        <button
          v-for="tg in visibleTags"
          :key="tg.id"
          type="button"
          class="book-tag book-tag-btn"
          :style="{ '--tag': tagColor(tg.color) }"
          @click.stop="ui.select({ kind: 'tag', value: tg.id }, tg.name)"
        >{{ tg.name }}</button>
        <span
          v-if="extraTagCount"
          class="book-tag book-tag-more"
          :title="(book.tags ?? []).slice(2).map((tg) => tg.name).join(', ')"
        >+{{ extraTagCount }}</span>
      </div>
    </div>
    <div class="book-row-extra">
      <button
        type="button"
        class="book-row-preview-btn"
        :title="t('ai.ask')"
        :aria-label="t('ai.ask')"
        @click.stop="ui.requestAi(undefined, 'ask', book.id)"
      >
        <Icon name="sparkle" :size="12" />
      </button>
      <button
        type="button"
        class="book-row-preview-btn"
        :class="{ on: book.isFavorite }"
        :title="book.isFavorite ? t('library.unfavorite') : t('library.favorite')"
        :aria-label="book.isFavorite ? t('library.unfavorite') : t('library.favorite')"
        @click.stop="$emit('toggle-flag', 'favorite')"
      >
        <Icon :name="book.isFavorite ? 'star-fill' : 'star'" :size="12" />
      </button>
      <button
        type="button"
        class="book-row-preview-btn book-row-finish-btn"
        :class="{ on: book.isFinished }"
        :title="book.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
        :aria-label="book.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
        @click.stop="$emit('toggle-flag', 'finished')"
      >
        <Icon name="check" :size="12" />
      </button>
      <button
        type="button"
        class="book-row-preview-btn"
        :title="t('library.preview')"
        :aria-label="`${t('library.preview')}: ${book.title}`"
        @click.stop="$emit('preview')"
      >
        <Icon name="eye" :size="12" />
      </button>
      <span class="book-row-format">{{ book.format.toUpperCase() }}</span>
      <span v-if="book.isFinished" class="book-row-pct done">{{ t("library.finishedBadge") }}</span>
      <span v-else-if="percent > 0" class="book-row-pct">{{ percent }}%</span>
    </div>
    <div v-if="ui.prefs.showReadingTime && percent > 0 && !book.isFinished && minutesLeft > 0" class="book-meta">
      <span class="book-meta-pct">{{ percent }}%</span> · {{ t("library.minutesLeft", { n: minutesLeft }) }}
    </div>
    <div v-else-if="book.isFinished" class="book-meta book-meta-done">
      <Icon name="check" :size="10" /> {{ t("library.finishedBadge") }}
    </div>
    <div v-else-if="ui.prefs.showReadingTime && totalMinutes > 0" class="book-meta">
      {{ t("library.readingTimeMin", { n: totalMinutes }) }}
    </div>
  </div>
</template>
