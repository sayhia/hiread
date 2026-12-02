<script setup lang="ts">
// Literary Quote Card Studio (inspired by Shiguang Reader):
// previews any highlight in 5 curated paper/ink palettes, 3 aspect ratios
// (3:4 Portrait / 1:1 Square / 4:3 Wide), and Center / Editorial Left alignment,
// exporting a high-resolution PNG or formatted Markdown quote.

import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import { copyText } from "../lib/clipboard";
import { toast } from "../stores/toasts";
import Icon from "./Icon.vue";

export interface QuoteCardTheme {
  id: "paper" | "ink" | "celadon" | "sunset" | "forest";
  labelKey: string;
  bg: string;
  bgTo: string;
  ink: string;
  muted: string;
  accent: string;
  line: string;
}

const CARD_THEMES: QuoteCardTheme[] = [
  { id: "paper", labelKey: "cards.themePaper", bg: "#f5eddd", bgTo: "#ecdfc7", ink: "#332b20", muted: "#8a7860", accent: "#a4743f", line: "rgba(94,73,48,0.22)" },
  { id: "ink", labelKey: "cards.themeInk", bg: "#181c1f", bgTo: "#22282c", ink: "#eae3d5", muted: "#96958b", accent: "#c8a46c", line: "rgba(206,198,181,0.2)" },
  { id: "celadon", labelKey: "cards.themeCeladon", bg: "#e9f0e8", bgTo: "#dde8dc", ink: "#2b3a30", muted: "#6e8074", accent: "#5f7d5f", line: "rgba(55,78,58,0.2)" },
  { id: "sunset", labelKey: "cards.themeSunset", bg: "#fbf3ea", bgTo: "#f5decc", ink: "#452b1a", muted: "#8f684c", accent: "#c96a3b", line: "rgba(120,62,25,0.22)" },
  { id: "forest", labelKey: "cards.themeForest", bg: "#142019", bgTo: "#1e3025", ink: "#d2e5d7", muted: "#7e9c88", accent: "#62ab7e", line: "rgba(195,214,204,0.2)" },
];

type CardRatioId = "portrait" | "square" | "wide";
const CARD_RATIOS: { id: CardRatioId; labelKey: string; width: number; height: number }[] = [
  { id: "portrait", labelKey: "cards.ratioPortrait", width: 1080, height: 1350 },
  { id: "square", labelKey: "cards.ratioSquare", width: 1080, height: 1080 },
  { id: "wide", labelKey: "cards.ratioWide", width: 1200, height: 900 },
];

const props = defineProps<{
  quote: string;
  note?: string;
  bookTitle: string;
  chapterTitle?: string;
}>();

const emit = defineEmits<{ (e: "close"): void }>();

const { t } = useI18n();
const dialogRef = ref<HTMLDivElement>();
useFocusTrap(dialogRef);
useEscapeKey(() => emit("close"));

const themeId = ref<QuoteCardTheme["id"]>("paper");
const ratioId = ref<CardRatioId>("portrait");
const alignMode = ref<"center" | "left">("center");
const includeNote = ref(Boolean(props.note?.trim()));

const activeTheme = computed(
  () => CARD_THEMES.find((x) => x.id === themeId.value) ?? CARD_THEMES[0],
);
const activeRatio = computed(
  () => CARD_RATIOS.find((x) => x.id === ratioId.value) ?? CARD_RATIOS[0],
);

const todayLabel = new Date().toISOString().slice(0, 10);

