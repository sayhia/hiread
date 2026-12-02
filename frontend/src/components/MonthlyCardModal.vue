<script setup lang="ts">
// Monthly Reading Card Modal (inspired by Shiguang Reader's monthlycard.js):
// lets readers browse month-by-month reading summaries, switch card palettes,
// copy Markdown reports, or export a shareable PNG card.

import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import { toast } from "../stores/toasts";
import type { Book, HighlightWithContext } from "../types";
import Icon from "./Icon.vue";
import { copyText } from "../lib/clipboard";

interface CardTheme {
  id: "paper" | "ink" | "celadon" | "sunset" | "forest";
  labelKey: string;
  bg: string;
  bgTo: string;
  ink: string;
  muted: string;
  accent: string;
  line: string;
}

const CARD_THEMES: CardTheme[] = [
  { id: "paper", labelKey: "cards.themePaper", bg: "#f5eddd", bgTo: "#ecdfc7", ink: "#332b20", muted: "#8a7860", accent: "#a4743f", line: "rgba(94,73,48,0.22)" },
  { id: "ink", labelKey: "cards.themeInk", bg: "#181c1f", bgTo: "#22282c", ink: "#eae3d5", muted: "#96958b", accent: "#c8a46c", line: "rgba(206,198,181,0.2)" },
  { id: "celadon", labelKey: "cards.themeCeladon", bg: "#e9f0e8", bgTo: "#dde8dc", ink: "#2b3a30", muted: "#6e8074", accent: "#5f7d5f", line: "rgba(55,78,58,0.2)" },
  { id: "sunset", labelKey: "cards.themeSunset", bg: "#fbf3ea", bgTo: "#f5decc", ink: "#452b1a", muted: "#8f684c", accent: "#c96a3b", line: "rgba(120,62,25,0.22)" },
  { id: "forest", labelKey: "cards.themeForest", bg: "#142019", bgTo: "#1e3025", ink: "#d2e5d7", muted: "#7e9c88", accent: "#62ab7e", line: "rgba(195,214,204,0.2)" },
];

const props = defineProps<{
  books: Book[];
  highlights: HighlightWithContext[];
}>();

const emit = defineEmits<{ (e: "close"): void }>();

const { t } = useI18n();
const dialogRef = ref<HTMLDivElement>();
useFocusTrap(dialogRef);
useEscapeKey(() => emit("close"));

const now = new Date();
const monthOffset = ref(0); // 0 = current month, -1 = previous month, etc.
const quoteCursor = ref(0);
const themeId = ref<CardTheme["id"]>("celadon");

const activeTheme = computed(
  () => CARD_THEMES.find((x) => x.id === themeId.value) ?? CARD_THEMES[0],
);

const targetDate = computed(() => new Date(now.getFullYear(), now.getMonth() + monthOffset.value, 1));
const targetYear = computed(() => targetDate.value.getFullYear());
const targetMonthNum = computed(() => targetDate.value.getMonth() + 1);
const targetMonthKey = computed(
  () => `${targetYear.value}-${String(targetMonthNum.value).padStart(2, "0")}`,
);

function parseDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw.includes("T") ? raw : raw.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d;
}

function monthKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function dayKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const summary = computed(() => {
  const mk = targetMonthKey.value;
  const activeDays = new Set<string>();
  const touchedBooks: Book[] = [];
  const monthHighlights: HighlightWithContext[] = [];

  for (const b of props.books) {
    const d1 = parseDate(b.lastReadAt);
    const d2 = parseDate(b.addedAt);
    let matched = false;
    for (const d of [d1, d2]) {
      if (d && monthKeyOf(d) === mk) {
        activeDays.add(dayKeyOf(d));
        matched = true;
      }
    }
    if (matched) touchedBooks.push(b);
  }

  for (const h of props.highlights) {
    const d = parseDate(h.createdAt);
    if (d && monthKeyOf(d) === mk) {
      activeDays.add(dayKeyOf(d));
      monthHighlights.push(h);
    }
  }

  const finishedBooks = touchedBooks.filter((b) => b.isFinished).length;
  const topBooks = touchedBooks
    .slice()
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 3);
  const validQuotes = monthHighlights.filter((h) => h.quote.trim().length > 0);
  const featuredQuote = validQuotes.length
    ? validQuotes[quoteCursor.value % validQuotes.length]
    : null;

  return {
    booksCount: touchedBooks.length,
    finishedBooks,
    activeDays: activeDays.size,
    notesCount: monthHighlights.length,
    topBooks,
    featuredQuote,
    quotesCount: validQuotes.length,
  };
});

const cardStyle = computed(() => ({
  background: `linear-gradient(155deg, ${activeTheme.value.bg}, ${activeTheme.value.bgTo})`,
  color: activeTheme.value.ink,
  "--qc-ink": activeTheme.value.ink,
  "--qc-muted": activeTheme.value.muted,
  "--qc-accent": activeTheme.value.accent,
  "--qc-line": activeTheme.value.line,
}));

function stepMonth(delta: number) {
  const next = monthOffset.value + delta;
  if (next > 0 || next < -24) return;
  monthOffset.value = next;
  quoteCursor.value = 0;
}

