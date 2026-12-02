<script setup lang="ts">
// Book details: what the file says about itself, plus the two fields worth
// correcting by hand. A .txt downloaded from anywhere arrives titled after its
// file name, so title and author are editable; everything else is read-only
// because it came from the file and cannot be improved by retyping it.

import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery, useQueryClient } from "@tanstack/vue-query";
import * as api from "../api";
import { useUi } from "../stores/ui";
import { reportError, toast } from "../stores/toasts";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import { useBookCover } from "../composables/useBookCover";
import { anchorFromEvent } from "../lib/viewport";
import { bookBindingTone, bookInitials, formatFileSize } from "../lib/bookMeta";
import type { Collection } from "../types";
import { fullDate } from "../lib/time";
import Icon from "./Icon.vue";
import TagPicker from "./TagPicker.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
import { copyText } from "../lib/clipboard";

const props = defineProps<{ bookId: number }>();
const emit = defineEmits<{ (e: "close"): void }>();

const { t } = useI18n();
const ui = useUi();
const qc = useQueryClient();

const panel = ref<HTMLDivElement>();
useFocusTrap(panel);

const book = useQuery({
  queryKey: computed(() => ["book", props.bookId] as const),
  queryFn: () => api.getBook(props.bookId),
  staleTime: 30_000,
});
const collections = useQuery({ queryKey: ["collections"], queryFn: api.listCollections });

const title = ref("");
const author = ref("");
const shelf = ref<number | null>(null);
const saving = ref(false);
const tagPick = ref<{ x: number; y: number } | null>(null);
const confirmClose = ref(false);

watch(
  () => book.data.value,
  (b) => {
    if (!b) return;
    title.value = b.title;
    author.value = b.author ?? "";
    shelf.value = b.collectionId;
  },
  { immediate: true },
);

const b = computed(() => book.data.value ?? null);

const { coverUrl } = useBookCover(
  computed(() => props.bookId),
  computed(() => !!b.value?.hasCover),
);

const initials = computed(() => bookInitials(b.value?.title ?? ""));
const bindingTone = computed(() => (b.value ? bookBindingTone(b.value) : "forest"));
const pct = computed(() => Math.round((b.value?.percent ?? 0) * 100));

const dirty = computed(() => {
  const cur = b.value;
  if (!cur) return false;
  return (
    title.value !== cur.title ||
    author.value !== (cur.author ?? "") ||
    shelf.value !== cur.collectionId
  );
});

function requestClose() {
  if (dirty.value) confirmClose.value = true;
  else emit("close");
}

/** File size in the unit that keeps it readable — books span kilobytes to
 *  hundreds of megabytes. */
const size = computed(() => formatFileSize(b.value?.fileSize ?? 0));

function save() {
  const id = props.bookId;
  const shelfId = shelf.value;
  if (saving.value) return;
  saving.value = true;
  Promise.all([
    api.updateBookMeta(id, title.value.trim(), author.value.trim()),
    shelfId === (b.value?.collectionId ?? null)
      ? Promise.resolve()
      : api.setBookCollection(id, shelfId),
  ])
    .then(() => {
      qc.invalidateQueries({ queryKey: ["book", id] });
      qc.invalidateQueries({ queryKey: ["books"] });
      qc.invalidateQueries({ queryKey: ["collections"] });
      toast.show(t("library.detailsSaved"));
      emit("close");
    })
    .catch(reportError)
    .finally(() => {
      saving.value = false;
    });
}

function pickShelf(list: Collection[], raw: string) {
  const id = Number(raw);
  shelf.value = list.some((c) => c.id === id) ? id : null;
}

const estTotalMins = computed(() => {
  const chars = b.value?.charCount ?? 0;
  return chars > 0 ? Math.max(1, Math.round(chars / 300)) : 0;
});