const cardStyle = computed(() => ({
  background: `linear-gradient(155deg, ${activeTheme.value.bg}, ${activeTheme.value.bgTo})`,
  color: activeTheme.value.ink,
  "--qc-ink": activeTheme.value.ink,
  "--qc-muted": activeTheme.value.muted,
  "--qc-accent": activeTheme.value.accent,
  "--qc-line": activeTheme.value.line,
}));

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const ch of Array.from(para)) {
      if (line && ctx.measureText(line + ch).width > maxWidth) {
        out.push(line);
        line = ch;
      } else {
        line += ch;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function downloadPng() {
  try {
    const { width: W, height: H } = activeRatio.value;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const th = activeTheme.value;
    const isLeft = alignMode.value === "left";
    const textX = isLeft ? 104 : W / 2;
    const maxTextW = W - 208;

    const grad = ctx.createLinearGradient(0, 0, W * 0.72, H);
    grad.addColorStop(0, th.bg);
    grad.addColorStop(1, th.bgTo);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = th.line;
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, W - 96, H - 96);

    ctx.fillStyle = th.muted;
    ctx.font = "500 22px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(t("app.name"), 96, 118);
    ctx.textAlign = "right";
    ctx.fillText(todayLabel, W - 96, 118);

    ctx.strokeStyle = th.line;
    ctx.beginPath();
    ctx.moveTo(96, 162);
    ctx.lineTo(W - 96, 162);
    ctx.stroke();

    ctx.textAlign = isLeft ? "left" : "center";
    ctx.fillStyle = th.accent;
    ctx.font = "600 84px Georgia, serif";
    const quoteTop = H <= 900 ? 250 : 290;
    ctx.fillText("“", textX, quoteTop);

    ctx.fillStyle = th.ink;
    ctx.font = "500 38px Georgia, serif";
    const maxLines = H <= 900 ? 6 : H <= 1080 ? 8 : 10;
    const lines = wrapLines(ctx, props.quote.trim(), maxTextW).slice(0, maxLines);
    let y = quoteTop + 74;
    for (const ln of lines) {
      ctx.fillText(ln, textX, y);
      y += 62;
    }

    if (includeNote.value && props.note?.trim()) {
      y += 22;
      ctx.strokeStyle = th.accent;
      ctx.beginPath();
      if (isLeft) {
        ctx.moveTo(textX, y - 14);
        ctx.lineTo(textX + 56, y - 14);
      } else {
        ctx.moveTo(W / 2 - 30, y - 14);
        ctx.lineTo(W / 2 + 30, y - 14);
      }
      ctx.stroke();
      ctx.fillStyle = th.muted;
      ctx.font = "400 25px system-ui, -apple-system, sans-serif";
      for (const nl of wrapLines(ctx, props.note.trim(), maxTextW - 40).slice(0, 2)) {
        ctx.fillText(nl, textX, y + 22);
        y += 40;
      }
    }

    const footLineY = H - 200;
    ctx.strokeStyle = th.line;
    ctx.beginPath();
    ctx.moveTo(96, footLineY);
    ctx.lineTo(W - 96, footLineY);
    ctx.stroke();

    ctx.textAlign = isLeft ? "left" : "center";
    ctx.fillStyle = th.ink;
    ctx.font = "600 28px Georgia, serif";
    ctx.fillText(props.bookTitle.slice(0, 42), textX, footLineY + 64);
    if (props.chapterTitle) {
      ctx.fillStyle = th.muted;
      ctx.font = "400 20px system-ui, -apple-system, sans-serif";
      ctx.fillText(props.chapterTitle.slice(0, 52), textX, footLineY + 106);
    }

    const link = document.createElement("a");
    link.download = `hiread-quote-${ratioId.value}-${todayLabel}.png`;
    link.href = canvas.toDataURL("image/png");
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.show(t("cards.downloaded"));
  } catch {
    toast.show(t("cards.downloadFailed"));
  }
}

async function copyMarkdown() {
  const notePart = includeNote.value && props.note?.trim() ? `\n\n${props.note.trim()}` : "";
  const source = props.chapterTitle ? `${props.bookTitle} · ${props.chapterTitle}` : props.bookTitle;
  const md = `> ${props.quote.trim().replace(/\n/g, "\n> ")}${notePart}\n\n— *${source}*`;
  if (await copyText(md)) {
    toast.show(t("highlights.quoteCopied"));
  } else {
    toast.error(t("common.copyFailed"));
  }
}

function onCardKeydown(e: KeyboardEvent) {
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
    void copyMarkdown();
    return;
  }
  if (!mod && !e.altKey && e.key >= "1" && e.key <= "5") {
    const idx = Number(e.key) - 1;
    if (CARD_THEMES[idx]) {
      e.preventDefault();
      themeId.value = CARD_THEMES[idx].id;
    }
  }
}

