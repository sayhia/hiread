<script setup lang="ts">
// Shortcuts: a static, grouped keyboard cheat sheet with category pills,
// live search, and 1-click Markdown export. Modifier glyphs come from the
// platform helper.

import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { modKey } from "../../lib/platform";
import { useUi } from "../../stores/ui";
import { toast } from "../../stores/toasts";
import Icon from "../Icon.vue";
import { copyText } from "../../lib/clipboard";

const { t } = useI18n();
const ui = useUi();

/** J/K page when the chapter runs across (paged or 古籍), the same turn
 *  the arrows describe. Only orientation remaps ←/→ themselves. */
const pages = computed(
  () => ui.readerPageMode === "paged" || ui.readerOrientation === "vertical",
);

function turn(dir: "next" | "prev") {
  if (ui.readerOrientation === "vertical") return t(`settings.shortcuts.${dir}Column`);
  if (pages.value) return t(`settings.shortcuts.${dir}Page`);
  return t(`settings.shortcuts.${dir}Chapter`);
}

const groups = computed(() => [
  {
    id: "navigation",
    title: t("settings.shortcuts.navigation"),
    items: [
      ui.readerOrientation === "vertical"
        ? { desc: t("settings.shortcuts.prevColumn"), keys: ["→"] }
        : { desc: t("settings.shortcuts.nextChapter"), keys: ["→"] },
      ui.readerOrientation === "vertical"
        ? { desc: t("settings.shortcuts.nextColumn"), keys: ["←"] }
        : { desc: t("settings.shortcuts.prevChapter"), keys: ["←"] },
      { desc: turn("next"), keys: ["J"] },
      { desc: turn("prev"), keys: ["K"] },
      { desc: t("settings.shortcuts.pageDown"), keys: ["Space"] },
      { desc: t("settings.shortcuts.pageUp"), keys: ["⇧", "Space"] },
      { desc: t("settings.shortcuts.chapterEnds"), keys: ["Home", "End"] },
      { desc: t("settings.shortcuts.toc"), keys: ["C"] },
      { desc: t("reader.searchInBook"), keys: [modKey, "F", "/"] },
      { desc: t("settings.shortcuts.closeBook"), keys: ["Esc"] },
    ],
  },
  {
    id: "actions",
    title: t("settings.shortcuts.actions"),
    items: [
      { desc: t("settings.shortcuts.addBooks"), keys: [modKey, "O"] },
      { desc: t("settings.shortcuts.aiSummary"), keys: ["I"] },
      { desc: t("settings.shortcuts.translate"), keys: ["T"] },
      { desc: t("settings.shortcuts.typography"), keys: ["A"] },
      { desc: t("settings.shortcuts.autoScroll"), keys: ["S"] },
      { desc: t("settings.shortcuts.readAloud"), keys: ["R"] },
      { desc: t("settings.shortcuts.skipSentence"), keys: ["[", "]"] },
    ],
  },
  {
    id: "pdf",
    title: t("settings.shortcuts.readingPdf"),
    items: [
      { desc: t("settings.shortcuts.nextPage"), keys: ["Space"] },
      { desc: t("settings.shortcuts.pageEnds"), keys: ["Home", "End"] },
      { desc: t("reader.zoomIn"), keys: ["+"] },
      { desc: t("reader.zoomOut"), keys: ["−"] },
      { desc: t("reader.zoomFit"), keys: ["0"] },
    ],
  },
  {
    id: "view",
    title: t("settings.shortcuts.view"),
    items: [
      { desc: t("settings.shortcuts.focusReading"), keys: ["F"] },
      { desc: t("settings.shortcuts.toggleTheme"), keys: ["⇧", "D"] },
    ],
  },
  {
    id: "global",
    title: t("settings.shortcuts.global"),
    items: [
      { desc: t("settings.shortcuts.commandPalette"), keys: [modKey, "K"] },
      { desc: t("settings.shortcuts.openSettings"), keys: [modKey, ","] },
      { desc: t("studio.toggleDockShortcut"), keys: [modKey, "\\"] },
      { desc: t("studio.library"), keys: [modKey, "1"] },
      { desc: t("smart.highlights"), keys: [modKey, "2"] },
      { desc: t("smart.stats"), keys: [modKey, "3"] },
    ],
  },
]);

