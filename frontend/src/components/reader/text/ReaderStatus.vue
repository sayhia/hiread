<script setup lang="ts">
// The line at the foot of the page.
//
// A chapter says where it is at its head — chapter three of nine, eight
// minutes left, the section being read — and the head is on the first screen
// and nowhere else. Scrolling down it is a mild loss. Reading in pages it is
// total: from the second page on, a reader has nothing at all to go on, and
// there is no page number anywhere in the app to make up for it.
//
// So: a quiet line under the text, off unless it is wanted, holding only the
// three things worth knowing without looking up — where you are, how much of
// the chapter is left, and what time it is — plus an optional calm focus timer.

import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useUi } from "../../../stores/ui";
import { toast } from "../../../stores/toasts";
import Icon from "../../Icon.vue";

const props = defineProps<{
  /** Which page of how many, when the chapter is read in pages. */
  page?: number;
  pages?: number;
  /** Which column of how many, when a vertical (古籍) chapter is scrolled —
   *  the scrolled reader's page. */
  col?: number;
  cols?: number;
  /** How far through, 0–1 — what a scrolled chapter has instead of a page. */
  ratio: number;
  /** Minutes left in the chapter. A PDF has pages, not words, so this is
   *  omitted rather than invented. */
  minutesLeft?: number;
  /** Whole-book completion ratio (0–1), shown alongside page/column indicators. */
  bookPercent?: number;
  /** Hidden with the rest of the chrome while the reader is going down. */
  visible: boolean;
}>();

const { t, locale } = useI18n();
const ui = useUi();

const paged = computed(() => props.pages != null && props.pages > 1);

const place = computed(() => {
  if (!ui.readerShowPage) return "";
  if (paged.value) {
    return t("reader.pageOf", { n: props.page ?? 1, total: props.pages });
  }
  if (props.cols != null && props.cols > 1) {
    return t("reader.colOf", { n: props.col ?? 1, total: props.cols });
  }
  return t("reader.progressPct", { n: Math.round(props.ratio * 100) });
});

const bookPctLabel = computed(() => {
  if (!ui.readerShowPage || props.bookPercent == null || props.bookPercent <= 0) return "";
  if (props.cols != null && props.cols > 1) return "";
  return t("reader.bookProgressPct", { n: Math.round(props.bookPercent * 100) });
});

// Calm reading session timer: ticks once per minute so it never flickers.
const sessionMins = ref(0);
const sessionTimer = window.setInterval(() => {
  sessionMins.value += 1;
}, 60_000);

// Optional Pomodoro / Focus Reading Timer (15m / 25m / 45m).
const FOCUS_PRESETS = [15, 25, 45] as const;
const focusPickerOpen = ref(false);
const focusDurationMins = ref<number>(0);
const focusRemainingSec = ref<number>(0);
const focusRunning = ref(false);
let focusInterval: number | undefined;

const focusFormatted = computed(() => {
  const m = Math.floor(focusRemainingSec.value / 60);
  const s = focusRemainingSec.value % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
});

function clearFocusInterval() {
  if (focusInterval !== undefined) {
    window.clearInterval(focusInterval);
    focusInterval = undefined;
  }
}

function startFocusInterval() {
  clearFocusInterval();
  focusInterval = window.setInterval(() => {
    if (focusRemainingSec.value <= 1) {
      clearFocusInterval();
      focusRemainingSec.value = 0;
      focusRunning.value = false;
      const completed = focusDurationMins.value;
      focusDurationMins.value = 0;
      toast.show(t("reader.focusTimerDone", { n: completed }));
      return;
    }
    focusRemainingSec.value -= 1;
  }, 1_000);
}

function startFocus(mins: number) {
  focusPickerOpen.value = false;
  focusDurationMins.value = mins;
  focusRemainingSec.value = mins * 60;
  focusRunning.value = true;
  startFocusInterval();
}