onMounted(() => window.addEventListener("keydown", onCardKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onCardKeydown));
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @click.self="emit('close')">
      <div
        ref="dialogRef"
        class="modal quote-card-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="t('cards.quoteTitle')"
        @click.stop
      >
        <div class="qc-head">
          <div>
            <h2>{{ t("cards.quoteTitle") }}</h2>
            <p class="qc-sub">{{ bookTitle }}{{ chapterTitle ? ` · ${chapterTitle}` : "" }}</p>
          </div>
          <button type="button" class="tb-btn" :aria-label="t('common.close')" @click="emit('close')">
            <Icon name="x" :size="15" />
          </button>
        </div>

        <div class="qc-stage">
          <div
            class="qc-canvas-preview"
            :data-card-theme="themeId"
            :data-card-ratio="ratioId"
            :data-card-align="alignMode"
            :style="cardStyle"
          >
            <div class="qc-inner-frame">
              <div class="qc-card-top">
                <span>{{ t("app.name") }}</span>
                <span>{{ todayLabel }}</span>
              </div>
              <div class="qc-card-body">
                <span class="qc-quote-mark" aria-hidden="true">“</span>
                <p class="qc-quote-text">{{ quote }}</p>
                <div v-if="includeNote && note?.trim()" class="qc-quote-note">
                  <span class="qc-divider" aria-hidden="true" />
                  <p>{{ note }}</p>
                </div>
              </div>
              <div class="qc-card-foot">
                <div class="qc-book-title">{{ bookTitle }}</div>
                <div v-if="chapterTitle" class="qc-book-chapter">{{ chapterTitle }}</div>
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

        <div class="qc-layout-controls">
          <div class="qc-ratio-group" role="group" :aria-label="t('cards.ratioLabel')">
            <button
              v-for="r in CARD_RATIOS"
              :key="r.id"
              type="button"
              class="qc-pill-btn qc-ratio-btn"
              :class="{ on: ratioId === r.id }"
              :aria-pressed="ratioId === r.id"
              @click="ratioId = r.id"
            >
              {{ t(r.labelKey) }}
            </button>
          </div>
          <div class="qc-align-group" role="group" :aria-label="t('cards.alignLabel')">
            <button
              type="button"
              class="qc-pill-btn qc-align-btn"
              :class="{ on: alignMode === 'center' }"
              :aria-pressed="alignMode === 'center'"
              @click="alignMode = 'center'"
            >
              {{ t("cards.alignCenter") }}
            </button>
            <button
              type="button"
              class="qc-pill-btn qc-align-btn"
              :class="{ on: alignMode === 'left' }"
              :aria-pressed="alignMode === 'left'"
              @click="alignMode = 'left'"
            >
              {{ t("cards.alignLeft") }}
            </button>
          </div>
          <label v-if="note?.trim()" class="qc-note-toggle">
            <input v-model="includeNote" type="checkbox" :aria-label="t('cards.includeNote')" />
            <span>{{ t("cards.includeNote") }}</span>
          </label>
        </div>

        <div class="modal-actions">
          <button type="button" class="s-btn" @click="copyMarkdown">
            <Icon name="copy" :size="12" />
            {{ t("highlights.copySelected") }}
          </button>
          <button type="button" class="s-btn primary quote-card-download" @click="downloadPng">
            <Icon name="arrow-down" :size="12" />
            {{ t("cards.downloadPng") }}
          </button>
          <button type="button" class="s-btn" @click="emit('close')">
            {{ t("common.close") }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
