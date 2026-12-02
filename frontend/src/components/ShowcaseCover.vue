<script setup lang="ts">
// A single tactile cover inside the ShelfShowcase 3D fanned arc.
// Owns its own useBookCover lifecycle so ObjectURLs are allocated and revoked per cover.

import { computed } from "vue";
import { useUi } from "../stores/ui";
import { useBookCover } from "../composables/useBookCover";
import { bookBindingTone, bookInitials } from "../lib/bookMeta";
import type { Book } from "../types";

const props = defineProps<{
  book: Book;
  active: boolean;
  index: number;
  total: number;
}>();

defineEmits<{
  (e: "select"): void;
  (e: "open"): void;
}>();

const ui = useUi();
const { coverUrl } = useBookCover(
  computed(() => props.book.id),
  computed(() => !!props.book.hasCover && ui.prefs.showCovers),
);

const initials = computed(() => bookInitials(props.book.title));
const bindingTone = computed(() => bookBindingTone(props.book));

const fanStyle = computed(() => {
  const mid = (props.total - 1) / 2;
  const offset = props.index - mid;
  const deg = offset * 6.5;
  const y = Math.abs(offset) * 5;
  const x = offset * 24;
  return {
    "--fan-rot": `${deg}deg`,
    "--fan-x": `${x}px`,
    "--fan-y": `${y}px`,
    zIndex: props.active ? 20 : 10 - Math.round(Math.abs(offset)),
  };
});
</script>

<template>
  <button
    type="button"
    class="showcase-fan-item"
    :class="{ active }"
    :style="fanStyle"
    :title="book.title"
    :aria-label="book.title"
    :aria-pressed="active"
    @click.stop="$emit('select')"
    @dblclick.stop="$emit('open')"
  >
    <div class="showcase-fan-cover" :data-format="book.format" :data-binding="bindingTone">
      <img v-if="coverUrl" :src="coverUrl" alt="" />
      <div v-else class="book-cover-fallback cloth-edition" :data-binding="bindingTone">
        <span class="cloth-frame" aria-hidden="true" />
        <span class="book-cover-initials">{{ initials }}</span>
        <span class="book-cover-format">{{ book.format.toUpperCase() }}</span>
      </div>
      <div v-if="book.percent > 0 && !book.isFinished" class="book-progress" aria-hidden="true">
        <div class="book-progress-fill" :style="{ transform: `scaleX(${book.percent})` }" />
      </div>
    </div>
  </button>
</template>