async function copyCitation() {
  const cur = b.value;
  if (!cur) return;
  const parts = [`${title.value.trim() || cur.title}`];
  if (author.value.trim() || cur.author) parts.push(`— ${author.value.trim() || cur.author}`);
  const pub = [cur.publisher, cur.publishedAt].filter(Boolean).join(", ");
  if (pub) parts.push(`(${pub})`);
  try {
    if (!(await copyText(parts.join(" ")))) { throw new Error("copy"); }
    toast.show(t("library.citationCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

async function copyMetadataMarkdown() {
  const cur = b.value;
  if (!cur) return;
  const lines = [
    `# ${title.value.trim() || cur.title}`,
    `- ${t("library.author")}: ${author.value.trim() || t("library.unknownAuthor")}`,
    `- ${t("library.format")}: ${cur.format.toUpperCase()} (${size.value})`,
    `- ${t("library.sort_progress")}: ${cur.isFinished ? t("library.finishedBadge") : `${pct.value}%`}`,
  ];
  if (cur.publisher) lines.push(`- ${t("library.publisher")}: ${cur.publisher}`);
  if (cur.publishedAt) lines.push(`- ${t("library.published")}: ${cur.publishedAt}`);
  if (cur.tags?.length) lines.push(`- ${t("sidebar.tags")}: ${cur.tags.map((tg) => `#${tg.name}`).join(" ")}`);
  if (cur.description) lines.push("", cur.description);
  try {
    if (!(await copyText(lines.join("\n")))) { throw new Error("copy"); }
    toast.show(t("library.metadataCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

async function copyBibtex() {
  const cur = b.value;
  if (!cur) return;
  const tStr = (title.value.trim() || cur.title).replace(/[{}]/g, "");
  const aStr = (author.value.trim() || cur.author || "Unknown").replace(/[{}]/g, "");
  const yearMatch = (cur.publishedAt ?? "").match(/\d{4}/);
  const year = yearMatch ? yearMatch[0] : String(new Date().getFullYear());
  const keyBase = aStr.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "book";
  const lines = [
    `@book{${keyBase}${year}_${cur.id},`,
    `  title = {${tStr}},`,
    `  author = {${aStr}},`,
  ];
  if (cur.publisher) lines.push(`  publisher = {${cur.publisher.replace(/[{}]/g, "")}},`);
  lines.push(`  year = {${year}}`, `}`);
  try {
    if (!(await copyText(lines.join("\n")))) { throw new Error("copy"); }
    toast.show(t("library.bibtexCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

function toggleBookFlag(flag: "favorite" | "finished") {
  const cur = b.value;
  if (!cur) return;
  const next = flag === "favorite" ? !cur.isFavorite : !cur.isFinished;
  api
    .setBookFlag(cur.id, flag, next)
    .then(() => {
      qc.invalidateQueries({ queryKey: ["book", cur.id] });
      qc.invalidateQueries({ queryKey: ["books"] });
      qc.invalidateQueries({ queryKey: ["libraryCounts"] });
    })
    .catch(reportError);
}

function askAiAboutBook() {
  emit("close");
  ui.requestAi(undefined, "ask", props.bookId);
}

function openReaderNow() {
  emit("close");
  ui.openBook(props.bookId);
}

// Tag picker owns Esc while it is open; closing the sheet would lose the
// details form (or raise the dirty confirm) instead of just the popover.
useEscapeKey(
  () => {
    if (confirmClose.value) {
      confirmClose.value = false;
      return;
    }
    requestClose();
  },
  () => !(tagPick.value || document.querySelector(".tag-picker")),
);
</script>

<template>
  <div class="modal-backdrop" @click.self="requestClose">
    <div class="modal book-details" ref="panel" role="dialog" aria-modal="true" aria-labelledby="book-details-title">
      <header class="modal-head">
        <h2 id="book-details-title">{{ t("library.details") }}</h2>
        <button type="button" class="tb-btn" @click="requestClose" :aria-label="t('common.close')">
          <Icon name="x" :size="14" />
        </button>
      </header>

      <div v-if="b" class="modal-body">
        <div class="book-details-hero">
          <div class="book-details-cover" :data-binding="bindingTone">
            <img v-if="coverUrl" :src="coverUrl" alt="" />
            <div v-else class="book-cover-fallback cloth-edition" :data-binding="bindingTone">
              <span class="cloth-frame" aria-hidden="true" />
              <span class="book-cover-initials">{{ initials }}</span>
            </div>
          </div>
          <div class="book-details-summary">
            <div class="book-details-badges">
              <span class="book-details-chip">{{ b.format.toUpperCase() }}</span>
              <span class="book-details-chip">{{ size }}</span>
              <span v-if="b.format === 'pdf' && b.pageCount" class="book-details-chip">
                {{ t("library.pagesCount", { n: b.pageCount }) }}
              </span>
              <span v-else-if="b.chapterCount" class="book-details-chip">
                {{ t("library.chaptersCount", { n: b.chapterCount }) }}
              </span>
              <span v-if="estTotalMins > 0" class="book-details-chip">
                {{ t("library.readingTimeMin", { n: estTotalMins }) }}
              </span>
              <span v-if="pct > 0" class="book-details-chip accent">{{ pct }}%</span>
            </div>
            <div class="book-details-title-row">
              <div class="book-details-title-preview">{{ title || b.title }}</div>
              <button
                type="button"
                class="book-details-copy-btn"
                :title="t('library.copyCitation')"
                :aria-label="t('library.copyCitation')"
                @click="copyCitation"
              >
                <Icon name="copy" :size="12" />
              </button>
              <button
                type="button"
                class="book-details-copy-btn book-details-md-btn"
                :title="t('library.copyMetadata')"
                :aria-label="t('library.copyMetadata')"
                @click="copyMetadataMarkdown"
              >
                <Icon name="text" :size="12" />
              </button>
              <button
                type="button"
                class="book-details-copy-btn book-details-bib-btn"
                :title="t('library.copyBibtex')"
                :aria-label="t('library.copyBibtex')"
                @click="copyBibtex"
              >
                <span class="bib-chip">Bib</span>
              </button>
              <button
                type="button"
                class="book-details-copy-btn"
                :class="{ on: b.isFavorite }"
                :title="b.isFavorite ? t('library.unfavorite') : t('library.favorite')"
                :aria-label="b.isFavorite ? t('library.unfavorite') : t('library.favorite')"
                @click="toggleBookFlag('favorite')"
              >
                <Icon :name="b.isFavorite ? 'star-fill' : 'star'" :size="12" />
              </button>
              <button
                type="button"
                class="book-details-copy-btn"
                :class="{ on: b.isFinished }"
                :title="b.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
                :aria-label="b.isFinished ? t('library.markUnfinished') : t('library.markFinished')"
                @click="toggleBookFlag('finished')"
              >
                <Icon name="check" :size="12" />
              </button>
            </div>
            <div class="book-details-author-preview">{{ author || t("library.unknownAuthor") }}</div>
            <div class="book-details-progress" aria-hidden="true">
              <div class="book-details-progress-fill" :style="{ transform: `scaleX(${b.percent ?? 0})` }" />
            </div>
          </div>
        </div>
        <label class="field">
          <span>{{ t("library.title") }}</span>
          <input v-model="title" type="text" :aria-label="t('library.title')" />
        </label>
        <label class="field">
          <span>{{ t("library.author") }}</span>
          <input v-model="author" type="text" :placeholder="t('library.unknownAuthor')" :aria-label="t('library.author')" />
        </label>
        <label class="field">
          <span>{{ t("library.shelf") }}</span>
          <select
            class="s-select"
            :aria-label="t('library.shelf')"
            :value="shelf ?? ''"
            @change="pickShelf(collections.data.value ?? [], ($event.target as HTMLSelectElement).value)"
          >
            <option value="">{{ t("library.noShelf") }}</option>
            <option v-for="c in collections.data.value ?? []" :key="c.id" :value="c.id">
              {{ c.name }}
            </option>
          </select>
        </label>
        <div class="field">
          <span>{{ t("sidebar.tags") }}</span>
          <button
            type="button"
            class="s-btn"
            @click="(ev: MouseEvent) => (tagPick = anchorFromEvent(ev))"
          >
            {{
              (b.tags ?? []).length
                ? (b.tags ?? []).map((tg) => tg.name).join(" · ")
                : t("library.addTags")
            }}
          </button>
        </div>

        <dl class="book-facts">
          <div><dt>{{ t("library.format") }}</dt><dd>{{ b.format.toUpperCase() }}</dd></div>
          <div><dt>{{ t("library.fileName") }}</dt><dd>{{ b.fileName }}</dd></div>
          <div><dt>{{ t("library.fileSize") }}</dt><dd>{{ size }}</dd></div>
          <div v-if="b.format === 'pdf'">
            <dt>{{ t("library.pages") }}</dt><dd>{{ b.pageCount || "—" }}</dd>
          </div>
          <div v-else>
            <dt>{{ t("library.chapters") }}</dt><dd>{{ b.chapterCount }}</dd>
          </div>
          <div v-if="b.publisher"><dt>{{ t("library.publisher") }}</dt><dd>{{ b.publisher }}</dd></div>
          <div v-if="b.language"><dt>{{ t("library.language") }}</dt><dd>{{ b.language }}</dd></div>
          <div v-if="b.publishedAt"><dt>{{ t("library.published") }}</dt><dd>{{ b.publishedAt }}</dd></div>
          <div v-if="b.identifier"><dt>{{ t("library.identifier") }}</dt><dd>{{ b.identifier }}</dd></div>
          <div><dt>{{ t("library.added") }}</dt><dd>{{ fullDate(b.addedAt) || b.addedAt }}</dd></div>
          <div v-if="b.lastReadAt">
            <dt>{{ t("library.lastRead") }}</dt>
            <dd>{{ fullDate(b.lastReadAt) }}</dd>
          </div>
        </dl>

        <p v-if="b.description" class="book-description">{{ b.description }}</p>
      </div>
      <div v-else-if="book.isPending.value" class="modal-body">
        <div class="empty">{{ t("common.loading") }}</div>
      </div>
      <div v-else class="modal-body">
        <div class="empty">
          <div>{{ t("library.loadError") }}</div>
          <button type="button" class="empty-retry" @click="book.refetch()">{{ t("common.retry") }}</button>
        </div>
      </div>

      <footer class="modal-foot">
        <button
          v-if="b && !dirty"
          type="button"
          class="s-btn book-details-read-btn"
          @click="openReaderNow"
        >
          <Icon name="book" :size="13" />
          {{ t("library.read") }}
        </button>
        <button
          v-if="b && !dirty"
          type="button"
          class="s-btn book-details-ai-btn"
          @click="askAiAboutBook"
        >
          <Icon name="sparkle" :size="13" />
          {{ t("highlights.askAi") }}
        </button>
        <button type="button" class="s-btn" @click="requestClose">{{ t("common.cancel") }}</button>
        <button type="button" class="s-btn primary" @click="save" :disabled="!b || !title.trim() || saving">
          {{ t("common.save") }}
        </button>
      </footer>
    </div>
    <TagPicker
      v-if="tagPick && b"
      :book-id="bookId"
      :attached="(b.tags ?? []).map((tg) => tg.id)"
      :x="tagPick.x"
      :y="tagPick.y"
      :on-close="() => (tagPick = null)"
    />
    <ConfirmDialog
      v-if="confirmClose"
      :title="t('library.unsavedTitle')"
      :message="t('library.unsavedBody')"
      :confirm-label="t('library.discard')"
      :danger="false"
      @confirm="emit('close')"
      @cancel="confirmClose = false"
    />
  </div>
</template>