function toggleFocusPause() {
  if (focusRemainingSec.value <= 0) return;
  if (focusRunning.value) {
    focusRunning.value = false;
    clearFocusInterval();
  } else {
    focusRunning.value = true;
    startFocusInterval();
  }
}

function resetFocus() {
  clearFocusInterval();
  focusRunning.value = false;
  focusDurationMins.value = 0;
  focusRemainingSec.value = 0;
  focusPickerOpen.value = false;
}

// The clock ticks on the minute rather than on the second: a reader glancing
// down wants the time, and a digit changing in the corner of the eye every
// second is the opposite of reading.
const now = ref("");
let clock: number | undefined;
function tick() {
  now.value = new Date().toLocaleTimeString(locale.value, { hour: "2-digit", minute: "2-digit" });
  clock = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
}
watch(
  () => [ui.readerShowClock, locale.value] as const,
  ([on]) => {
    window.clearTimeout(clock);
    clock = undefined;
    if (on) tick();
    else now.value = "";
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  window.clearTimeout(clock);
  window.clearInterval(sessionTimer);
  clearFocusInterval();
});

const anything = computed(
  () =>
    ui.readerShowPage ||
    (ui.readerShowLeft && props.minutesLeft != null) ||
    ui.readerShowClock ||
    focusRemainingSec.value > 0,
);
</script>

<template>
  <div
    v-if="anything"
    class="reader-status"
    :class="{ hidden: !visible }"
    aria-live="off"
    :aria-hidden="visible ? undefined : 'true'"
  >
    <span v-if="place">{{ place }}</span>
    <span v-if="bookPctLabel" class="reader-status-book">{{ bookPctLabel }}</span>
    <span v-if="ui.readerShowLeft && minutesLeft != null">{{ t("reader.minutesLeft", { n: minutesLeft }) }}</span>
    <span v-if="sessionMins > 0 && (ui.readerShowLeft || ui.readerShowClock)" class="reader-status-session">
      {{ t("reader.sessionTime", { n: sessionMins }) }}
    </span>
    <span v-if="ui.readerShowClock && now">{{ now }}</span>

    <span class="reader-focus-wrap">
      <template v-if="focusRemainingSec > 0">
        <span class="reader-focus-pill" :class="{ paused: !focusRunning }">
          <button
            type="button"
            class="reader-focus-toggle"
            :title="focusRunning ? t('reader.focusTimerPause') : t('reader.focusTimerResume')"
            :aria-label="focusRunning ? t('reader.focusTimerPause') : t('reader.focusTimerResume')"
            @click="toggleFocusPause"
          >
            <span class="reader-focus-dot" aria-hidden="true" />
            <span class="reader-focus-time">{{ focusFormatted }}</span>
          </button>
          <button
            type="button"
            class="reader-focus-reset"
            :title="t('reader.focusTimerReset')"
            :aria-label="t('reader.focusTimerReset')"
            @click="resetFocus"
          >
            <Icon name="x" :size="10" />
          </button>
        </span>
      </template>
      <template v-else-if="focusPickerOpen">
        <span class="reader-focus-presets" role="group" :aria-label="t('reader.focusTimer')">
          <button
            v-for="m in FOCUS_PRESETS"
            :key="m"
            type="button"
            class="reader-focus-preset"
            :title="t('reader.focusTimerStart', { n: m })"
            @click="startFocus(m)"
          >
            {{ m }}m
          </button>
          <button
            type="button"
            class="reader-focus-reset"
            :title="t('common.close')"
            :aria-label="t('common.close')"
            @click="focusPickerOpen = false"
          >
            <Icon name="x" :size="10" />
          </button>
        </span>
      </template>
      <button
        v-else
        type="button"
        class="reader-focus-trigger"
        :title="t('reader.focusTimer')"
        @click="focusPickerOpen = true"
      >
        <Icon name="clock" :size="11" />
        <span>{{ t("reader.focusTimer") }}</span>
      </button>
    </span>
  </div>
</template>
