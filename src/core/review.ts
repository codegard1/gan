/**
 * Daily review: working through the whole lexicon and corpus a few items at a time.
 *
 * Nothing here is stored separately. "Approved" is the existing hand-entered flag on
 * a lexicon entry, and a corpus sentence that is not flagged for review. Activity
 * (today's count, streaks) is derived from the timestamps already kept on those
 * records, so progress lives in the database with the data itself.
 */

export type ReviewWord = {
  id: number;
  gloss: string;
  phonemic: string;
  pos: string;
  isOverride: boolean;
  updatedAt: string;
};

export type ReviewSentence = {
  id: number;
  english: string;
  phonemic: string | null;
  needsReview: boolean;
  createdAt: string;
  /** Set when the sentence is edited or approved after it was first added. */
  updatedAt?: string;
};

export type DayOf = (iso: string) => string;

/** Local calendar day, as YYYY-MM-DD. */
export const localDay: DayOf = iso => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const isWordApproved = (word: { isOverride: boolean }) => word.isOverride;
export const isSentenceApproved = (s: { phonemic: string | null; needsReview: boolean }) => Boolean(s.phonemic) && !s.needsReview;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Words still to review, in the order they will be served. Words that occur in your
 * sentences come first, then short common-looking words, then the rest. The order is
 * stable from day to day, so a skipped word comes back rather than getting lost.
 */
export function wordQueue<T extends ReviewWord>(lexicon: T[], priorityWords: Iterable<string> = []): T[] {
  const priority = new Set([...priorityWords].map(w => w.toLowerCase()));
  const rank = (w: T) => (priority.has(w.gloss.toLowerCase()) ? 0 : 1);
  return lexicon
    .filter(w => !isWordApproved(w))
    .sort((a, b) => rank(a) - rank(b) || hash(a.gloss) - hash(b.gloss) || a.id - b.id);
}

/**
 * Items handled per day. Records loaded in bulk (a seed import stamps thousands of
 * rows in the same instant) are not somebody reviewing, so a second with several
 * records in it is ignored.
 */
export function activityByDay(timestamps: string[], dayOf: DayOf = localDay, bulkThreshold = 4): Map<string, number> {
  const perSecond = new Map<string, number>();
  for (const t of timestamps) {
    const key = t.slice(0, 19);
    perSecond.set(key, (perSecond.get(key) ?? 0) + 1);
  }
  const days = new Map<string, number>();
  for (const t of timestamps) {
    if ((perSecond.get(t.slice(0, 19)) ?? 0) >= bulkThreshold) continue;
    const day = dayOf(t);
    days.set(day, (days.get(day) ?? 0) + 1);
  }
  return days;
}

function previousDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Consecutive days on which the goal was met. A streak is still alive if today's
 * goal has not been met yet but yesterday's was.
 */
export function streaks(days: Map<string, number>, today: string, goal = 1): { current: number; best: number } {
  const met = (day: string) => (days.get(day) ?? 0) >= goal;
  let current = 0;
  let cursor = met(today) ? today : previousDay(today);
  while (met(cursor)) {
    current += 1;
    cursor = previousDay(cursor);
  }
  let best = current;
  const sorted = [...days.keys()].filter(met).sort();
  let run = 0;
  let last: string | null = null;
  for (const day of sorted) {
    run = last !== null && previousDay(day) === last ? run + 1 : 1;
    if (run > best) best = run;
    last = day;
  }
  return { current, best };
}

export type ProgressStats = {
  words: { total: number; approved: number };
  byPos: { pos: string; total: number; approved: number }[];
  sentences: { total: number; approved: number; flagged: number; untranslated: number };
  today: { words: number; sentences: number };
  streak: { current: number; best: number };
  /** Days needed to finish the lexicon at the given pace. */
  daysLeft: number;
};

export function progressStats(
  lexicon: ReviewWord[],
  corpus: ReviewSentence[],
  options: { now?: string; goal?: number; dayOf?: DayOf } = {}
): ProgressStats {
  const dayOf = options.dayOf ?? localDay;
  const goal = Math.max(1, options.goal ?? 10);
  const today = dayOf(options.now ?? new Date().toISOString());

  const pos = new Map<string, { total: number; approved: number }>();
  let approved = 0;
  for (const w of lexicon) {
    const bucket = pos.get(w.pos) ?? { total: 0, approved: 0 };
    bucket.total += 1;
    if (isWordApproved(w)) { bucket.approved += 1; approved += 1; }
    pos.set(w.pos, bucket);
  }

  const wordDays = activityByDay(lexicon.filter(isWordApproved).map(w => w.updatedAt), dayOf);
  const sentenceDays = activityByDay(corpus.filter(isSentenceApproved).map(s => s.updatedAt ?? s.createdAt), dayOf);
  const allDays = new Map(wordDays);
  for (const [day, n] of sentenceDays) allDays.set(day, (allDays.get(day) ?? 0) + n);

  return {
    words: { total: lexicon.length, approved },
    byPos: [...pos.entries()].map(([name, v]) => ({ pos: name, ...v })).sort((a, b) => b.total - a.total),
    sentences: {
      total: corpus.length,
      approved: corpus.filter(isSentenceApproved).length,
      flagged: corpus.filter(s => s.needsReview).length,
      untranslated: corpus.filter(s => !s.phonemic).length
    },
    today: { words: wordDays.get(today) ?? 0, sentences: sentenceDays.get(today) ?? 0 },
    streak: streaks(allDays, today, goal),
    daysLeft: Math.ceil((lexicon.length - approved) / goal)
  };
}

const MILESTONES = [10, 25, 50, 100, 250, 500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000];

export function nextMilestone(approved: number, total: number): { target: number; remaining: number } | null {
  if (approved >= total) return null;
  const target = MILESTONES.find(m => m > approved && m < total) ?? total;
  return { target, remaining: target - approved };
}