const activeGroup = ref<string>("all");
const filter = ref("");
const filteredGroups = computed(() => {
  const q = filter.value.trim().toLowerCase();
  const base =
    activeGroup.value === "all"
      ? groups.value
      : groups.value.filter((g) => g.id === activeGroup.value);
  if (!q) return base;
  return base
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (it) =>
          it.desc.toLowerCase().includes(q) ||
          it.keys.some((k) => k.toLowerCase().includes(q)),
      ),
    }))
    .filter((g) => g.items.length > 0);
});
const totalCount = computed(() => groups.value.reduce((n, g) => n + g.items.length, 0));
const filteredCount = computed(() => filteredGroups.value.reduce((n, g) => n + g.items.length, 0));

async function copyCheatSheet() {
  if (!filteredGroups.value.length) return;
  const lines: string[] = [`# ${t("app.name")} — ${t("settings.nav.shortcuts")}`, ""];
  for (const g of filteredGroups.value) {
    lines.push(`## ${g.title}`, "");
    for (const it of g.items) {
      lines.push(`- **${it.desc}**: \`${it.keys.join(" + ")}\``);
    }
    lines.push("");
  }
  try {
    if (!(await copyText(lines.join("\n").trim()))) { throw new Error("copy"); }
    toast.show(t("reader.textCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}
</script>

<template>
  <div class="s-shortcuts-top">
    <div class="s-shortcuts-search">
      <Icon name="search" :size="13" />
      <input
        v-model="filter"
        type="search"
        :placeholder="t('settings.shortcuts.filterPlaceholder')"
        :aria-label="t('settings.shortcuts.filterPlaceholder')"
        @keydown.escape.stop.prevent="filter ? (filter = '') : undefined"
      />
      <span v-if="filter" class="s-shortcuts-match-count">{{ filteredCount }} / {{ totalCount }}</span>
      <button
        v-if="filter"
        type="button"
        class="s-shortcuts-clear"
        :aria-label="t('library.clearSearch')"
        @click="filter = ''"
      >
        <Icon name="x" :size="11" />
      </button>
    </div>
    <button
      type="button"
      class="s-btn s-shortcuts-copy-btn"
      :disabled="filteredGroups.length === 0"
      :title="t('common.copy')"
      @click="copyCheatSheet"
    >
      <Icon name="copy" :size="12" />
      {{ t("common.copy") }}
    </button>
  </div>
  <div class="s-shortcuts-pills" role="group" :aria-label="t('settings.nav.shortcuts')">
    <button
      type="button"
      class="s-shortcuts-pill"
      :class="{ on: activeGroup === 'all' }"
      :aria-pressed="activeGroup === 'all'"
      @click="activeGroup = 'all'"
    >
      {{ t("highlights.rangeFilter.all") }}
    </button>
    <button
      v-for="g in groups"
      :key="g.id"
      type="button"
      class="s-shortcuts-pill"
      :class="{ on: activeGroup === g.id }"
      :aria-pressed="activeGroup === g.id"
      @click="activeGroup = activeGroup === g.id ? 'all' : g.id"
    >
      {{ g.title }}
    </button>
  </div>
  <div v-if="filteredGroups.length === 0" class="s-shortcuts-empty">
    {{ t("commandPalette.noResults") }}
  </div>
  <div class="settings-group" v-for="g in filteredGroups" :key="g.title">
    <h3 class="settings-group-title">{{ g.title }}</h3>
    <div class="s-shortcuts">
      <div class="s-shortcut" v-for="(it, i) in g.items" :key="i">
        <span class="desc">{{ it.desc }}</span>
        <span class="keys">
          <span class="s-key" v-for="(k, j) in it.keys" :key="j">{{ k }}</span>
        </span>
      </div>
    </div>
  </div>
</template>
