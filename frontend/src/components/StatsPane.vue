<script setup lang="ts">
// Reading Statistics & Analytics pane: local-first Bento dashboard synthesizing
// book progress, reading volume, completion distribution, monthly trend chart,
// annual reading goal ring with quick presets, interactive 12-week activity
// heatmap with day-detail inspector, format breakdown, top authors, most
// annotated books, and shelf/tag distribution directly from SQLite data.

import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useQuery } from "@tanstack/vue-query";
import * as api from "../api";
import { useUi } from "../stores/ui";
import { toast } from "../stores/toasts";
import { estimateMinutesLeft, formatFileSize } from "../lib/bookMeta";
import { tagColor } from "../lib/tagColors";
import { safeGet, safeSet } from "../lib/storage";
import type { Book, Collection, HighlightWithContext, Tag } from "../types";
import MonthlyCardModal from "./MonthlyCardModal.vue";
import Icon from "./Icon.vue";
import { copyText } from "../lib/clipboard";

const { t } = useI18n();
const ui = useUi();

const ANNUAL_GOAL_KEY = "stats.annualGoal";
const GOAL_PRESETS = [6, 12, 24, 52] as const;

function loadAnnualGoal(): number {
  const raw = safeGet(ANNUAL_GOAL_KEY);
  const n = raw ? Number(raw) : 12;
  if (!Number.isFinite(n)) return 12;
  return Math.min(365, Math.max(1, Math.round(n)));
}

const annualGoal = ref<number>(loadAnnualGoal());
function setAnnualGoal(next: number) {
  const clamped = Math.min(365, Math.max(1, Math.round(next)));
  annualGoal.value = clamped;
  safeSet(ANNUAL_GOAL_KEY, String(clamped));
}

const trendWindow = ref<6 | 12>(6);
const hoveredMonthIdx = ref<number | null>(null);
const selectedHeatDate = ref<string | null>(null);
const showMonthlyCard = ref(false);

const booksQuery = useQuery({
  queryKey: ["stats-books"],
  queryFn: () => api.listBooks({ kind: "all" }, "recent", 500, 0),
  staleTime: 30_000,
});
const highlightsQuery = useQuery({
  queryKey: ["stats-highlights"],
  queryFn: api.listAllHighlights,
  staleTime: 30_000,
});
const countsQuery = useQuery({
  queryKey: ["libraryCounts"],
  queryFn: api.libraryCounts,
  staleTime: 30_000,
});
const collectionsQuery = useQuery({
  queryKey: ["collections"],
  queryFn: api.listCollections,
  staleTime: 30_000,
});
const tagsQuery = useQuery({
  queryKey: ["tags"],
  queryFn: api.listTags,
  staleTime: 30_000,
});
const storageQuery = useQuery({
  queryKey: ["storage-stats"],
  queryFn: api.storageStats,
  staleTime: 60_000,
});

const books = computed<Book[]>(() => booksQuery.data.value ?? []);
const highlights = computed<HighlightWithContext[]>(() => highlightsQuery.data.value ?? []);
const collections = computed<Collection[]>(() => collectionsQuery.data.value ?? []);
const tags = computed<Tag[]>(() => tagsQuery.data.value ?? []);

const loading = computed(() => booksQuery.isPending.value && !booksQuery.data.value);
const isEmpty = computed(() => !loading.value && books.value.length === 0 && highlights.value.length === 0);

// ── Core KPI Metrics ──
const totalBooks = computed(() => countsQuery.data.value?.all ?? books.value.length);
const finishedCount = computed(
  () => countsQuery.data.value?.finished ?? books.value.filter((b) => b.isFinished).length,
);
const readingCount = computed(
  () => countsQuery.data.value?.reading ?? books.value.filter((b) => !b.isFinished && b.percent > 0).length,
);
const unreadCount = computed(() =>
  Math.max(0, totalBooks.value - finishedCount.value - readingCount.value),
);
const favoriteCount = computed(
  () => countsQuery.data.value?.favorite ?? books.value.filter((b) => b.isFavorite).length,
);
const completionPct = computed(() =>
  totalBooks.value > 0 ? Math.round((finishedCount.value / totalBooks.value) * 100) : 0,
);
const readingPct = computed(() =>
  totalBooks.value > 0 ? Math.round((readingCount.value / totalBooks.value) * 100) : 0,
);
const unreadPct = computed(() =>
  totalBooks.value > 0 ? Math.max(0, 100 - completionPct.value - readingPct.value) : 0,
);

const totalCharsRead = computed(() => {
  let sum = 0;
  for (const b of books.value) {
    const ratio = b.isFinished ? 1 : Math.max(0, Math.min(1, b.percent));
    sum += Math.round((b.charCount || 0) * ratio);
  }
  return sum;
});

const avgBookChars = computed(() => {
  const withChars = books.value.filter((b) => (b.charCount || 0) > 0);
  if (withChars.length === 0) return 0;
  const sum = withChars.reduce((acc, b) => acc + (b.charCount || 0), 0);
  return Math.round(sum / withChars.length);
});

const estimatedHours = computed(() => {
  const mins = Math.round(totalCharsRead.value / 300);
  if (mins < 60) return t("stats.minutesShort", { n: mins });
  const h = (mins / 60).toFixed(1).replace(/\.0$/, "");
  return t("stats.hoursShort", { n: h });
});

const remainingMinutesTotal = computed(() => {
  let mins = 0;
  for (const b of books.value) {
    if (!b.isFinished && b.percent > 0) {
      mins += estimateMinutesLeft(b.charCount, b.percent);
    }
  }
  return mins;
});

const totalHighlights = computed(() => countsQuery.data.value?.highlights ?? highlights.value.length);
const annotatedCount = computed(() => highlights.value.filter((h) => h.note.trim().length > 0).length);

function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return n.toLocaleString();
}

// ── Date Helpers ──
function parseDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw.includes("T") ? raw : raw.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d;
}

function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function monthKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function parseIsoDay(raw: string | null | undefined): string | null {
  const d = parseDate(raw);
  return d ? dayKey(d) : null;
}

// ── Annual Reading Goal Progress Ring ──
const currentYear = new Date().getFullYear();
const RING_R = 46;
const RING_C = 2 * Math.PI * RING_R;

const yearFinishedCount = computed(() => {
  let count = 0;
  for (const b of books.value) {
    if (!b.isFinished) continue;
    const d = parseDate(b.lastReadAt) ?? parseDate(b.addedAt);
    if (d && d.getFullYear() === currentYear) count += 1;
  }
  return count;
});

