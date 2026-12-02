<script setup lang="ts">
// The tabbed preferences dialog (Vue 3 + vue-query + Wails).
//
//   • Props/callbacks → emits: `onClose` becomes `close`;
//     `onToast` is dropped — sections raise toasts through the global store.
//   • The shared row controls (Row / Toggle / Select / Segmented / Slider /
//     SettingFlag) and each section live in ./settings/ as small SFCs, since
//     cloneElement-style aria-label injection has no Vue equivalent and the
//     file is large. A single SFC was an option; this keeps each piece readable.
//   • The app version is read best-effort from a backend setting, "Launch at
//     login" is a persisted flag, and the About update check reports up-to-date.

import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import { modCombo } from "../lib/platform";
import { safeGet, safeSet } from "../lib/storage";
import Icon, { type IconName } from "./Icon.vue";
import { useAppVersion } from "./settings/useAppVersion";
import GeneralSection from "./settings/GeneralSection.vue";
import AppearanceSection from "./settings/AppearanceSection.vue";
import ReadingSection from "./settings/ReadingSection.vue";
import ShortcutsSection from "./settings/ShortcutsSection.vue";
import AiSection from "./settings/AiSection.vue";
import AdvancedSection from "./settings/AdvancedSection.vue";
import AboutSection from "./settings/AboutSection.vue";

const props = defineProps<{
  initialSection?: string;
}>();

const emit = defineEmits<{
  (e: "close"): void;
}>();

const { t } = useI18n();

// `labelKey` holds an i18n key — resolved with t() at render time.
// Per-section icon-tile colours — a cohesive cool range (blue / cyan / teal /
// violet / slate), no warm hues, so the settings nav matches hiread's identity.
const SECTIONS: { id: string; labelKey: string; icon: IconName; color: string }[] = [
  { id: "general", labelKey: "settings.nav.general", icon: "settings", color: "#64748B" },
  { id: "appearance", labelKey: "settings.nav.appearance", icon: "globe", color: "#3D7DFF" },
  { id: "reading", labelKey: "settings.nav.reading", icon: "eye", color: "#0E9FB5" },
  { id: "shortcuts", labelKey: "settings.nav.shortcuts", icon: "command", color: "#5B6CD6" },
  { id: "ai", labelKey: "settings.nav.ai", icon: "sparkle-fill", color: "#7C5CFF" },
  { id: "advanced", labelKey: "settings.nav.advanced", icon: "sort", color: "#566273" },
  { id: "about", labelKey: "settings.nav.about", icon: "sparkle", color: "#1E54CC" },
];

const SECTION_IDS = SECTIONS.map((s) => s.id);
function loadSection(): string {
  if (props.initialSection && SECTION_IDS.includes(props.initialSection)) {
    return props.initialSection;
  }
  const raw = safeGet("settings.section");
  if (raw && SECTION_IDS.includes(raw)) return raw;
  return "general";
}
const section = ref(loadSection());
watch(section, (id) => safeSet("settings.section", id));
const windowRef = ref<HTMLDivElement | null>(null);
const version = useAppVersion();
useFocusTrap(windowRef, true, { autoFocus: false });

const cur = computed(() => SECTIONS.find((s) => s.id === section.value)!);
const curIndex = computed(() => String(SECTION_IDS.indexOf(section.value) + 1).padStart(2, "0"));

const subs = computed<Record<string, string>>(() => ({
  general: t("settings.sub.general"),
  appearance: t("settings.sub.appearance"),
  reading: t("settings.sub.reading"),
  shortcuts: t("settings.sub.shortcuts"),
  ai: t("settings.sub.ai"),
  advanced: t("settings.sub.advanced"),
  about: t("settings.sub.about"),
}));

const navQuery = ref("");
const visibleSections = computed(() => {
  const q = navQuery.value.trim().toLowerCase();
  if (!q) return SECTIONS;
  return SECTIONS.filter(
    (s) =>
      t(s.labelKey).toLowerCase().includes(q) ||
      (subs.value[s.id] ?? "").toLowerCase().includes(q) ||
      s.id.includes(q),
  );
});
watch(visibleSections, (list) => {
  if (list.length > 0 && !list.some((s) => s.id === section.value)) {
    section.value = list[0].id;
  }
});

