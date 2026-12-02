<script setup lang="ts">
// App-level AI assistant: two modes the per-chapter summary drawer can't cover —
// Ask (RAG Q&A over the open book, or the whole library when none is open) and
// Chat (a plain assistant conversation, no book context). Both stream tokens
// over the same channel as the summary and render sanitized markdown. Mounted at
// the App level, so it works with no book open.
//
// Ask and Chat are multi-turn conversations sharing one useConversation factory:
// each question is a turn (question + streamed answer, plus retrieved sources for
// Ask), prior turns are threaded back as history so follow-ups keep context, and
// an in-flight answer can be stopped (cancelling the backend generation, not just
// the UI). They differ only in the streaming call — api.aiAsk vs api.aiChat.

import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import * as api from "../api";
import type { StreamHandle } from "../api";
import type { AiChatTurn, AiEvent, AiSource } from "../types";
import { useUi } from "../stores/ui";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import { reportError, toast } from "../stores/toasts";
import { renderMarkdown } from "../lib/markdown";
import Icon from "./Icon.vue";
import { copyText } from "../lib/clipboard";
import { downloadFile } from "../lib/download";

const props = defineProps<{
  initialMode?: "ask" | "chat";
  initialPrompt?: string;
  bookId?: number | null;
}>();
const emit = defineEmits<{
  (e: "close"): void;
  (e: "open-settings", section?: string): void;
}>();

const { t, tm, rt } = useI18n();
const ui = useUi();

const dialogRef = ref<HTMLDivElement | null>(null);
useFocusTrap(dialogRef);

const mode = ref<"ask" | "chat">(props.initialMode ?? "chat");

// noKey → link to settings; anything else → a plain retry.
type FailReason = "noKey" | "generic";

function reasonFromError(e: unknown): FailReason {
  const code = e && typeof e === "object" && "code" in e ? (e as { code?: string }).code : undefined;
  if (code === "noAiKey") return "noKey";
  return "generic";
}

// Parse an integer setting value, falling back to def and clamping to [lo, hi].
function clampInt(v: string | null, def: number, lo: number, hi: number): number {
  const n = v == null ? NaN : parseInt(v, 10);
  if (Number.isNaN(n)) return def;
  return Math.min(hi, Math.max(lo, n));
}

// ── Multi-turn conversation: Ask (RAG over the library) and Chat (plain) ──
interface ConvTurn {
  question: string;
  answer: string;
  html: string;
  sources: AiSource[];
  sourcesExpanded: boolean;
  busy: boolean;
  failed: boolean;
  reason: FailReason;
  cancelled: boolean;
}
// A generous RAG limit can return dozens of sources; show the first few as chips
// and fold the rest behind a "+N more" toggle. Read from ai_source_chip_cap
// (default 12); adjustable in the AI settings section.
const sourceChipCap = ref(12);
// How many recent completed exchanges to send back as context — enough for
// follow-ups, capped so a long conversation can't grow the input unbounded. Read
// from ai_history_turns (default 6); the backend re-clamps as a backstop.
const historyTurns = ref(6);

const question = ref("");

// Suggested prompts for the Ask empty state (an i18n array). Book-scoped when a
// book is open; library-wide otherwise. `rt` resolves each raw message so it
// works whether tm returns strings or compiled messages.
const scopeOverride = ref<"book" | "library">("book");
watch(
  () => props.bookId,
  (id) => {
    scopeOverride.value = id != null ? "book" : "library";
  },
);
const effectiveBookId = computed<number | null>(() =>
  props.bookId != null && scopeOverride.value === "book" ? props.bookId : null,
);
const askScoped = computed(() => effectiveBookId.value != null);
function toggleAskScope() {
  if (props.bookId == null) return;
  scopeOverride.value = scopeOverride.value === "book" ? "library" : "book";
}
const activePresets = computed<string[]>(() => {
  const key = mode.value === "chat"
    ? "ai.chatSuggestions"
    : askScoped.value
      ? "ai.askSuggestions"
      : "ai.askSuggestionsLibrary";
  const raw = tm(key) as unknown[];
  return Array.isArray(raw) ? raw.map((m) => rt(m as never)) : [];
});
const quickFollowUps = computed<string[]>(() => {
  const raw = tm("ai.quickFollowUps") as unknown[];
  return Array.isArray(raw) ? raw.map((m) => rt(m as never)) : [];
});
const quickTemplates = computed(() => [
  { label: t("ai.templateTakeaways"), prompt: t("ai.templateTakeawaysPrompt") },
  { label: t("ai.templateQuestions"), prompt: t("ai.templateQuestionsPrompt") },
  { label: t("ai.templateActionPlan"), prompt: t("ai.templateActionPlanPrompt") },
  { label: t("ai.templateConceptMap"), prompt: t("ai.templateConceptMapPrompt") },
  { label: t("ai.templateCritique"), prompt: t("ai.templateCritiquePrompt") },
]);