const goalPct = computed(() =>
  Math.min(100, Math.round((yearFinishedCount.value / Math.max(1, annualGoal.value)) * 100)),
);
const goalRemaining = computed(() => Math.max(0, annualGoal.value - yearFinishedCount.value));
const goalReached = computed(() => yearFinishedCount.value >= annualGoal.value);
const ringDashOffset = computed(() => RING_C * (1 - goalPct.value / 100));
const monthlyPaceNeeded = computed(() => {
  if (goalReached.value || goalRemaining.value <= 0) return "";
  const monthsLeft = Math.max(1, 12 - new Date().getMonth());
  return (goalRemaining.value / monthsLeft).toFixed(1).replace(/\.0$/, "");
});

const goalPaceKey = computed(() => {
  if (goalReached.value) return "stats.goalReached";
  const now = new Date();
  const startOfYear = new Date(currentYear, 0, 1);
  const elapsedDays = Math.max(1, Math.floor((now.getTime() - startOfYear.getTime()) / 86_400_000) + 1);
  const yearRatio = Math.min(1, elapsedDays / 365);
  const actualRatio = yearFinishedCount.value / Math.max(1, annualGoal.value);
  if (actualRatio >= yearRatio + 0.08) return "stats.goalPaceAhead";
  if (actualRatio + 0.08 >= yearRatio) return "stats.goalPaceOnTrack";
  return "stats.goalPaceBehind";
});

// ── Monthly Reading Trend Line Chart (6M / 12M) ──
interface MonthPoint {
  key: string;
  label: string;
  books: number;
  notes: number;
  total: number;
  x: number;
  yTotal: number;
  yNotes: number;
}

const CHART_W = 460;
const CHART_H = 148;
const PAD_L = 28;
const PAD_R = 14;
const PAD_T = 16;
const PAD_B = 24;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

const monthlyBuckets = computed(() => {
  const notesByMonth = new Map<string, number>();
  const booksByMonth = new Map<string, Set<number>>();

  for (const h of highlights.value) {
    const d = parseDate(h.createdAt);
    if (!d) continue;
    const mk = monthKey(d);
    notesByMonth.set(mk, (notesByMonth.get(mk) ?? 0) + 1);
  }
  for (const b of books.value) {
    const d1 = parseDate(b.lastReadAt);
    const d2 = parseDate(b.addedAt);
    for (const d of [d1, d2]) {
      if (!d) continue;
      const mk = monthKey(d);
      let set = booksByMonth.get(mk);
      if (!set) {
        set = new Set<number>();
        booksByMonth.set(mk, set);
      }
      set.add(b.id);
    }
  }

  const now = new Date();
  const count = trendWindow.value;
  const raw: { key: string; label: string; books: number; notes: number; total: number }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mk = monthKey(d);
    const notesCount = notesByMonth.get(mk) ?? 0;
    const booksCount = booksByMonth.get(mk)?.size ?? 0;
    const mStr = String(d.getMonth() + 1).padStart(2, "0");
    const label = d.getMonth() === 0 ? `${String(d.getFullYear()).slice(2)}/${mStr}` : mStr;
    raw.push({
      key: mk,
      label,
      books: booksCount,
      notes: notesCount,
      total: notesCount + booksCount,
    });
  }
  return raw;
});

const trendMax = computed(() => Math.max(4, ...monthlyBuckets.value.map((m) => m.total)));

const monthlyPoints = computed<MonthPoint[]>(() => {
  const list = monthlyBuckets.value;
  const max = trendMax.value;
  return list.map((m, i) => {
    const x = PAD_L + (list.length > 1 ? (i / (list.length - 1)) * PLOT_W : PLOT_W / 2);
    const yTotal = PAD_T + PLOT_H - (m.total / max) * PLOT_H;
    const yNotes = PAD_T + PLOT_H - (m.notes / max) * PLOT_H;
    return { ...m, x, yTotal, yNotes };
  });
});

function buildSmoothPath(coords: { x: number; y: number }[]): string {
  if (coords.length === 0) return "";
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

const trendLinePath = computed(() =>
  buildSmoothPath(monthlyPoints.value.map((p) => ({ x: p.x, y: p.yTotal }))),
);

const trendAreaPath = computed(() => {
  const pts = monthlyPoints.value;
  if (pts.length === 0) return "";
  const baseY = (PAD_T + PLOT_H).toFixed(1);
  return `${trendLinePath.value} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`;
});

const trendNotesPath = computed(() =>
  buildSmoothPath(monthlyPoints.value.map((p) => ({ x: p.x, y: p.yNotes }))),
);

const trendPeak = computed(() => {
  const pts = monthlyPoints.value;
  if (!pts.length) return null;
  let best = pts[0];
  for (const p of pts) {
    if (p.total > best.total) best = p;
  }
  return best.total > 0 ? best : null;
});

const activeTrendPoint = computed(() => {
  const idx = hoveredMonthIdx.value;
  if (idx == null) return null;
  return monthlyPoints.value[idx] ?? null;
});

// ── 12-Week (84-Day) Reading & Annotation Activity Heatmap ──
interface HeatCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

const activityMap = computed(() => {
  const map = new Map<string, number>();
  const bump = (k: string | null) => {
    if (!k) return;
    map.set(k, (map.get(k) ?? 0) + 1);
  };
  for (const h of highlights.value) bump(parseIsoDay(h.createdAt));
  for (const b of books.value) {
    bump(parseIsoDay(b.lastReadAt));
    bump(parseIsoDay(b.addedAt));
  }
  return map;
});

const heatmapDays = computed<HeatCell[]>(() => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cells: HeatCell[] = [];
  for (let i = 83; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const k = dayKey(d);
    const count = activityMap.value.get(k) ?? 0;
    const level: 0 | 1 | 2 | 3 | 4 =
      count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
    cells.push({ date: k, count, level });
  }
  return cells;
});

const activeDaysCount = computed(() => heatmapDays.value.filter((c) => c.count > 0).length);

const currentStreak = computed(() => {
  const days = heatmapDays.value;
  let streak = 0;
  // Allow streak to start from today or yesterday so users don't see 0 early in the day.
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].count === 0) idx -= 1;
  while (idx >= 0 && days[idx].count > 0) {
    streak += 1;
    idx -= 1;
  }
  return streak;
});

const longestStreak = computed(() => {
  let best = 0;
  let run = 0;
  for (const c of heatmapDays.value) {
    if (c.count > 0) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }
  return best;
});

// Interactive Day Detail Strip for clicked heatmap cell
const selectedDayDetail = computed(() => {
  const key = selectedHeatDate.value;
  if (!key) return null;
  const dayBooks = books.value.filter(
    (b) => parseIsoDay(b.lastReadAt) === key || parseIsoDay(b.addedAt) === key,
  );
  const dayNotes = highlights.value.filter((h) => parseIsoDay(h.createdAt) === key);
  return { date: key, books: dayBooks, notes: dayNotes };
});

