<script setup lang="ts">
// Single highlight tile shown in the global Highlights browser. Stateless:
// click emits `select`; the parent decides what to do (jump to source).
//
// Visual redesign (2026-07-05, "quiet spine"): a flat hiread-native card —
// --sheet body, 1px --hair border, --shadow-raise — where the highlight
// colour appears exactly once, as a slim inset spine on the left edge
// painted with the verbatim swatch from highlightColors.ts (pixel-identical
// to the toolbar filter dots). Replaces the 2026-07-02 "aurora gradient
// border + vinyl disc" look, whose multi-hue borders destroyed per-colour
// legibility and whose quote also suffered a leaked popover style (the
// global .hl-quote rule — since scoped to .hl-popover; inner classes here
// are namespaced hlc-* so they can never collide again).
//
// v2 refinement: the spine becomes a live instrument — it casts a faint
// static bloom of its own colour into the card and stretches 2px per end
// under engagement — while the type snaps to an integer 14/22 grid with
// CJK-aware micro-typography, and every state change (grounded hover,
// seated press, dark glass-rim catch) rides one damped motion signature.

import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { HighlightWithContext } from "../types";
import { relTime } from "../lib/time";
import { highlightBg, highlightSwatch } from "../lib/highlightColors";
import { toast } from "../stores/toasts";
import Icon from "./Icon.vue";
import { copyText } from "../lib/clipboard";

const props = withDefaults(
  defineProps<{
    highlight: HighlightWithContext;
    /** Suppress the article title in the meta line. Used by HighlightsPane's
     *  grouped mode where the surrounding group header already shows it. */
    hideArticle?: boolean;
    /** Render the card as the keyboard-active item (accent border + ring). */
    selected?: boolean;
    /** Offer the hover checkbox at all. The browse grid passes true; the
     *  review tab (spaced repetition) leaves it off. */
    checkable?: boolean;
    /** A multi-select is in progress somewhere in the list: keep every card's
     *  checkbox visible (not just on hover) and route plain clicks to `toggle`
     *  instead of navigation, Gmail-style. */
    selecting?: boolean;
    /** This card is part of the current multi-select. */
    checked?: boolean;
  }>(),
  { hideArticle: false, selected: false, checkable: false, selecting: false, checked: false },
);
const emit = defineEmits<{
  (e: "select", h: HighlightWithContext): void;
  (e: "openExternal", h: HighlightWithContext): void;
  (e: "menu", h: HighlightWithContext, ev: MouseEvent): void;
  /** Toggle this card's multi-select membership. The originating event rides
   *  along (mouse or keyboard) so the pane can read shiftKey for ranges. */
  (e: "toggle", h: HighlightWithContext, ev: MouseEvent | KeyboardEvent): void;
  (e: "filter-book", bookTitle: string): void;
  (e: "ask-ai", h: HighlightWithContext): void;
  (e: "card", h: HighlightWithContext): void;
}>();

// The card's one colour channel: --hl paints the spine, --hl-wash backs the
// quote's ::selection. Resolved through the shared lib (which owns the
// fallback-to-yellow contract), not a local class map, so the spine always
// matches the toolbar filter dots exactly.
const { t } = useI18n();

const colorVars = computed(() => ({
  "--hl": highlightSwatch(props.highlight.color),
  "--hl-wash": highlightBg(props.highlight.color),
}));

const when = computed(() => relTime(props.highlight.createdAt));