// One multi-turn conversation, parameterized by the streaming call. Ask and Chat
// each own an instance; the only difference is the call (Ask retrieves article
// context and emits sources, Chat is plain), so the turn model is shared.
type ConvCall = (question: string, history: AiChatTurn[], onToken: (e: AiEvent) => void) => StreamHandle;

function useConversation(call: ConvCall, onSettled?: () => void) {
  const turns = reactive<ConvTurn[]>([]);
  // The in-flight answer's handle, so Stop / close / reset cancel the backend
  // generation instead of leaving it running (and billing) in the dark.
  let handle: { cancel: () => void } | null = null;
  const busy = computed(() => turns.some((tn) => tn.busy));

  // The last historyTurns completed (non-failed, answered) exchanges, as
  // alternating user/assistant messages — the context a follow-up sees.
  function history(): AiChatTurn[] {
    const recent = turns.filter((tn) => !tn.failed && tn.answer).slice(-historyTurns.value);
    const h: AiChatTurn[] = [];
    for (const tn of recent) {
      h.push({ role: "user", content: tn.question });
      h.push({ role: "assistant", content: tn.answer });
    }
    return h;
  }

  function run(q: string) {
    const prior = history();
    const turn = reactive<ConvTurn>({
      question: q, answer: "", html: "", sources: [], sourcesExpanded: false,
      busy: true, failed: false, reason: "generic", cancelled: false,
    });
    turns.push(turn);
    scrollSoon();
    let sawError = false;
    const h = call(q, prior, (ev) => {
      if (ev.type === "delta") {
        turn.answer += ev.data;
        // Re-render only this turn's markdown per token (O(1) in conversation length).
        turn.html = renderMarkdown(turn.answer);
        scrollSoon();
      } else if (ev.type === "sources") {
        // Ask emits retrieved sources; Chat never does (turn.sources stays empty).
        try {
          turn.sources = JSON.parse(ev.data) as AiSource[];
        } catch {
          /* malformed sources payload — just show the answer without citations */
        }
      } else if (ev.type === "error") {
        sawError = true;
        turn.reason = "generic";
        turn.failed = true;
      }
    });
    handle = h;
    h.then(() => {
      // A resolved-but-empty stream (no tokens, no error, not stopped) → retryable failure.
      if (!turn.answer && !sawError && !turn.cancelled) {
        turn.reason = "generic";
        turn.failed = true;
      }
    })
      .catch((e) => {
        // A user-initiated Stop rejects the promise too; that isn't an error.
        if (sawError || turn.cancelled) return;
        turn.reason = reasonFromError(e);
        turn.failed = true;
        if (turn.reason === "generic") reportError(e);
      })
      .finally(() => {
        turn.busy = false;
        if (handle === h) handle = null;
        onSettled?.();
      });
  }

  function stop() {
    const tn = turns.find((x) => x.busy);
    if (tn) tn.cancelled = true;
    handle?.cancel();
  }
  function retry(turn: ConvTurn) {
    if (busy.value) return;
    const i = turns.indexOf(turn);
    if (i >= 0) turns.splice(i, 1);
    run(turn.question);
  }
  function cancel() {
    handle?.cancel();
    handle = null;
  }
  function reset() {
    cancel();
    turns.splice(0, turns.length);
    onSettled?.();
  }
  return { turns, busy, run, stop, retry, cancel, reset };
}

// ── persistence: the panel is v-if-mounted, so closing it used to lose the
// whole conversation. Only settled, non-failed turns are stored, under a
// versioned key so the shape can change without crashing on old data. ──
const CONV_KEY = "hiread.ai.conversations.v1";
const CONV_MAX_TURNS = 60;
const CONV_MAX_BYTES = 1_000_000;

interface StoredTurn {
  q: string;
  a: string;
  s: AiSource[];
}