function toggleHeatDay(date: string) {
  selectedHeatDate.value = selectedHeatDate.value === date ? null : date;
}

// ── Format Breakdown ──
const formatBreakdown = computed(() => {
  const counts = new Map<string, number>();
  for (const b of books.value) {
    const fmt = b.format.toUpperCase();
    counts.set(fmt, (counts.get(fmt) ?? 0) + 1);
  }
  const total = Math.max(1, books.value.length);
  return Array.from(counts.entries())
    .map(([format, count]) => ({
      format,
      count,
      pct: Math.round((count / total) * 100),
    }))
    .sort((a, b) => b.count - a.count);
});

// ── Top Authors Leaderboard ──
const topAuthors = computed(() => {
  const map = new Map<string, { author: string; count: number; finished: number }>();
  for (const b of books.value) {
    const name = (b.author ?? "").trim();
    if (!name) continue;
    const prev = map.get(name);
    if (prev) {
      prev.count += 1;
      if (b.isFinished) prev.finished += 1;
    } else {
      map.set(name, { author: name, count: 1, finished: b.isFinished ? 1 : 0 });
    }
  }
  const list = Array.from(map.values())
    .sort((a, b) => b.count - a.count || b.finished - a.finished)
    .slice(0, 5);
  const max = list[0]?.count || 1;
  return list.map((a) => ({ ...a, ratio: Math.round((a.count / max) * 100) }));
});

function filterByAuthor(author: string) {
  ui.select({ kind: "all" }, t("smart.all"));
  ui.setFilterText(author);
}

// ── Active Reads Progress Tracker ──
const activeReads = computed(() =>
  books.value
    .filter((b) => !b.isFinished && b.percent > 0)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 6)
    .map((b) => ({
      ...b,
      pct: Math.round(b.percent * 100),
      minsLeft: estimateMinutesLeft(b.charCount, b.percent),
    })),
);

// ── Day-of-Week Reading Rhythm (Mon–Sun) ──
const WEEKDAY_KEYS = [
  "stats.weekdayMon",
  "stats.weekdayTue",
  "stats.weekdayWed",
  "stats.weekdayThu",
  "stats.weekdayFri",
  "stats.weekdaySat",
  "stats.weekdaySun",
] as const;

const weekdayRhythm = computed(() => {
  const counts = [0, 0, 0, 0, 0, 0, 0]; // 0 = Mon .. 6 = Sun
  const bump = (raw: string | null | undefined) => {
    const d = parseDate(raw);
    if (!d) return;
    const idx = (d.getDay() + 6) % 7;
    counts[idx] += 1;
  };
  for (const h of highlights.value) bump(h.createdAt);
  for (const b of books.value) {
    bump(b.lastReadAt);
    bump(b.addedAt);
  }
  const max = Math.max(1, ...counts);
  const hasAny = counts.some((c) => c > 0);
  return counts.map((count, i) => ({
    key: WEEKDAY_KEYS[i],
    label: t(WEEKDAY_KEYS[i]),
    count,
    pct: hasAny ? Math.max(count > 0 ? 12 : 4, Math.round((count / max) * 100)) : 4,
    isPeak: hasAny && count === max,
  }));
});

const peakWeekday = computed(() => weekdayRhythm.value.find((d) => d.isPeak) ?? null);

// ── Longest Reads (Top 5 by volume) ──
const longestBooks = computed(() => {
  const list = books.value
    .filter((b) => (b.charCount || 0) > 0)
    .sort((a, b) => (b.charCount || 0) - (a.charCount || 0))
    .slice(0, 5);
  const max = list[0]?.charCount || 1;
  return list.map((b) => {
    const mins = Math.max(1, Math.round((b.charCount || 0) / 300));
    const est = mins < 60
      ? t("stats.minutesShort", { n: mins })
      : t("stats.hoursShort", { n: (mins / 60).toFixed(1).replace(/\.0$/, "") });
    return {
      id: b.id,
      title: b.title,
      chars: formatCompactNumber(b.charCount || 0),
      est,
      ratio: Math.round(((b.charCount || 0) / max) * 100),
      isFinished: b.isFinished,
    };
  });
});

// ── Reading Achievements (inspired by Shiguang Reader) ──
const achievements = computed(() => [
  { id: "first", icon: "book" as const, labelKey: "stats.achFirst", descKey: "stats.achFirstDesc", unlocked: totalBooks.value >= 1 },
  { id: "shelf", icon: "books" as const, labelKey: "stats.achShelf", descKey: "stats.achShelfDesc", unlocked: totalBooks.value >= 5 },
  { id: "finisher", icon: "check-all" as const, labelKey: "stats.achFinisher", descKey: "stats.achFinisherDesc", unlocked: finishedCount.value >= 3 },
  { id: "notes", icon: "highlighter" as const, labelKey: "stats.achNotes", descKey: "stats.achNotesDesc", unlocked: totalHighlights.value >= 5 },
  { id: "streak", icon: "sparkle" as const, labelKey: "stats.achStreak", descKey: "stats.achStreakDesc", unlocked: longestStreak.value >= 3 },
  { id: "curator", icon: "folder" as const, labelKey: "stats.achCurator", descKey: "stats.achCuratorDesc", unlocked: collections.value.length + tags.value.length >= 1 },
]);
const unlockedAchievements = computed(() => achievements.value.filter((a) => a.unlocked).length);

// ── Dynamic Reading Archetype / Persona ──
const readingPersona = computed(() => {
  if (totalHighlights.value >= 5 && totalHighlights.value >= totalBooks.value) {
    return { key: "annotator", icon: "highlighter" as const, titleKey: "stats.personaAnnotator", descKey: "stats.personaAnnotatorDesc" };
  }
  if (finishedCount.value >= 2 && completionPct.value >= 50) {
    return { key: "finisher", icon: "check-all" as const, titleKey: "stats.personaFinisher", descKey: "stats.personaFinisherDesc" };
  }
  if (longestStreak.value >= 3) {
    return { key: "streaker", icon: "sparkle" as const, titleKey: "stats.personaStreaker", descKey: "stats.personaStreakerDesc" };
  }
  if (totalBooks.value >= 5) {
    return { key: "collector", icon: "books" as const, titleKey: "stats.personaCollector", descKey: "stats.personaCollectorDesc" };
  }
  return { key: "explorer", icon: "book" as const, titleKey: "stats.personaExplorer", descKey: "stats.personaExplorerDesc" };
});