// Cmd/Ctrl-click opens the source URL without entering the in-app reader,
// matching how Mac apps treat ⌘-click as "open in browser". Plain click
// falls through to `select` — UNLESS the user has just drag-selected text
// inside this card (a partial-quote copy gesture); in that case we leave
// the user's selection alone and don't navigate away. Right-click always
// raises the context menu.
function onClick(e: MouseEvent): void {
  // Drag-select check: if the active selection is non-collapsed AND the
  // anchor lives inside this card, the user is trying to copy a snippet,
  // not navigate. Bail out so the selection survives.
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().length > 0) {
    const anchor = sel.anchorNode;
    const cardEl = (e.currentTarget as HTMLElement | null) ?? null;
    if (cardEl && anchor && cardEl.contains(anchor as Node)) return;
  }
  // While a multi-select is in progress, a plain click grows/shrinks the
  // selection instead of navigating away mid-flow (⌘-click above still opens
  // the source, and Esc / the action bar's cancel exits the mode).
  if (props.selecting) {
    emit("toggle", props.highlight, e);
    return;
  }
  emit("select", props.highlight);
}
// The checkbox is its own click target so it works before any selection
// exists (when `selecting` is still false) without hijacking card clicks.
function onCheckClick(e: MouseEvent): void {
  e.stopPropagation();
  emit("toggle", props.highlight, e);
}
function onContextmenu(e: MouseEvent): void {
  e.preventDefault();
  emit("menu", props.highlight, e);
}
// Enter / Space activate the card when it has keyboard focus, matching the
// `<button>` semantics we give up by using a div as the interactive root.
// While a multi-select is in progress they toggle membership instead —
// keyboard parity with the click routing above.
const copied = ref(false);
const expanded = ref(false);
const isLongQuote = computed(() => props.highlight.quote.length > 160);
let copiedTimer: number | undefined;
onBeforeUnmount(() => clearTimeout(copiedTimer));

async function onCopyQuote(e: MouseEvent): Promise<void> {
  e.stopPropagation();
  try {
    if (!(await copyText(props.highlight.quote))) { throw new Error("copy"); }
    copied.value = true;
    toast.show(t("highlights.quoteCopied"));
    clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => {
      copied.value = false;
    }, 1500);
  } catch {
    // Ignore clipboard rejection in restricted environments
  }
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    if (props.selecting) emit("toggle", props.highlight, e);
    else emit("select", props.highlight);
  }
}
</script>

<template>
  <article
    :class="['hl-card', { active: selected, checkable, selecting, checked }]"
    :style="colorVars"
    :tabindex="0"
    @click="onClick"
    @keydown="onKeydown"
    @contextmenu="onContextmenu"
  >
    <button
      type="button"
      v-if="checkable"
      class="hlc-check"
      :title="t('highlights.select')"
      :aria-label="t('highlights.select')"
      :aria-pressed="checked"
      tabindex="-1"
      @click="onCheckClick"
    >
      <Icon v-if="checked" name="check" :size="11" />
    </button>
    <blockquote class="hlc-quote" :class="{ expanded }">{{ highlight.quote }}</blockquote>
    <button
      v-if="isLongQuote"
      type="button"
      class="hlc-expand-btn"
      :aria-expanded="expanded"
      :aria-label="expanded ? t('common.close') : t('library.preview')"
      :title="expanded ? t('common.close') : t('library.preview')"
      @click.stop="expanded = !expanded"
    >
      <Icon name="chevron-down" :size="11" :class="{ rotated: expanded }" />
    </button>
    <p v-if="highlight.note.trim()" class="hlc-note">{{ highlight.note }}</p>
    <div class="hlc-meta">
      <button
        v-if="!hideArticle"
        type="button"
        class="hlc-article hlc-article-btn"
        :title="highlight.bookTitle"
        @click.stop="emit('filter-book', highlight.bookTitle)"
      >
        {{ highlight.bookTitle }}
      </button>
      <span
        v-if="highlight.chapterTitle"
        class="hlc-chapter"
        :title="highlight.chapterTitle"
      >
        {{ highlight.chapterTitle }}
      </span>
      <time class="hlc-time">{{ when }}</time>
      <button
        v-if="!selecting"
        type="button"
        class="hlc-card-btn"
        :title="t('cards.quoteTitle')"
        :aria-label="t('cards.quoteTitle')"
        @click.stop="emit('card', highlight)"
      >
        <Icon name="text" :size="11" />
      </button>
      <button
        v-if="!selecting"
        type="button"
        class="hlc-ai-btn"
        :title="t('highlights.askAi')"
        :aria-label="t('highlights.askAi')"
        @click.stop="emit('ask-ai', highlight)"
      >
        <Icon name="sparkle" :size="11" />
      </button>
      <button
        v-if="!selecting"
        type="button"
        class="hlc-copy-btn"
        :class="{ copied }"
        :title="copied ? t('highlights.quoteCopied') : t('highlights.copyQuote')"
        :aria-label="t('highlights.copyQuote')"
        @click="onCopyQuote"
      >
        <Icon :name="copied ? 'check' : 'copy'" :size="11" />
      </button>
    </div>
  </article>
</template>