// Escape closes the dialog regardless of which control holds focus. Captured so
// it pre-empts background handlers (App.vue's global key map skips Settings).
// A nested prompt / confirm owns Escape first.
useEscapeKey(
  () => emit("close"),
  () => !document.querySelector(".prompt-dialog, [role='alertdialog']"),
);
onMounted(() => {
  void nextTick(() => {
    windowRef.value?.querySelector<HTMLElement>(".settings-nav-item.active")?.focus();
  });
});

function onWindowKey(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
    return;
  }
  const n = Number(e.key);
  if (Number.isInteger(n) && n >= 1 && n <= SECTION_IDS.length) {
    e.preventDefault();
    section.value = SECTION_IDS[n - 1];
  }
}

function onNavKey(e: KeyboardEvent) {
  const i = SECTION_IDS.indexOf(section.value);
  if (i < 0) return;
  let next: string | undefined;
  if (e.key === "ArrowDown" || e.key === "ArrowRight") {
    next = SECTION_IDS[(i + 1) % SECTION_IDS.length];
  } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
    next = SECTION_IDS[(i - 1 + SECTION_IDS.length) % SECTION_IDS.length];
  } else if (e.key === "Home") {
    next = SECTION_IDS[0];
  } else if (e.key === "End") {
    next = SECTION_IDS[SECTION_IDS.length - 1];
  }
  if (!next) return;
  e.preventDefault();
  section.value = next;
  nextTick(() =>
    windowRef.value?.querySelector<HTMLElement>(".settings-nav-item.active")?.focus(),
  );
}
</script>

<template>
  <Teleport to="body">
    <div class="settings-backdrop" @click="emit('close')">
      <div
        class="settings-window"
        ref="windowRef"
        role="dialog"
        aria-modal="true"
        :aria-label="t('settings.title')"
        @click.stop
        @keydown="onWindowKey"
      >
        <div class="settings-sidebar" role="tablist" :aria-label="t('settings.title')" @keydown="onNavKey">
          <div class="settings-sidebar-title">
            {{ t("settings.title") }}
            <span class="badge">{{ modCombo(",") }}</span>
          </div>
          <div class="settings-nav-search">
            <Icon name="search" :size="12" />
            <input
              v-model="navQuery"
              type="search"
              :placeholder="t('sidebar.search')"
              :aria-label="t('sidebar.search')"
              @keydown.escape.stop.prevent="navQuery ? (navQuery = '') : emit('close')"
            />
            <button
              v-if="navQuery"
              type="button"
              class="settings-nav-search-clear"
              :aria-label="t('library.clearSearch')"
              @click="navQuery = ''"
            >
              <Icon name="x" :size="10" />
            </button>
          </div>
          <button
            v-for="s in visibleSections"
            :key="s.id"
            type="button"
            role="tab"
            class="settings-nav-item"
            :class="{ active: section === s.id }"
            :aria-selected="section === s.id"
            :tabindex="section === s.id ? 0 : -1"
            @click="section = s.id"
          >
            <span class="nav-ico" :style="{ background: s.color }">
              <Icon :name="s.icon" :size="11" color="#fff" />
            </span>
            {{ t(s.labelKey) }}
          </button>
          <div v-if="visibleSections.length === 0" class="settings-nav-empty">
            <span>{{ t("commandPalette.noResults") }}</span>
            <button type="button" class="settings-nav-reset" @click="navQuery = ''">
              {{ t("library.clearSearch") }}
            </button>
          </div>
          <div class="settings-nav-spacer" />
          <div class="settings-version">{{ version ? `Hiread · ${version}` : "Hiread" }}</div>
        </div>

        <div class="settings-content">
          <div class="settings-header">
            <span class="settings-section-index" aria-hidden="true">{{ curIndex }}</span>
            <h2>{{ t(cur.labelKey) }}</h2>
            <span class="sub">{{ subs[section] }}</span>
          </div>
          <button
            type="button"
            class="settings-close"
            @click="emit('close')"
            :title="t('settings.closeTitle')"
            :aria-label="t('settings.closeTitle')"
          >
            <Icon name="x" :size="15" />
          </button>

          <div class="settings-scroll">
            <GeneralSection v-if="section === 'general'" />
            <AppearanceSection v-else-if="section === 'appearance'" />
            <ReadingSection v-else-if="section === 'reading'" />
            <ShortcutsSection v-else-if="section === 'shortcuts'" />
            <AiSection v-else-if="section === 'ai'" />
            <AdvancedSection v-else-if="section === 'advanced'" />
            <AboutSection v-else-if="section === 'about'" />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