// ── Recently Finished Milestones ──
const recentFinished = computed(() =>
  books.value
    .filter((b) => b.isFinished)
    .map((b) => {
      const d = parseDate(b.lastReadAt) ?? parseDate(b.addedAt);
      return {
        id: b.id,
        title: b.title,
        author: b.author || t("library.unknownAuthor"),
        finishedDate: d ? dayKey(d) : "",
        ts: d ? d.getTime() : 0,
      };
    })
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 5),
);

// ── Most Annotated Books ──
const topAnnotatedBooks = computed(() => {
  const map = new Map<number, { bookId: number; title: string; count: number; notes: number }>();
  for (const h of highlights.value) {
    const prev = map.get(h.bookId);
    if (prev) {
      prev.count += 1;
      if (h.note.trim()) prev.notes += 1;
    } else {
      map.set(h.bookId, {
        bookId: h.bookId,
        title: h.bookTitle,
        count: 1,
        notes: h.note.trim() ? 1 : 0,
      });
    }
  }
  const rows = Array.from(map.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const max = rows[0]?.count || 1;
  return rows.map((r) => ({ ...r, ratio: Math.round((r.count / max) * 100) }));
});

const avgNotesPerAnnotatedBook = computed(() => {
  const bookIds = new Set(highlights.value.map((h) => h.bookId));
  if (bookIds.size === 0) return "";
  return (highlights.value.length / bookIds.size).toFixed(1).replace(/\.0$/, "");
});

const storageLabel = computed(() => {
  const st = storageQuery.data.value;
  if (!st) return "";
  return `${formatFileSize(st.dbBytes)} · ${t("settings.advanced.dbUsageDesc", { books: st.bookCount, chapters: st.chapterCount })}`;
});

// ── Actions ──
async function copyStatsReport() {
  const lines = [
    `# ${t("stats.title")} — Hiread`,
    "",
    `- ${t("stats.kpiBooks")}: ${totalBooks.value} (${finishedCount.value} ${t("smart.finished")}, ${readingCount.value} ${t("smart.reading")}, ${unreadCount.value} ${t("library.unread")} · ${completionPct.value}%)`,
    `- ${t("stats.goalTitle", { year: currentYear })}: ${yearFinishedCount.value} / ${annualGoal.value} (${goalPct.value}%)`,
    `- ${t("stats.kpiCharsRead")}: ${totalCharsRead.value.toLocaleString()} (${estimatedHours.value})`,
    `- ${t("stats.kpiNotes")}: ${totalHighlights.value} (${annotatedCount.value} ${t("stats.annotated")})`,
    `- ${t("stats.heatmapTitle")}: ${activeDaysCount.value} ${t("stats.activeDaysUnit")} · ${t("stats.streak", { n: currentStreak.value })} · ${t("stats.longestStreak", { n: longestStreak.value })}`,
  ];
  if (formatBreakdown.value.length) {
    lines.push("", `## ${t("stats.formatBreakdown")}`);
    for (const f of formatBreakdown.value) {
      lines.push(`- ${f.format}: ${f.count} (${f.pct}%)`);
    }
  }
  if (topAuthors.value.length) {
    lines.push("", `## ${t("stats.topAuthors")}`);
    for (const a of topAuthors.value) {
      lines.push(`- ${a.author}: ${a.count}`);
    }
  }
  if (topAnnotatedBooks.value.length) {
    lines.push("", `## ${t("stats.topAnnotated")}`);
    for (const b of topAnnotatedBooks.value) {
      lines.push(`- ${b.title}: ${b.count}`);
    }
  }
  try {
    if (!(await copyText(lines.join("\n")))) { throw new Error("copy"); }
    toast.show(t("stats.reportCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

async function copyJsonSnapshot() {
  const payload = {
    exportedAt: new Date().toISOString(),
    summary: {
      totalBooks: totalBooks.value,
      finished: finishedCount.value,
      reading: readingCount.value,
      unread: unreadCount.value,
      favorites: favoriteCount.value,
      totalCharsRead: totalCharsRead.value,
      totalHighlights: totalHighlights.value,
      annotatedNotes: annotatedCount.value,
      activeDays12w: activeDaysCount.value,
      currentStreak: currentStreak.value,
      longestStreak: longestStreak.value,
    },
    annualGoal: {
      year: currentYear,
      target: annualGoal.value,
      completed: yearFinishedCount.value,
      percent: goalPct.value,
    },
    formats: formatBreakdown.value,
    topAuthors: topAuthors.value,
    weekdayRhythm: weekdayRhythm.value.map(({ label, count }) => ({ label, count })),
    recentFinished: recentFinished.value.map(({ id, title, author, finishedDate }) => ({
      id,
      title,
      author,
      finishedDate,
    })),
  };
  try {
    if (!(await copyText(JSON.stringify(payload, null, 2)))) { throw new Error("copy"); }
    toast.show(t("stats.jsonCopied"));
  } catch {
    toast.error(t("common.copyFailed"));
  }
}

function askAiReview() {
  const topBooks = activeReads.value.slice(0, 3).map((b) => `${b.title} (${b.pct}%)`).join(", ");
  const prompt = t("stats.aiReviewPrompt", {
    total: totalBooks.value,
    finished: finishedCount.value,
    reading: readingCount.value,
    notes: totalHighlights.value,
    activeDays: activeDaysCount.value,
    books: topBooks || "—",
  });
  ui.requestAi(prompt, "ask");
}
</script>

<template>
  <section class="list stats-pane" role="region" aria-labelledby="stats-pane-title">
    <header class="list-header">
      <div class="list-header-top">
        <div class="list-title-group">
          <span class="list-eyebrow">{{ t("stats.eyebrow") }}</span>
          <h1 class="list-title" id="stats-pane-title">{{ t("stats.title") }}</h1>
        </div>
        <div class="list-meta">
          <button
            type="button"
            class="list-meta-btn"
            :disabled="isEmpty"
            @click="copyStatsReport"
          >
            <Icon name="copy" :size="12" />
            {{ t("stats.copyReport") }}
          </button>
          <button
            type="button"
            class="list-meta-btn stats-ai-btn"
            :disabled="isEmpty"
            @click="askAiReview"
          >
            <Icon name="sparkle" :size="12" />
            {{ t("stats.aiReview") }}
          </button>
        </div>
      </div>
    </header>

    <div class="list-scroll stats-scroll">
      <div v-if="loading" class="stats-loading" aria-hidden="true">
        <div class="stats-kpi-grid">
          <div v-for="i in 4" :key="i" class="stats-card">
            <div class="sk-line" style="width: 45%; height: 10px" />
            <div class="sk-line" style="width: 60%; height: 24px; margin-top: 8px" />
          </div>
        </div>
      </div>

      <div v-else-if="isEmpty" class="empty hl-empty-state">
        <div class="glyph"><Icon name="chart" :size="22" /></div>
        <div class="hl-empty-title">{{ t("stats.empty") }}</div>
        <div class="hl-empty-hint">{{ t("stats.emptyHint") }}</div>
        <button
          type="button"
          class="empty-retry primary"
          @click="ui.select({ kind: 'all' }, t('smart.all'))"
        >
          <Icon name="books" :size="13" />
          {{ t("highlights.goToLibrary") }}
        </button>
      </div>

      <div v-else class="stats-body">
        <!-- Reading Archetype Insight Banner -->
        <section class="stats-card stats-persona-card">
          <div class="stats-persona-ico" aria-hidden="true">
            <Icon :name="readingPersona.icon" :size="18" />
          </div>
          <div class="stats-persona-copy">
            <span class="stats-card-label">{{ t("stats.personaEyebrow") }}</span>
            <h2 class="stats-persona-title">{{ t(readingPersona.titleKey) }}</h2>
            <p class="stats-persona-desc">{{ t(readingPersona.descKey) }}</p>
          </div>
          <div class="stats-persona-pills">
            <span class="stats-kpi-pill accent">{{ estimatedHours }}</span>
            <span class="stats-kpi-pill">{{ unlockedAchievements }} / {{ achievements.length }}</span>
          </div>
        </section>

        <!-- 4-Card Bento KPI Strip -->
        <div class="stats-kpi-grid">
          <button
            type="button"
            class="stats-card stats-kpi-card clickable"
            @click="ui.select({ kind: 'finished' }, t('smart.finished'))"
          >
            <span class="stats-card-label">{{ t("stats.kpiBooks") }}</span>
            <div class="stats-kpi-row">
              <strong class="stats-kpi-num">{{ totalBooks }}</strong>
              <span class="stats-kpi-pill accent">{{ completionPct }}%</span>
            </div>
            <div class="stats-mini-bar" aria-hidden="true">
              <div class="stats-mini-bar-fill" :style="{ width: `${completionPct}%` }" />
            </div>
            <span class="stats-kpi-sub">
              {{ t("stats.finishedAndFav", { finished: finishedCount, fav: favoriteCount }) }}
            </span>
          </button>

          <button
            type="button"
            class="stats-card stats-kpi-card clickable"
            @click="ui.select({ kind: 'reading' }, t('smart.reading'))"
          >
            <span class="stats-card-label">{{ t("stats.kpiReading") }}</span>
            <div class="stats-kpi-row">
              <strong class="stats-kpi-num">{{ readingCount }}</strong>
            </div>
            <span class="stats-kpi-sub">
              {{
                remainingMinutesTotal > 0
                  ? t("library.minutesLeft", { n: remainingMinutesTotal })
                  : t("stats.noActiveReads")
              }}
            </span>
          </button>

          <div class="stats-card stats-kpi-card">
            <span class="stats-card-label">{{ t("stats.kpiCharsRead") }}</span>
            <div class="stats-kpi-row">
              <strong class="stats-kpi-num">{{ formatCompactNumber(totalCharsRead) }}</strong>
              <span class="stats-kpi-pill">{{ estimatedHours }}</span>
            </div>
            <span class="stats-kpi-sub">
              {{ avgBookChars > 0 ? t("stats.avgBookVolume", { n: formatCompactNumber(avgBookChars) }) : t("stats.estimatedVolume") }}
            </span>
          </div>

          <button
            type="button"
            class="stats-card stats-kpi-card clickable"
            @click="ui.showHighlights()"
          >
            <span class="stats-card-label">{{ t("stats.kpiNotes") }}</span>
            <div class="stats-kpi-row">
              <strong class="stats-kpi-num">{{ totalHighlights }}</strong>
              <span v-if="annotatedCount > 0" class="stats-kpi-pill">
                {{ t("highlights.bentoWithNotes", { n: annotatedCount }) }}
              </span>
            </div>
            <span class="stats-kpi-sub">{{ t("stats.openHighlightsHint") }}</span>
          </button>
        </div>

        <!-- Library Completion Status Stacked Distribution -->
        <section v-if="totalBooks > 0" class="stats-card stats-completion-card">
          <div class="stats-section-head">
            <h2 class="stats-section-title">{{ t("stats.completionTitle") }}</h2>
            <div class="stats-comp-legend">
              <button
                type="button"
                class="stats-comp-pill"
                @click="ui.select({ kind: 'finished' }, t('smart.finished'))"
              >
                <i class="stats-comp-dot finished" />
                {{ t("smart.finished") }} {{ finishedCount }} ({{ completionPct }}%)
              </button>
              <button
                type="button"
                class="stats-comp-pill"
                @click="ui.select({ kind: 'reading' }, t('smart.reading'))"
              >
                <i class="stats-comp-dot reading" />
                {{ t("smart.reading") }} {{ readingCount }} ({{ readingPct }}%)
              </button>
              <button
                type="button"
                class="stats-comp-pill"
                @click="ui.select({ kind: 'all' }, t('smart.all'))"
              >
                <i class="stats-comp-dot unread" />
                {{ t("library.unread") }} {{ unreadCount }} ({{ unreadPct }}%)
              </button>
            </div>
          </div>
          <div class="stats-comp-bar" role="img" :aria-label="t('stats.completionTitle')">
            <div
              v-if="completionPct > 0"
              class="stats-comp-seg finished"
              :style="{ width: `${completionPct}%` }"
            />
            <div
              v-if="readingPct > 0"
              class="stats-comp-seg reading"
              :style="{ width: `${readingPct}%` }"
            />
            <div
              v-if="unreadPct > 0"
              class="stats-comp-seg unread"
              :style="{ width: `${unreadPct}%` }"
            />
          </div>
        </section>

        <!-- Monthly Reading Trend Line Chart + Annual Reading Goal Ring -->
        <div class="stats-charts-row">
          <section class="stats-card stats-trend-card">
            <div class="stats-section-head">
              <div>
                <h2 class="stats-section-title">{{ t("stats.trendTitle") }}</h2>
                <p class="stats-section-sub">
                  <template v-if="activeTrendPoint">
                    {{
                      t("stats.trendPointDetail", {
                        month: activeTrendPoint.key,
                        books: activeTrendPoint.books,
                        notes: activeTrendPoint.notes,
                      })
                    }}
                  </template>
                  <template v-else-if="trendPeak">
                    {{ t("stats.trendPeak", { month: trendPeak.key, n: trendPeak.total }) }}
                  </template>
                  <template v-else>
                    {{ t("stats.trendSub") }}
                  </template>
                </p>
              </div>
              <div class="stats-trend-controls">
                <button
                  type="button"
                  class="stats-monthly-btn"
                  @click="showMonthlyCard = true"
                >
                  <Icon name="sparkle" :size="11" />
                  {{ t("cards.monthlyBtn") }}
                </button>
                <div class="stats-seg" role="group" :aria-label="t('stats.trendTitle')">
                  <button
                    type="button"
                    class="stats-seg-btn"
                    :class="{ active: trendWindow === 6 }"
                    @click="trendWindow = 6; hoveredMonthIdx = null"
                  >
                    {{ t("stats.trendRange6") }}
                  </button>
                  <button
                    type="button"
                    class="stats-seg-btn"
                    :class="{ active: trendWindow === 12 }"
                    @click="trendWindow = 12; hoveredMonthIdx = null"
                  >
                    {{ t("stats.trendRange12") }}
                  </button>
                </div>
              </div>
            </div>

            <div class="stats-trend-svg-wrap">
              <svg
                class="stats-trend-svg"
                :viewBox="`0 0 ${CHART_W} ${CHART_H}`"
                role="img"
                :aria-label="t('stats.trendTitle')"
              >
                <defs>
                  <linearGradient id="stats-trend-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28" />
                    <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.01" />
                  </linearGradient>
                </defs>

                <!-- Horizontal grid lines -->
                <line :x1="PAD_L" :y1="PAD_T" :x2="CHART_W - PAD_R" :y2="PAD_T" class="stats-trend-grid" />
                <line :x1="PAD_L" :y1="PAD_T + PLOT_H / 2" :x2="CHART_W - PAD_R" :y2="PAD_T + PLOT_H / 2" class="stats-trend-grid" />
                <line :x1="PAD_L" :y1="PAD_T + PLOT_H" :x2="CHART_W - PAD_R" :y2="PAD_T + PLOT_H" class="stats-trend-grid base" />

                <!-- Y-axis ticks -->
                <text :x="PAD_L - 6" :y="PAD_T + 3" class="stats-trend-ylabel">{{ trendMax }}</text>
                <text :x="PAD_L - 6" :y="PAD_T + PLOT_H / 2 + 3" class="stats-trend-ylabel">
                  {{ Math.round(trendMax / 2) }}
                </text>
                <text :x="PAD_L - 6" :y="PAD_T + PLOT_H + 3" class="stats-trend-ylabel">0</text>

                <!-- Area + main total curve + notes dashed curve -->
                <path :d="trendAreaPath" class="stats-trend-area" />
                <path :d="trendNotesPath" class="stats-trend-notes-line" />
                <path :d="trendLinePath" class="stats-trend-line" />

                <!-- Interactive month points + x-axis labels -->
                <g
                  v-for="(pt, idx) in monthlyPoints"
                  :key="pt.key"
                  class="stats-trend-point-group"
                  :class="{ hovered: hoveredMonthIdx === idx, peak: trendPeak?.key === pt.key }"
                  tabindex="0"
                  @mouseenter="hoveredMonthIdx = idx"
                  @mouseleave="hoveredMonthIdx = null"
                  @focus="hoveredMonthIdx = idx"
                  @blur="hoveredMonthIdx = null"
                >
                  <title>
                    {{
                      t("stats.trendPointDetail", {
                        month: pt.key,
                        books: pt.books,
                        notes: pt.notes,
                      })
                    }}
                  </title>
                  <circle :cx="pt.x" :cy="pt.yTotal" r="12" class="stats-trend-hit" />
                  <circle
                    :cx="pt.x"
                    :cy="pt.yTotal"
                    :r="hoveredMonthIdx === idx ? 4.5 : trendPeak?.key === pt.key ? 4 : 3"
                    class="stats-trend-dot"
                  />
                  <text :x="pt.x" :y="CHART_H - 6" class="stats-trend-xlabel">{{ pt.label }}</text>
                </g>
              </svg>
            </div>

            <div class="stats-trend-legend" aria-hidden="true">
              <span class="stats-trend-leg-item">
                <i class="stats-leg-swatch solid" />
                {{ t("stats.trendLegendTotal") }}
              </span>
              <span class="stats-trend-leg-item">
                <i class="stats-leg-swatch dashed" />
                {{ t("stats.trendLegendNotes") }}
              </span>
            </div>
          </section>

          <!-- Annual Reading Goal Progress Ring -->
          <section class="stats-card stats-goal-card">
            <div class="stats-section-head">
              <div>
                <h2 class="stats-section-title">{{ t("stats.goalTitle", { year: currentYear }) }}</h2>
                <p class="stats-section-sub">{{ t("stats.goalSub") }}</p>
              </div>
              <span class="stats-kpi-pill" :class="{ accent: goalReached }">
                {{ t(goalPaceKey) }}
              </span>
            </div>

            <div class="stats-goal-ring-wrap">
              <svg class="stats-goal-svg" viewBox="0 0 120 120" role="img" :aria-label="`${goalPct}%`">
                <circle class="stats-goal-track" cx="60" cy="60" :r="RING_R" />
                <circle
                  class="stats-goal-progress"
                  :class="{ reached: goalReached }"
                  cx="60"
                  cy="60"
                  :r="RING_R"
                  :stroke-dasharray="RING_C"
                  :stroke-dashoffset="ringDashOffset"
                />
              </svg>
              <div class="stats-goal-center">
                <div class="stats-goal-frac">
                  <strong>{{ yearFinishedCount }}</strong>
                  <span>/ {{ annualGoal }}</span>
                </div>
                <div class="stats-goal-pct">{{ goalPct }}%</div>
              </div>
            </div>

            <div class="stats-goal-presets" role="group" :aria-label="t('stats.goalTargetLabel')">
              <button
                v-for="p in GOAL_PRESETS"
                :key="p"
                type="button"
                class="stats-goal-preset"
                :class="{ active: annualGoal === p }"
                @click="setAnnualGoal(p)"
              >
                {{ t("stats.goalUnit", { n: p }) }}
              </button>
            </div>

            <div class="stats-goal-foot">
              <span class="stats-goal-rem">
                {{
                  goalReached
                    ? t("stats.goalReached")
                    : t("stats.goalRemaining", { n: goalRemaining })
                }}
                <template v-if="!goalReached && monthlyPaceNeeded">
                  · {{ t("stats.goalMonthlyPace", { n: monthlyPaceNeeded }) }}
                </template>
              </span>
              <div class="stats-goal-stepper">
                <span class="stats-goal-stepper-lbl">{{ t("stats.goalTargetLabel") }}</span>
                <button
                  type="button"
                  class="stats-goal-step-btn"
                  :disabled="annualGoal <= 1"
                  :aria-label="t('stats.goalDecrease')"
                  @click="setAnnualGoal(annualGoal - 1)"
                >
                  −
                </button>
                <span class="stats-goal-stepper-val">{{ t("stats.goalUnit", { n: annualGoal }) }}</span>
                <button
                  type="button"
                  class="stats-goal-step-btn"
                  :disabled="annualGoal >= 365"
                  :aria-label="t('stats.goalIncrease')"
                  @click="setAnnualGoal(annualGoal + 1)"
                >
                  +
                </button>
              </div>
            </div>
            <p class="stats-goal-motto">{{ t("stats.readingMotto") }}</p>
          </section>
        </div>

        <!-- 12-Week Activity Heatmap -->
        <section class="stats-card stats-heatmap-card">
          <div class="stats-section-head">
            <div>
              <h2 class="stats-section-title">{{ t("stats.heatmapTitle") }}</h2>
              <p class="stats-section-sub">{{ t("stats.heatmapSub") }}</p>
            </div>
            <div class="stats-heatmap-badges">
              <span class="stats-kpi-pill">{{ t("stats.activeDays", { n: activeDaysCount }) }}</span>
              <span class="stats-kpi-pill accent">{{ t("stats.streak", { n: currentStreak }) }}</span>
              <span class="stats-kpi-pill">{{ t("stats.longestStreak", { n: longestStreak }) }}</span>
            </div>
          </div>

          <div class="stats-heatmap-wrap">
            <div class="stats-heatmap-weekdays" aria-hidden="true">
              <span>{{ t("stats.weekdayMon") }}</span>
              <span />
              <span>{{ t("stats.weekdayWed") }}</span>
              <span />
              <span>{{ t("stats.weekdayFri") }}</span>
              <span />
              <span />
            </div>
            <div class="stats-heatmap-grid" role="img" :aria-label="t('stats.heatmapTitle')">
              <button
                v-for="cell in heatmapDays"
                :key="cell.date"
                type="button"
                class="stats-heat-cell"
                :class="{ selected: selectedHeatDate === cell.date }"
                :data-level="cell.level"
                :title="`${cell.date} · ${t('stats.activityCount', { n: cell.count })}`"
                :aria-label="`${cell.date} · ${t('stats.activityCount', { n: cell.count })}`"
                @click="toggleHeatDay(cell.date)"
              />
            </div>
          </div>

          <div v-if="selectedDayDetail" class="stats-day-detail">
            <div class="stats-day-detail-head">
              <span class="stats-day-detail-date">{{ selectedDayDetail.date }}</span>
              <span class="stats-day-detail-meta">
                {{
                  t("stats.dayDetailSummary", {
                    books: selectedDayDetail.books.length,
                    notes: selectedDayDetail.notes.length,
                  })
                }}
              </span>
              <button
                type="button"
                class="stats-day-detail-close"
                :aria-label="t('common.close')"
                @click="selectedHeatDate = null"
              >
                <Icon name="x" :size="11" />
              </button>
            </div>
            <div v-if="selectedDayDetail.books.length || selectedDayDetail.notes.length" class="stats-day-detail-chips">
              <button
                v-for="bk in selectedDayDetail.books"
                :key="`db-${bk.id}`"
                type="button"
                class="stats-nav-chip"
                @click="ui.openBook(bk.id)"
              >
                <Icon name="book" :size="11" />
                <span>{{ bk.title }}</span>
              </button>
              <button
                v-if="selectedDayDetail.notes.length"
                type="button"
                class="stats-nav-chip accent"
                @click="ui.showHighlights()"
              >
                <Icon name="highlighter" :size="11" />
                <span>{{ t("library.pulseHighlights", { n: selectedDayDetail.notes.length }) }}</span>
              </button>
            </div>
            <div v-else class="stats-empty-inline">{{ t("stats.dayDetailEmpty") }}</div>
          </div>

          <div class="stats-heatmap-legend" aria-hidden="true">
            <span>{{ t("stats.less") }}</span>
            <span class="stats-heat-cell" data-level="0" />
            <span class="stats-heat-cell" data-level="1" />
            <span class="stats-heat-cell" data-level="2" />
            <span class="stats-heat-cell" data-level="3" />
            <span class="stats-heat-cell" data-level="4" />
            <span>{{ t("stats.more") }}</span>
          </div>
        </section>

        <!-- Two-Column Bento Breakdown -->
        <div class="stats-two-col">
          <!-- In-Progress Reads -->
          <section class="stats-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.activeReadsTitle") }}</h2>
              <span class="stats-section-count">{{ activeReads.length }}</span>
            </div>
            <div v-if="activeReads.length" class="stats-rank-list">
              <button
                v-for="b in activeReads"
                :key="b.id"
                type="button"
                class="stats-rank-row"
                @click="ui.openBook(b.id)"
              >
                <div class="stats-rank-top">
                  <span class="stats-rank-title">{{ b.title }}</span>
                  <span class="stats-rank-val">{{ b.pct }}%</span>
                </div>
                <div class="stats-rank-bar">
                  <div class="stats-rank-bar-fill" :style="{ width: `${b.pct}%` }" />
                </div>
              </button>
            </div>
            <div v-else class="stats-empty-inline">{{ t("stats.noActiveReads") }}</div>
          </section>

          <!-- Format Breakdown -->
          <section class="stats-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.formatBreakdown") }}</h2>
              <span class="stats-section-count">{{ formatBreakdown.length }}</span>
            </div>
            <div v-if="formatBreakdown.length" class="stats-rank-list">
              <div v-for="f in formatBreakdown" :key="f.format" class="stats-rank-row static">
                <div class="stats-rank-top">
                  <span class="stats-rank-title stats-mono">{{ f.format }}</span>
                  <span class="stats-rank-val">{{ f.count }} · {{ f.pct }}%</span>
                </div>
                <div class="stats-rank-bar">
                  <div class="stats-rank-bar-fill secondary" :style="{ width: `${f.pct}%` }" />
                </div>
              </div>
            </div>
          </section>

          <!-- Top Authors Leaderboard -->
          <section v-if="topAuthors.length" class="stats-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.topAuthors") }}</h2>
              <span class="stats-section-count">{{ topAuthors.length }}</span>
            </div>
            <div class="stats-rank-list">
              <button
                v-for="a in topAuthors"
                :key="a.author"
                type="button"
                class="stats-rank-row"
                @click="filterByAuthor(a.author)"
              >
                <div class="stats-rank-top">
                  <span class="stats-rank-title">{{ a.author }}</span>
                  <span class="stats-rank-val">{{ t("stats.goalUnit", { n: a.count }) }}</span>
                </div>
                <div class="stats-rank-bar">
                  <div class="stats-rank-bar-fill secondary" :style="{ width: `${a.ratio}%` }" />
                </div>
              </button>
            </div>
          </section>

          <!-- Most Annotated Books -->
          <section class="stats-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.topAnnotated") }}</h2>
              <span v-if="avgNotesPerAnnotatedBook" class="stats-kpi-pill">
                {{ t("stats.avgNotesPerBook", { n: avgNotesPerAnnotatedBook }) }}
              </span>
              <span v-else class="stats-section-count">{{ topAnnotatedBooks.length }}</span>
            </div>
            <div v-if="topAnnotatedBooks.length" class="stats-rank-list">
              <button
                v-for="item in topAnnotatedBooks"
                :key="item.bookId"
                type="button"
                class="stats-rank-row"
                @click="ui.openBook(item.bookId)"
              >
                <div class="stats-rank-top">
                  <span class="stats-rank-title">{{ item.title }}</span>
                  <span class="stats-rank-val">{{ item.count }}</span>
                </div>
                <div class="stats-rank-bar">
                  <div class="stats-rank-bar-fill" :style="{ width: `${item.ratio}%` }" />
                </div>
              </button>
            </div>
            <div v-else class="stats-empty-inline">{{ t("highlights.empty") }}</div>
          </section>

          <!-- Day-of-Week Reading Rhythm -->
          <section class="stats-card stats-weekday-card">
            <div class="stats-section-head">
              <div>
                <h2 class="stats-section-title">{{ t("stats.weekdayRhythmTitle") }}</h2>
                <p class="stats-section-sub">{{ t("stats.weekdayRhythmSub") }}</p>
              </div>
              <span v-if="peakWeekday" class="stats-kpi-pill accent">
                {{ t("stats.weekdayPeak", { day: peakWeekday.label }) }}
              </span>
            </div>
            <div class="stats-weekday-bars" role="img" :aria-label="t('stats.weekdayRhythmTitle')">
              <div
                v-for="d in weekdayRhythm"
                :key="d.key"
                class="stats-weekday-col"
                :class="{ peak: d.isPeak }"
                :title="`${d.label}: ${d.count}`"
              >
                <span class="stats-weekday-count">{{ d.count }}</span>
                <div class="stats-weekday-track">
                  <div class="stats-weekday-fill" :style="{ height: `${d.pct}%` }" />
                </div>
                <span class="stats-weekday-lbl">{{ d.label }}</span>
              </div>
            </div>
          </section>

          <!-- Recently Finished Milestones -->
          <section class="stats-card stats-milestones-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.recentFinishedTitle") }}</h2>
              <span class="stats-section-count">{{ recentFinished.length }}</span>
            </div>
            <div v-if="recentFinished.length" class="stats-milestone-list">
              <button
                v-for="item in recentFinished"
                :key="item.id"
                type="button"
                class="stats-milestone-row"
                @click="ui.openBook(item.id)"
              >
                <span class="stats-milestone-check" aria-hidden="true">
                  <Icon name="check" :size="11" />
                </span>
                <span class="stats-milestone-main">
                  <span class="stats-milestone-title">{{ item.title }}</span>
                  <span class="stats-milestone-author">{{ item.author }}</span>
                </span>
                <span v-if="item.finishedDate" class="stats-milestone-date">{{ item.finishedDate }}</span>
              </button>
            </div>
            <div v-else class="stats-empty-inline">{{ t("stats.noFinishedYet") }}</div>
          </section>

          <!-- Longest Books by Volume -->
          <section v-if="longestBooks.length" class="stats-card stats-longest-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.longestBooksTitle") }}</h2>
              <span class="stats-section-count">{{ longestBooks.length }}</span>
            </div>
            <div class="stats-rank-list">
              <button
                v-for="item in longestBooks"
                :key="item.id"
                type="button"
                class="stats-rank-row"
                @click="ui.openBook(item.id)"
              >
                <div class="stats-rank-top">
                  <span class="stats-rank-title">
                    {{ item.title }}
                  </span>
                  <span class="stats-rank-val">{{ item.chars }} · {{ item.est }}</span>
                </div>
                <div class="stats-rank-bar">
                  <div class="stats-rank-bar-fill secondary" :style="{ width: `${item.ratio}%` }" />
                </div>
              </button>
            </div>
          </section>

          <!-- Reading Achievements -->
          <section class="stats-card stats-achievements-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.achievementsTitle") }}</h2>
              <span class="stats-kpi-pill accent">{{ unlockedAchievements }} / {{ achievements.length }}</span>
            </div>
            <div class="stats-ach-grid">
              <div
                v-for="ach in achievements"
                :key="ach.id"
                class="stats-ach-badge"
                :class="{ unlocked: ach.unlocked }"
                :title="t(ach.descKey)"
              >
                <span class="stats-ach-ico">
                  <Icon :name="ach.icon" :size="13" />
                </span>
                <span class="stats-ach-info">
                  <span class="stats-ach-name">{{ t(ach.labelKey) }}</span>
                  <span class="stats-ach-desc">{{ t(ach.descKey) }}</span>
                </span>
              </div>
            </div>
          </section>

          <!-- Shelves & Tags Overview -->
          <section class="stats-card stats-shelves-card">
            <div class="stats-section-head">
              <h2 class="stats-section-title">{{ t("stats.shelvesAndTags") }}</h2>
              <span class="stats-section-count">{{ collections.length + tags.length }}</span>
            </div>
            <div v-if="collections.length || tags.length" class="stats-chip-cloud">
              <button
                v-for="c in collections"
                :key="`c-${c.id}`"
                type="button"
                class="stats-nav-chip"
                @click="ui.select({ kind: 'collection', value: c.id }, c.name)"
              >
                <Icon name="folder" :size="11" />
                <span>{{ c.name }}</span>
                <span class="stats-nav-chip-count">{{ c.bookCount }}</span>
              </button>
              <button
                v-for="tg in tags"
                :key="`t-${tg.id}`"
                type="button"
                class="stats-nav-chip"
                @click="ui.select({ kind: 'tag', value: tg.id }, tg.name)"
              >
                <span class="tag-dot" :style="{ background: tagColor(tg.color) }" />
                <span>{{ tg.name }}</span>
                <span class="stats-nav-chip-count">{{ tg.bookCount }}</span>
              </button>
            </div>
            <div v-else class="stats-empty-inline">{{ t("sidebar.noShelves") }}</div>
            <div class="stats-storage-foot">
              <span v-if="storageLabel">{{ t("settings.advanced.storage") }}: {{ storageLabel }}</span>
              <button
                type="button"
                class="stats-json-btn"
                @click="copyJsonSnapshot"
              >
                <Icon name="copy" :size="11" />
                {{ t("stats.exportJson") }}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>

    <MonthlyCardModal
      v-if="showMonthlyCard"
      :books="books"
      :highlights="highlights"
      @close="showMonthlyCard = false"
    />
  </section>
</template>
