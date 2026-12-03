<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useUi } from "../stores/ui";
import { isMac, modCombo } from "../lib/platform";
import type { LibraryCounts } from "../types";
import Icon from "./Icon.vue";
import UpdateIndicator from "./UpdateIndicator.vue";

defineProps<{
  dockCollapsed: boolean;
  counts?: LibraryCounts;
}>();

const emit = defineEmits<{
  (e: "toggle-dock"): void;
  (e: "search"): void;
  (e: "ai"): void;
  (e: "add-books"): void;
  (e: "open-settings"): void;
}>();

const { t } = useI18n();
const ui = useUi();
const modKey = isMac ? "Meta" : "Control";

function toggleTheme() {
  ui.setTheme(ui.resolvedTheme === "dark" ? "light" : "dark");
}
</script>

<template>
  <header class="studio-header">
    <div class="studio-header-left">
      <button
        type="button"
        class="studio-icon-btn studio-dock-toggle"
        :class="{ on: !dockCollapsed }"
        :aria-pressed="!dockCollapsed"
        :title="`${t('studio.toggleSidebar')} (${modCombo('\\')})`"
        :aria-label="t('studio.toggleSidebar')"
        :aria-keyshortcuts="`${modKey}+\\`"
        @click="emit('toggle-dock')"
      >
        <Icon name="sidebar" :size="16" />
      </button>
      <div class="studio-brand">
        <img class="studio-brand-mark" :src="ui.iconSrc" alt="Hiread" />
        <span class="studio-brand-name">{{ t("app.name") }}</span>
      </div>
      <nav class="studio-nav" :aria-label="t('app.name')">
        <button
          type="button"
          class="studio-nav-pill"
          :class="{ active: ui.middlePane === 'library' }"
          :aria-current="ui.middlePane === 'library' ? 'page' : undefined"
          :title="`${t('studio.library')} (${modCombo('1')})`"
          :aria-keyshortcuts="`${modKey}+1`"
          @click="ui.middlePane === 'library' ? undefined : ui.select(ui.query, ui.queryLabel)"
        >
          <Icon name="books" :size="13" />
          <span>{{ t("studio.library") }}</span>
          <span v-if="counts?.all" class="studio-nav-pill-count">{{ counts.all }}</span>
        </button>
        <button
          type="button"
          class="studio-nav-pill"
          :class="{ active: ui.middlePane === 'highlights' }"
          :aria-current="ui.middlePane === 'highlights' ? 'page' : undefined"
          :title="`${t('smart.highlights')} (${modCombo('2')})`"
          :aria-keyshortcuts="`${modKey}+2`"
          @click="ui.showHighlights()"
        >
          <Icon name="highlighter" :size="13" />
          <span>{{ t("smart.highlights") }}</span>
        </button>
        <button
          type="button"
          class="studio-nav-pill"
          :class="{ active: ui.middlePane === 'stats' }"
          :aria-current="ui.middlePane === 'stats' ? 'page' : undefined"
          :title="`${t('smart.stats')} (${modCombo('3')})`"
          :aria-keyshortcuts="`${modKey}+3`"
          @click="ui.showStats()"
        >
          <Icon name="chart" :size="13" />
          <span>{{ t("smart.stats") }}</span>
        </button>
      </nav>
    </div>

    <div class="studio-header-center">
      <button
        type="button"
        class="studio-search-pill"
        :aria-label="t('sidebar.search')"
        :aria-keyshortcuts="`${modKey}+K`"
        @click="emit('search')"
      >
        <Icon name="search" :size="13" />
        <span class="studio-search-text">{{ t("sidebar.search") }}</span>
        <kbd aria-hidden="true">{{ modCombo("K") }}</kbd>
      </button>
    </div>

    <div class="studio-header-right">
      <UpdateIndicator />
      <button
        type="button"
        class="studio-icon-btn"
        :title="`${t('studio.toggleTheme')} (⇧D)`"
        :aria-label="t('studio.toggleTheme')"
        aria-keyshortcuts="Shift+D"
        @click="toggleTheme"
      >
        <Icon :name="ui.resolvedTheme === 'dark' ? 'sun' : 'moon'" :size="16" />
      </button>
      <button
        type="button"
        class="studio-action-btn"
        :title="t('ai.title')"
        :aria-label="t('ai.title')"
        @click="emit('ai')"
      >
        <Icon name="sparkle" :size="14" />
        <span>{{ t("ai.title") }}</span>
      </button>
      <button
        type="button"
        class="studio-primary-btn"
        :title="`${t('library.addBooks')} (${modCombo('O')})`"
        :aria-label="t('library.addBooks')"
        :aria-keyshortcuts="`${modKey}+O`"
        @click="emit('add-books')"
      >
        <Icon name="plus" :size="14" />
        <span>{{ t("library.addBooks") }}</span>
      </button>
      <button
        type="button"
        class="studio-icon-btn"
        :title="`${t('sidebar.settings')} (${modCombo(',')})`"
        :aria-label="t('sidebar.settings')"
        :aria-keyshortcuts="`${modKey}+,`"
        @click="emit('open-settings')"
      >
        <Icon name="settings" :size="16" />
      </button>
    </div>
  </header>
</template>
