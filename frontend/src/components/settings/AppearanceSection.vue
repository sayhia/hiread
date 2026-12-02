<script setup lang="ts">
// Appearance: UI language, theme + dark shade, accent, curated studio presets,
// density / list style, and detail toggles.

import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useUi } from "../../stores/ui";
import { LANGUAGES, setLanguage, type Language } from "../../i18n";
import { ACCENTS } from "../../lib/accents";
import type { Theme, DarkShade, Accent, Density, ViewMode } from "../../stores/ui";
import SettingsRow from "./SettingsRow.vue";
import SettingsToggle from "./SettingsToggle.vue";
import SettingsSelect from "./SettingsSelect.vue";
import SettingsSegmented from "./SettingsSegmented.vue";

const { t, locale } = useI18n();
const ui = useUi();

const ACCENT_OPTIONS = [
  { value: "azure",     labelKey: "settings.appearance.accentAzure" },
  { value: "cyan",      labelKey: "settings.appearance.accentCyan" },
  { value: "emerald",   labelKey: "settings.appearance.accentEmerald" },
  { value: "indigo",    labelKey: "settings.appearance.accentIndigo" },
  { value: "violet",    labelKey: "settings.appearance.accentViolet" },
  { value: "slate",     labelKey: "settings.appearance.accentSlate" },
  { value: "amber",     labelKey: "settings.appearance.accentAmber" },
  { value: "vermilion", labelKey: "settings.appearance.accentVermilion" },
] as const;
const accents = computed(() =>
  ACCENT_OPTIONS.map((o) => ({
    value: o.value,
    color: ui.resolvedTheme === "dark" ? ACCENTS[o.value].dAccent : ACCENTS[o.value].accent,
    label: t(o.labelKey),
  })),
);

interface StudioPreset {
  id: string;
  labelKey: string;
  theme: Theme;
  darkShade?: DarkShade;
  accent: Accent;
  bg: string;
  dot: string;
}

const STUDIO_PRESETS: StudioPreset[] = [
  { id: "ivory", labelKey: "settings.appearance.presetIvory", theme: "light", accent: "azure", bg: "#f9f8f4", dot: ACCENTS.azure.accent },
  { id: "midnight", labelKey: "settings.appearance.presetMidnight", theme: "dark", darkShade: "dimmer", accent: "indigo", bg: "#141824", dot: ACCENTS.indigo.dAccent },
  { id: "sage", labelKey: "settings.appearance.presetSage", theme: "light", accent: "emerald", bg: "#f2f7f4", dot: ACCENTS.emerald.accent },
  { id: "dusk", labelKey: "settings.appearance.presetDusk", theme: "dark", darkShade: "default", accent: "amber", bg: "#1d1a16", dot: ACCENTS.amber.dAccent },
];

function applyStudioPreset(p: StudioPreset) {
  ui.setTheme(p.theme);
  if (p.darkShade) ui.setDarkShade(p.darkShade);
  ui.setAccent(p.accent);
}

function isPresetActive(p: StudioPreset): boolean {
  if (ui.theme !== p.theme || ui.accent !== p.accent) return false;
  if (p.theme === "dark" && p.darkShade && ui.darkShade !== p.darkShade) return false;
  return true;
}

const isAppearanceCustom = computed(
  () =>
    ui.theme !== "light" ||
    ui.darkShade !== "default" ||
    ui.accent !== "azure" ||
    ui.density !== "cozy" ||
    ui.viewMode !== "grid",
);

function resetAppearance(): void {
  ui.setTheme("light");
  ui.setDarkShade("default");
  ui.setAccent("azure");
  ui.setDensity("cozy");
  ui.setViewMode("grid");
}
</script>