function readStored(mode: "chat" | "ask"): StoredTurn[] {
  try {
    const raw = localStorage.getItem(CONV_KEY);
    if (!raw) return [];
    const list = (JSON.parse(raw) as Record<string, unknown>)?.[mode];
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (x): x is StoredTurn =>
          !!x &&
          typeof x === "object" &&
          typeof (x as StoredTurn).q === "string" &&
          typeof (x as StoredTurn).a === "string",
      )
      .slice(-CONV_MAX_TURNS);
  } catch {
    return [];
  }
}

function serializeTurns(turns: ConvTurn[]): StoredTurn[] {
  return turns
    .filter((t) => !t.failed && !t.busy && t.answer.trim().length > 0)
    .slice(-CONV_MAX_TURNS)
    .map((t) => ({ q: t.question, a: t.answer, s: t.sources }));
}

function persist() {
  try {
    const json = JSON.stringify({ chat: serializeTurns(chat.turns), ask: serializeTurns(ask.turns) });
    if (json.length > CONV_MAX_BYTES) return; // too large to be worth keeping
    localStorage.setItem(CONV_KEY, json);
  } catch {
    /* storage full or unavailable — the in-memory conversation still works */
  }
}

function hydrate(target: { turns: ConvTurn[] }, stored: StoredTurn[]) {
  for (const st of stored) {
    target.turns.push({
      question: st.q,
      answer: st.a,
      html: renderMarkdown(st.a),
      sources: Array.isArray(st.s) ? st.s : [],
      sourcesExpanded: false,
      busy: false,
      failed: false,
      reason: "generic",
      cancelled: false,
    });
  }
}

const ask = useConversation((q, history, onToken) => api.aiAsk(q, effectiveBookId.value, history, onToken), persist);
const chat = useConversation(api.aiChat, persist);
function activeConv() {
  return mode.value === "chat" ? chat : ask;
}
// Template-facing views of the active conversation (unwrapped to a plain array /
// boolean so the template doesn't see nested refs).
const activeTurns = computed(() => activeConv().turns);
const activeBusy = computed(() => activeConv().busy.value);

function submitCurrent() {
  const c = activeConv();
  const q = question.value.trim();
  if (!q || c.busy.value) return;
  question.value = "";
  resetTextareaHeight();
  c.run(q);
}
function stopCurrent() {
  activeConv().stop();
}
function retryTurn(turn: ConvTurn) {
  activeConv().retry(turn);
}
function askPreset(q: string) {
  const c = activeConv();
  if (c.busy.value) return;
  c.run(q);
}

function conversationMarkdown(): string {
  return activeTurns.value
    .filter((tn) => tn.answer.trim())
    .map((tn) => {
      const srcBlock = tn.sources.length
        ? `\n\n> ${t("ai.sources")}: ${tn.sources.map((s) => `${s.bookTitle} (${s.chapterTitle})`).join(" · ")}`
        : "";
      return `### ${tn.question}\n\n${tn.answer.trim()}${srcBlock}`;
    })
    .join("\n\n---\n\n");
}