function nextFeaturedQuote() {
  quoteCursor.value += 1;
}

function onArrowNav(e: KeyboardEvent) {
  if (e.isComposing) return;
  const target = e.target as HTMLElement | null;
  if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "s") {
    e.preventDefault();
    downloadPng();
    return;
  }
  if (mod && e.key.toLowerCase() === "c" && !window.getSelection()?.toString()) {
    e.preventDefault();
    void copyMonthlyMarkdown();
    return;
  }
  if (mod || e.altKey) return;
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepMonth(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    stepMonth(1);
  } else if (e.key >= "1" && e.key <= "5") {
    const idx = Number(e.key) - 1;
    if (CARD_THEMES[idx]) {
      e.preventDefault();
      themeId.value = CARD_THEMES[idx].id;
    }
  }
}

onMounted(() => window.addEventListener("keydown", onArrowNav));
onBeforeUnmount(() => window.removeEventListener("keydown", onArrowNav));

async function copyMonthlyMarkdown() {
  const s = summary.value;
  const lines = [
    `# ${t("cards.monthHeading", { y: targetYear.value, m: targetMonthNum.value })} — ${t("app.name")}`,
    "",
    `- ${t("cards.monthBooks")}: ${s.booksCount}`,
    `- ${t("cards.monthDays")}: ${s.activeDays}`,
    `- ${t("cards.monthNotes")}: ${s.notesCount}`,
  ];
  if (s.topBooks.length) {
    lines.push("", `## ${t("cards.monthTopBooks")}`);
    for (const b of s.topBooks) {
      lines.push(`- ${b.title} (${Math.round(b.percent * 100)}%)`);
    }
  }
  if (s.featuredQuote) {
    lines.push("", `> ${s.featuredQuote.quote}`, `> — *${s.featuredQuote.bookTitle}*`);
  }
  try {
    if (!(await copyText(lines.join("\n")))) { throw new Error("copy"); }
    toast.show(t("stats.reportCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

function downloadPng() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const th = activeTheme.value;
    const s = summary.value;

    const grad = ctx.createLinearGradient(0, 0, 760, 1350);
    grad.addColorStop(0, th.bg);
    grad.addColorStop(1, th.bgTo);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    ctx.strokeStyle = th.line;
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, 984, 1254);

    ctx.textAlign = "center";
    ctx.fillStyle = th.accent;
    ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText(t("cards.monthlyKicker"), 540, 210);

    ctx.fillStyle = th.ink;
    ctx.font = "700 62px Georgia, serif";
    ctx.fillText(t("cards.monthHeading", { y: targetYear.value, m: targetMonthNum.value }), 540, 296);

    const metrics = [
      { x: 244, val: String(s.booksCount), lbl: t("cards.monthBooks") },
      { x: 540, val: String(s.activeDays), lbl: t("cards.monthDays") },
      { x: 836, val: String(s.notesCount), lbl: t("cards.monthNotes") },
    ];
    for (const m of metrics) {
      ctx.fillStyle = th.ink;
      ctx.font = "700 54px Georgia, serif";
      ctx.fillText(m.val, m.x, 430);
      ctx.fillStyle = th.muted;
      ctx.font = "400 22px system-ui, sans-serif";
      ctx.fillText(m.lbl, m.x, 484);
    }

    ctx.strokeStyle = th.line;
    ctx.beginPath();
    ctx.moveTo(96, 560);
    ctx.lineTo(984, 560);
    ctx.stroke();

    ctx.fillStyle = th.muted;
    ctx.font = "600 21px system-ui, sans-serif";
    ctx.fillText(t("cards.monthTopBooks"), 540, 624);

    let y = 690;
    for (let i = 0; i < s.topBooks.length; i++) {
      const b = s.topBooks[i];
      ctx.textAlign = "left";
      ctx.fillStyle = th.accent;
      ctx.font = "600 22px monospace";
      ctx.fillText(String(i + 1).padStart(2, "0"), 110, y);
      ctx.fillStyle = th.ink;
      ctx.font = "500 30px Georgia, serif";
      ctx.fillText(b.title.slice(0, 26), 165, y);
      ctx.textAlign = "right";
      ctx.fillStyle = th.muted;
      ctx.font = "400 22px monospace";
      ctx.fillText(`${Math.round(b.percent * 100)}%`, 970, y);
      y += 62;
    }

    if (s.featuredQuote) {
      ctx.textAlign = "center";
      ctx.fillStyle = th.ink;
      ctx.font = "500 30px Georgia, serif";
      ctx.fillText(`“${s.featuredQuote.quote.slice(0, 36)}”`, 540, 1020);
      ctx.fillStyle = th.muted;
      ctx.font = "400 22px system-ui, sans-serif";
      ctx.fillText(`—— ${s.featuredQuote.bookTitle}`, 540, 1076);
    }

    ctx.textAlign = "center";
    ctx.fillStyle = th.muted;
    ctx.font = "400 20px system-ui, sans-serif";
    ctx.fillText(`${t("app.name")} · ${targetMonthKey.value}`, 540, 1244);

    const link = document.createElement("a");
    link.download = `hiread-month-${targetMonthKey.value}.png`;
    link.href = canvas.toDataURL("image/png");
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.show(t("cards.downloaded"));
  } catch {
    toast.show(t("cards.downloadFailed"));
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @click.self="emit('close')">
      <div
        ref="dialogRef"
        class="modal quote-card-modal monthly-card-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="t('cards.monthlyTitle')"
        @click.stop
      >
        <div class="qc-head">
          <div>
            <h2>{{ t("cards.monthlyTitle") }}</h2>
            <p class="qc-sub">{{ t("cards.monthlySub") }}</p>
          </div>
          <button type="button" class="tb-btn" :aria-label="t('common.close')" @click="emit('close')">
            <Icon name="x" :size="15" />
          </button>
        </div>

        <div class="mc-nav" role="group" :aria-label="t('cards.monthlyTitle')">
          <button
            type="button"
            class="tb-btn mc-prev-btn"
            :disabled="monthOffset <= -24"
            :aria-label="t('cards.prevMonth')"
            aria-keyshortcuts="ArrowLeft"
            @click="stepMonth(-1)"
          >
            <Icon name="chevron-right" :size="13" :style="{ transform: 'rotate(180deg)' }" />
          </button>
          <span class="mc-nav-label" aria-live="polite">
            {{ t("cards.monthHeading", { y: targetYear, m: targetMonthNum }) }}
          </span>
          <button
            type="button"
            class="tb-btn mc-next-btn"
            :disabled="monthOffset >= 0"
            :aria-label="t('cards.nextMonth')"
            aria-keyshortcuts="ArrowRight"
            @click="stepMonth(1)"
          >
            <Icon name="chevron-right" :size="13" />
          </button>
          <button
            v-if="monthOffset < 0"
            type="button"
            class="mc-reset-btn"
            @click="monthOffset = 0"
          >
            {{ t("cards.backToCurrent") }}
          </button>
        </div>

        <div class="qc-stage">
          <div class="qc-canvas-preview mc-preview" :data-card-theme="themeId" :style="cardStyle">
            <div class="qc-inner-frame">
              <div class="qc-card-top">
                <span>{{ t("cards.monthlyKicker") }}</span>
                <span>{{ targetMonthKey }}</span>
              </div>
              <div class="mc-title">
                {{ t("cards.monthHeading", { y: targetYear, m: targetMonthNum }) }}
              </div>
              <div class="mc-metrics">
                <div class="mc-metric">
                  <strong>{{ summary.booksCount }}</strong>
                  <span>{{ t("cards.monthBooks") }}</span>
                </div>
                <div class="mc-metric">
                  <strong>{{ summary.activeDays }}</strong>
                  <span>{{ t("cards.monthDays") }}</span>
                </div>
                <div class="mc-metric">
                  <strong>{{ summary.notesCount }}</strong>
                  <span>{{ t("cards.monthNotes") }}</span>
                </div>
              </div>
              <div class="mc-books">
                <div class="mc-section-lbl">{{ t("cards.monthTopBooks") }}</div>
                <div v-if="summary.topBooks.length" class="mc-book-list">
                  <div v-for="(b, idx) in summary.topBooks" :key="b.id" class="mc-book-row">
                    <span class="mc-book-rank">{{ String(idx + 1).padStart(2, "0") }}</span>
                    <span class="mc-book-name">{{ b.title }}</span>
                    <span class="mc-book-pct">{{ Math.round(b.percent * 100) }}%</span>
                  </div>
                </div>
                <div v-else class="mc-empty">{{ t("cards.monthNoBooks") }}</div>
              </div>
              <div v-if="summary.featuredQuote" class="mc-quote">
                <p>“{{ summary.featuredQuote.quote }}”</p>
                <div class="mc-quote-foot">
                  <span>—— {{ summary.featuredQuote.bookTitle }}</span>
                  <button
                    v-if="summary.quotesCount > 1"
                    type="button"
                    class="mc-quote-next"
                    @click="nextFeaturedQuote"
                  >
                    {{ t("cards.nextQuote") }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="qc-controls">
          <div class="qc-themes" role="group" :aria-label="t('cards.themeLabel')">
            <button
              v-for="th in CARD_THEMES"
              :key="th.id"
              type="button"
              class="qc-theme-btn"
              :class="{ on: themeId === th.id }"
              :aria-pressed="themeId === th.id"
              @click="themeId = th.id"
            >
              <span class="qc-theme-dot" :style="{ background: th.bg, borderColor: th.accent }" />
              <span>{{ t(th.labelKey) }}</span>
            </button>
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" class="s-btn" @click="copyMonthlyMarkdown">
            <Icon name="copy" :size="12" />
            {{ t("stats.copyReport") }}
          </button>
          <button type="button" class="s-btn primary" aria-keyshortcuts="Control+S Meta+S" @click="downloadPng">
            <Icon name="arrow-down" :size="12" />
            {{ t("cards.downloadPng") }}
          </button>
          <button type="button" class="s-btn" aria-keyshortcuts="Escape" @click="emit('close')">
            {{ t("common.close") }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