<template>
  <div class="settings-group">
    <h3 class="settings-group-title">{{ t("settings.appearance.language") }}</h3>
    <SettingsRow
      :label="t('settings.appearance.uiLanguage')"
      :desc="t('settings.appearance.languageDesc')"
      v-slot="{ ariaLabel }"
    >
      <SettingsSelect
        :value="locale"
        :options="LANGUAGES.map((l) => ({ value: l.code, label: l.label }))"
        :aria-label="ariaLabel"
        @change="setLanguage($event as Language)"
      />
    </SettingsRow>
  </div>

  <div class="settings-group">
    <div class="s-appearance-head">
      <h3 class="settings-group-title">{{ t("settings.appearance.theme") }}</h3>
      <button
        v-if="isAppearanceCustom"
        type="button"
        class="s-appearance-reset"
        @click="resetAppearance"
      >
        {{ t("settings.reading.reset") }}
      </button>
    </div>
    <SettingsRow
      :label="t('settings.appearance.appearance')"
      :desc="t('settings.appearance.appearanceDesc')"
      v-slot="{ ariaLabel }"
    >
      <SettingsSegmented
        :value="ui.theme"
        :options="[
          { value: 'light', label: t('settings.appearance.light') },
          { value: 'dark', label: t('settings.appearance.dark') },
          { value: 'auto', label: t('settings.appearance.auto') },
        ]"
        :aria-label="ariaLabel"
        @change="ui.setTheme($event as Theme)"
      />
    </SettingsRow>
    <SettingsRow
      v-if="ui.resolvedTheme === 'dark'"
      :label="t('settings.appearance.darkShade')"
      :desc="t('settings.appearance.darkShadeDesc')"
      v-slot="{ ariaLabel }"
    >
      <SettingsSegmented
        :value="ui.darkShade"
        :options="[
          { value: 'default', label: t('settings.appearance.darkShadeDefault') },
          { value: 'dimmer', label: t('settings.appearance.darkShadeDimmer') },
          { value: 'black', label: t('settings.appearance.darkShadeBlack') },
        ]"
        :aria-label="ariaLabel"
        @change="ui.setDarkShade($event as DarkShade)"
      />
    </SettingsRow>
    <SettingsRow
      :label="t('settings.appearance.accent')"
      :desc="t('settings.appearance.accentDesc')"
    >
      <div class="s-swatches" role="group">
        <button
          type="button"
          v-for="a in accents"
          :key="a.value"
          class="s-swatch"
          :class="{ on: ui.accent === a.value }"
          :style="{ background: a.color }"
          :title="a.label"
          :aria-label="a.label"
          :aria-pressed="ui.accent === a.value"
          @click="ui.setAccent(a.value as Accent)"
        />
        <label
          class="s-swatch s-swatch-custom"
          :class="{ on: ui.accent === 'custom' }"
          :style="{ '--cust': ui.customAccent }"
          :title="t('settings.appearance.accentCustom')"
          @click="ui.setAccent('custom')"
        >
          <input
            type="color"
            :value="ui.customAccent"
            :aria-label="t('settings.appearance.accentCustom')"
            @input="ui.setCustomAccent(($event.target as HTMLInputElement).value)"
          />
        </label>
      </div>
    </SettingsRow>
    <SettingsRow
      :label="t('settings.appearance.studioPresets')"
      :desc="t('settings.appearance.studioPresetsDesc')"
    >
      <div class="s-studio-presets" role="group" :aria-label="t('settings.appearance.studioPresets')">
        <button
          v-for="p in STUDIO_PRESETS"
          :key="p.id"
          type="button"
          class="s-studio-preset-btn"
          :class="{ on: isPresetActive(p) }"
          :aria-pressed="isPresetActive(p)"
          @click="applyStudioPreset(p)"
        >
          <span class="s-preset-swatch" :style="{ background: p.bg }">
            <span class="s-preset-dot" :style="{ background: p.dot }" />
          </span>
          <span>{{ t(p.labelKey) }}</span>
        </button>
      </div>
    </SettingsRow>
    <div class="s-theme-preview" aria-hidden="true">
      <div class="s-theme-preview-head">
        <span class="s-theme-preview-badge">{{ t("app.name") }}</span>
        <span class="s-theme-preview-pill">{{ ui.resolvedTheme.toUpperCase() }} · {{ ui.accent.toUpperCase() }} · {{ ui.density.toUpperCase() }}</span>
      </div>
      <div class="s-theme-preview-bar">
        <span class="s-theme-preview-bar-fill" />
      </div>
    </div>
  </div>

  <div class="settings-group">
    <h3 class="settings-group-title">{{ t("settings.appearance.layout") }}</h3>
    <SettingsRow
      :label="t('settings.appearance.density')"
      :desc="t('settings.appearance.densityDesc')"
      v-slot="{ ariaLabel }"
    >
      <SettingsSegmented
        :value="ui.density"
        :options="[
          { value: 'compact', label: t('settings.appearance.densityCompact') },
          { value: 'cozy', label: t('settings.appearance.densityCozy') },
          { value: 'spacious', label: t('settings.appearance.densitySpacious') },
        ]"
        :aria-label="ariaLabel"
        @change="ui.setDensity($event as Density)"
      />
    </SettingsRow>
    <SettingsRow :label="t('settings.appearance.listStyle')" v-slot="{ ariaLabel }">
      <SettingsSegmented
        :value="ui.viewMode"
        :options="[
          { value: 'grid', label: t('settings.appearance.listStyleGrid') },
          { value: 'list', label: t('settings.appearance.listStyleList') },
        ]"
        :aria-label="ariaLabel"
        @change="ui.setViewMode($event as ViewMode)"
      />
    </SettingsRow>
  </div>

  <div class="settings-group">
    <h3 class="settings-group-title">{{ t("settings.appearance.details") }}</h3>
    <SettingsRow :label="t('settings.appearance.sidebarCounts')" v-slot="{ ariaLabel }">
      <SettingsToggle
        :checked="ui.prefs.showSidebarCounts"
        :aria-label="ariaLabel"
        @change="ui.setPref({ showSidebarCounts: $event })"
      />
    </SettingsRow>
    <SettingsRow
      :label="t('settings.appearance.cardThumbs')"
      :desc="t('settings.appearance.cardThumbsDesc')"
      v-slot="{ ariaLabel }"
    >
      <SettingsToggle
        :checked="ui.prefs.showCovers"
        :aria-label="ariaLabel"
        @change="ui.setPref({ showCovers: $event })"
      />
    </SettingsRow>
    <SettingsRow
      :label="t('settings.appearance.reduceMotion')"
      :desc="t('settings.appearance.reduceMotionDesc')"
      v-slot="{ ariaLabel }"
    >
      <SettingsToggle
        :checked="ui.prefs.reduceMotion"
        :aria-label="ariaLabel"
        @change="ui.setPref({ reduceMotion: $event })"
      />
    </SettingsRow>
  </div>
</template>