async function copyConversation() {
  const md = conversationMarkdown();
  if (!md) return;
  try {
    if (!(await copyText(md))) { throw new Error("copy"); }
    toast.show(t("ai.conversationCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

// Export the conversation as a Markdown file — the panel has no other way to
// take a conversation out of the app.
function exportConversation() {
  const md = conversationMarkdown();
  if (!md) return;
  const stamp = new Date().toISOString().slice(0, 10);
  downloadFile(md, `hiread-ai-${mode.value}-${stamp}.md`, "text/markdown");
}

function newConversation() {
  activeConv().reset();
  question.value = "";
  resetTextareaHeight();
  nextTick(() => textareaRef.value?.focus());
}

const copiedTurnIdx = ref<number | null>(null);
let copiedTurnTimer: number | undefined;
onUnmounted(() => clearTimeout(copiedTurnTimer));

function copyTurn(turn: ConvTurn, idx: number) {
  if (!turn.answer) return;
  copyText(turn.answer).then((ok) => { if (!ok) throw new Error("copy"); }).then(
    () => {
      copiedTurnIdx.value = idx;
      toast.show(t("ai.answerCopied"));
      clearTimeout(copiedTurnTimer);
      copiedTurnTimer = window.setTimeout(() => {
        copiedTurnIdx.value = null;
      }, 1600);
    },
    () => {},
  );
}

function openSource(src: AiSource) {
  ui.openBookAt(src.bookId, src.chapterIndex);
  emit("close");
}

// ── autoscroll: follow the stream only while the user is at the bottom, so
// scrolling up to re-read isn't yanked back down by incoming tokens. ──
const scrollRef = ref<HTMLElement | null>(null);
let stick = true;
function onScroll() {
  const el = scrollRef.value;
  if (el) stick = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
}
function scrollSoon() {
  if (!stick) return;
  nextTick(() => {
    const el = scrollRef.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

// ── textarea auto-grow (up to a cap, then it scrolls) ──
const textareaRef = ref<HTMLTextAreaElement | null>(null);
const TEXTAREA_MAX = 132;
function autoGrow() {
  const el = textareaRef.value;
  if (!el) return;
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, TEXTAREA_MAX) + "px";
}
function resetTextareaHeight() {
  const el = textareaRef.value;
  if (el) el.style.height = "auto";
}

// Enter sends; Shift+Enter inserts a newline. isComposing guards IME input (a
// Chinese/Japanese candidate is confirmed with Enter — that must not send).
function onKeydown(e: KeyboardEvent) {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submitCurrent();
  }
}

function openSettings() {
  emit("open-settings", "ai");
}

const MODES = ["chat", "ask"] as const;
function onModeKey(e: KeyboardEvent) {
  const i = MODES.indexOf(mode.value);
  if (i < 0) return;
  let next: (typeof MODES)[number] | undefined;
  if (e.key === "ArrowRight" || e.key === "ArrowDown") {
    next = MODES[(i + 1) % MODES.length];
  } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
    next = MODES[(i - 1 + MODES.length) % MODES.length];
  } else if (e.key === "Home") {
    next = MODES[0];
  } else if (e.key === "End") {
    next = MODES[MODES.length - 1];
  }
  if (!next) return;
  e.preventDefault();
  mode.value = next;
  nextTick(() =>
    dialogRef.value?.querySelector<HTMLElement>(".ai-asst-tab.active")?.focus(),
  );
}

// Auto-focus the composer when switching between Chat and Ask tabs.
watch(mode, () => {
  nextTick(() => textareaRef.value?.focus());
});

// Escape closes from anywhere inside (capture so it beats the global map).
useEscapeKey(() => emit("close"));

onMounted(() => {
  hydrate(chat, readStored("chat"));
  hydrate(ask, readStored("ask"));
  // Load the runtime-tunable knobs the AI settings section writes. The backend
  // reads its own copy per request; these drive the matching UI behaviour
  // (chip cap, history depth).
  Promise.all([api.getSetting("ai_source_chip_cap"), api.getSetting("ai_history_turns")])
    .then(([chip, hist]) => {
      sourceChipCap.value = clampInt(chip, 12, 1, 100);
      historyTurns.value = clampInt(hist, 6, 0, 50);
    })
    .catch(() => {});
  if (props.initialPrompt?.trim()) {
    activeConv().run(props.initialPrompt.trim());
  }
});
onUnmounted(() => {
  // Closing the panel mid-stream must stop the backend generation, not leave it
  // running (and billing) to completion in the background — for both modes.
  ask.cancel();
  chat.cancel();
  persist();
});
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop" @click="emit('close')">
      <div
        class="modal modal-ai"
        ref="dialogRef"
        role="dialog"
        aria-modal="true"
        :aria-label="t('ai.title')"
        @click.stop
      >
        <div class="ai-asst-head">
          <span class="accent-ico"><Icon name="sparkle-fill" :size="16" /></span>
          <div class="ai-asst-tabs" role="tablist" :aria-label="t('ai.title')" @keydown="onModeKey">
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'chat'"
              :tabindex="mode === 'chat' ? 0 : -1"
              :class="['ai-asst-tab', { active: mode === 'chat' }]"
              @click="mode = 'chat'"
            >
              <Icon name="sparkle" :size="13" /> {{ t("ai.chat") }}
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'ask'"
              :tabindex="mode === 'ask' ? 0 : -1"
              :class="['ai-asst-tab', { active: mode === 'ask' }]"
              @click="mode = 'ask'"
            >
              <Icon name="search" :size="13" /> {{ t("ai.ask") }}
            </button>
          </div>
          <button
            v-if="mode === 'ask' && props.bookId != null"
            type="button"
            class="ai-asst-scope ai-asst-scope-btn"
            :data-scope="askScoped ? 'book' : 'library'"
            :title="t('ai.toggleScopeHint')"
            @click="toggleAskScope"
          >
            {{ t(askScoped ? 'ai.scopeBook' : 'ai.scopeLibrary') }}
          </button>
          <span
            v-else
            class="ai-asst-scope"
            :data-scope="mode === 'chat' ? 'general' : (askScoped ? 'book' : 'library')"
          >
            {{ mode === 'chat' ? t('ai.scopeGeneral') : t(askScoped ? 'ai.scopeBook' : 'ai.scopeLibrary') }}
          </span>
          <div class="ai-asst-head-actions">
            <button
              v-if="(mode === 'ask' || mode === 'chat') && activeTurns.some((tn) => tn.answer.trim())"
              type="button"
              class="tb-btn"
              @click="exportConversation"
              :title="t('ai.exportConversation')"
              :aria-label="t('ai.exportConversation')"
            >
              <Icon name="share" :size="14" />
            </button>
            <button
              v-if="(mode === 'ask' || mode === 'chat') && activeTurns.some((tn) => tn.answer.trim())"
              type="button"
              class="tb-btn"
              @click="copyConversation"
              :title="t('ai.copyConversation')"
              :aria-label="t('ai.copyConversation')"
            >
              <Icon name="copy" :size="14" />
            </button>
            <button
              v-if="(mode === 'ask' || mode === 'chat') && activeTurns.length"
              type="button"
              class="tb-btn"
              @click="newConversation"
              :title="t('ai.newChat')"
              :aria-label="t('ai.newChat')"
            >
              <Icon name="plus" :size="15" />
            </button>
            <button
              type="button"
              class="tb-btn"
              @click="emit('close')"
              :title="t('common.close')"
              :aria-label="t('common.close')"
            >
              <Icon name="x" :size="15" />
            </button>
          </div>
        </div>

        <!-- Ask (RAG over the book) & Chat (plain) share the conversation UI -->
        <div class="ai-asst-body">
          <div class="ai-asst-scroll" ref="scrollRef" @scroll="onScroll">
            <div v-if="activeTurns.length === 0" class="ai-asst-empty">
              <div class="glyph"><Icon :name="mode === 'ask' ? 'search' : 'sparkle'" :size="20" /></div>
              <p>{{ mode === 'ask' ? t(askScoped ? "ai.askEmpty" : "ai.askEmptyLibrary") : t("ai.chatEmpty") }}</p>
              <div v-if="activePresets.length" class="ai-asst-presets">
                <button
                  v-for="(p, i) in activePresets"
                  :key="i"
                  type="button"
                  class="ai-asst-preset"
                  @click="askPreset(p)"
                >
                  <span class="ai-asst-preset-num">{{ String(i + 1).padStart(2, "0") }}</span>
                  <span class="ai-asst-preset-text">{{ p }}</span>
                  <Icon name="chevron-right" :size="12" class="ai-asst-preset-arrow" />
                </button>
              </div>
            </div>
            <div v-for="(turn, i) in activeTurns" :key="i" class="ai-asst-turn">
              <div class="ai-turn-q">
                <div class="ai-asst-q">{{ turn.question }}</div>
              </div>
              <div class="ai-turn-a">
                <span class="ai-avatar" aria-hidden="true"><Icon name="sparkle-fill" :size="13" /></span>
                <div class="ai-turn-a-body">
              <div v-if="turn.busy && !turn.answer" class="ai-loading">
                <span class="ai-dot" /><span class="ai-dot" /><span class="ai-dot" />
                <span :style="{ marginLeft: '4px' }">{{ t("ai.thinking") }}</span>
              </div>
              <div v-else-if="turn.failed" class="ai-error">
                <Icon name="alert" :size="18" />
                <span v-if="turn.reason === 'noKey'">{{ t("error.noAiKey") }}</span>
                <span v-else>{{ t("ai.askError") }}</span>
                <button v-if="turn.reason === 'noKey'" type="button" class="empty-retry" @click="openSettings">
                  <Icon name="settings" :size="12" /> {{ t("reader.aiOpenSettings") }}
                </button>
                <button v-else type="button" class="empty-retry" @click="retryTurn(turn)">
                  <Icon name="refresh" :size="12" /> {{ t("common.retry") }}
                </button>
              </div>
              <template v-else>
                <div class="ai-prose" v-html="turn.html" />
                <div v-if="turn.busy" class="ai-generating">
                  <span class="ai-dot" /> {{ t("reader.aiGenerating") }}
                </div>
                <template v-else>
                  <div v-if="turn.sources.length" class="ai-asst-sources">
                    <span class="ai-asst-sources-label">{{ t("ai.sources") }}</span>
                    <button
                      v-for="src in (turn.sourcesExpanded ? turn.sources : turn.sources.slice(0, sourceChipCap))"
                      :key="`${src.bookId}:${src.chapterIndex}`"
                      type="button"
                      class="ai-asst-source"
                      :title="`${src.bookTitle} — ${src.chapterTitle}`"
                      @click="openSource(src)"
                    >
                      <span class="ai-asst-source-title">{{ src.bookTitle }}</span>
                      <span class="ai-asst-source-feed">{{ src.chapterTitle }}</span>
                    </button>
                    <button
                      v-if="turn.sources.length > sourceChipCap"
                      type="button"
                      class="ai-asst-source ai-asst-source-more"
                      @click="turn.sourcesExpanded = !turn.sourcesExpanded"
                    >
                      {{ turn.sourcesExpanded ? t("ai.sourcesLess") : t("ai.sourcesMore", { count: turn.sources.length - sourceChipCap }) }}
                    </button>
                  </div>
                  <div class="ai-asst-turn-actions">
                    <button
                      type="button"
                      class="s-btn ai-copy-btn"
                      :class="{ copied: copiedTurnIdx === i }"
                      @click="copyTurn(turn, i)"
                    >
                      <Icon :name="copiedTurnIdx === i ? 'check' : 'copy'" :size="12" />
                      {{ copiedTurnIdx === i ? t("ai.answerCopied") : t("ai.copyAnswer") }}
                    </button>
                    <button
                      v-if="i === activeTurns.length - 1 && !activeBusy"
                      type="button"
                      class="s-btn ai-regen-btn"
                      @click="retryTurn(turn)"
                      :title="t('ai.regenerate')"
                    >
                      <Icon name="refresh" :size="12" />
                      {{ t("ai.regenerate") }}
                    </button>
                    <span v-if="turn.answer.trim()" class="ai-turn-chars">
                      {{ t("reader.chapterChars", { n: turn.answer.replace(/\s+/g, '').length }) }}
                    </span>
                  </div>
                  <div
                    v-if="i === activeTurns.length - 1 && !activeBusy && quickFollowUps.length"
                    class="ai-asst-followups"
                  >
                    <button
                      v-for="(fu, fi) in quickFollowUps"
                      :key="fi"
                      type="button"
                      class="ai-followup-chip"
                      @click="askPreset(fu)"
                    >
                      {{ fu }}
                    </button>
                  </div>
                </template>
              </template>
                </div>
              </div>
            </div>
          </div>
          <div v-if="!activeBusy && mode === 'ask'" class="ai-asst-templates">
            <button
              v-for="(tpl, ti) in quickTemplates"
              :key="ti"
              type="button"
              class="ai-template-pill"
              @click="askPreset(tpl.prompt)"
            >
              <Icon name="sparkle" :size="10" />
              {{ tpl.label }}
            </button>
          </div>
          <form class="ai-asst-input" @submit.prevent="submitCurrent">
            <textarea
              ref="textareaRef"
              v-model="question"
              autofocus
              rows="1"
              :placeholder="
                mode === 'chat'
                  ? activeTurns.length
                    ? t('ai.chatFollowUp')
                    : t('ai.chatPlaceholder')
                  : activeTurns.length
                    ? t('ai.askFollowUp')
                    : t(askScoped ? 'ai.askPlaceholder' : 'ai.askPlaceholderLibrary')
              "
              :aria-label="mode === 'chat' ? t('ai.chat') : t('ai.ask')"
              @keydown="onKeydown"
              @input="autoGrow"
            />
            <button
              v-if="activeBusy"
              type="button"
              class="s-btn ai-asst-send ai-asst-stop"
              @click="stopCurrent"
              :aria-label="t('ai.stop')"
              :title="t('ai.stop')"
            >
              <Icon name="x" :size="14" />
            </button>
            <button
              v-else
              type="submit"
              class="s-btn primary ai-asst-send"
              :disabled="!question.trim()"
              :aria-label="t('ai.send')"
              :title="t('ai.send')"
            >
              <Icon name="send" :size="14" />
            </button>
          </form>
          <p class="ai-asst-foot">{{ mode === "chat" ? t("ai.chatHint") : t(askScoped ? "ai.askHint" : "ai.askHintLibrary") }}</p>
        </div>

      </div>
    </div>
  </Teleport>
</template>
