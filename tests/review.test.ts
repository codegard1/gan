import { describe, expect, it } from 'vitest';
import { activityByDay, nextMilestone, progressStats, streaks, wordQueue, type ReviewWord } from '../src/core/review.js';

const day = (iso: string) => iso.slice(0, 10);
const word = (id: number, gloss: string, isOverride: boolean, updatedAt = '2026-01-01T00:00:00.000Z', pos = 'noun'): ReviewWord =>
  ({ id, gloss, phonemic: 'x', pos, isOverride, updatedAt });

describe('daily review', () => {
  it('serves unapproved words, sentence words first, in a stable order', () => {
    const lexicon = [word(1, 'apple', false), word(2, 'ball', true), word(3, 'cat', false), word(4, 'dog', false)];
    const queue = wordQueue(lexicon, ['Dog']);
    expect(queue.map(w => w.gloss)[0]).toBe('dog');
    expect(queue.map(w => w.gloss)).not.toContain('ball');
    expect(wordQueue([...lexicon].reverse(), ['dog']).map(w => w.id)).toEqual(queue.map(w => w.id));
  });

  it('ignores bulk-loaded records when counting activity', () => {
    const imported = Array.from({ length: 40 }, (_, i) => `2026-03-01T10:00:00.${String(i).padStart(3, '0')}Z`);
    const reviewed = ['2026-03-02T09:00:01.000Z', '2026-03-02T09:00:09.000Z', '2026-03-03T18:30:00.000Z'];
    const days = activityByDay([...imported, ...reviewed], day);
    expect(days.get('2026-03-01')).toBeUndefined();
    expect(days.get('2026-03-02')).toBe(2);
    expect(days.get('2026-03-03')).toBe(1);
  });

  it('counts streaks, keeping one alive until the end of the next day', () => {
    const days = new Map([['2026-03-01', 3], ['2026-03-02', 3], ['2026-03-03', 3], ['2026-03-05', 3], ['2026-03-06', 1]]);
    expect(streaks(days, '2026-03-03', 3)).toEqual({ current: 3, best: 3 });
    expect(streaks(days, '2026-03-04', 3)).toEqual({ current: 3, best: 3 });
    // The 6th has activity but below the goal, so the run that ended on the 5th still counts.
    expect(streaks(days, '2026-03-06', 3)).toEqual({ current: 1, best: 3 });
    expect(streaks(days, '2026-03-08', 3)).toEqual({ current: 0, best: 3 });
    // Streaks cross month boundaries.
    expect(streaks(new Map([['2026-02-28', 1], ['2026-03-01', 1]]), '2026-03-01').current).toBe(2);
  });

  it('summarises approval across words and sentences', () => {
    const lexicon = [
      word(1, 'apple', true, '2026-03-03T09:00:00.000Z'),
      word(2, 'ball', true, '2026-03-03T09:05:00.000Z'),
      word(3, 'cat', false),
      word(4, 'run', false, undefined, 'verb'),
      word(5, 'see', true, '2026-03-02T09:00:00.000Z', 'verb')
    ];
    const corpus = [
      { id: 1, english: 'a', phonemic: 'x', needsReview: false, createdAt: '2026-03-03T10:00:00.000Z' },
      { id: 2, english: 'b', phonemic: 'y', needsReview: true, createdAt: '2026-03-03T10:01:00.000Z' },
      { id: 3, english: 'c', phonemic: null, needsReview: false, createdAt: '2026-03-03T10:02:00.000Z' }
    ];
    const stats = progressStats(lexicon, corpus, { now: '2026-03-03T20:00:00.000Z', goal: 2, dayOf: day });
    expect(stats.words).toEqual({ total: 5, approved: 3 });
    expect(stats.byPos).toEqual([{ pos: 'noun', total: 3, approved: 2 }, { pos: 'verb', total: 2, approved: 1 }]);
    expect(stats.sentences).toEqual({ total: 3, approved: 1, flagged: 1, untranslated: 1 });
    expect(stats.today).toEqual({ words: 2, sentences: 1 });
    expect(stats.streak.current).toBe(1);
    expect(stats.daysLeft).toBe(1);
  });

  it('names the next milestone', () => {
    expect(nextMilestone(46, 3018)).toEqual({ target: 50, remaining: 4 });
    expect(nextMilestone(3000, 3018)).toEqual({ target: 3018, remaining: 18 });
    expect(nextMilestone(3018, 3018)).toBeNull();
  });

  it('counts a sentence on the day it was approved, not the day it was added', () => {
    const corpus = [
      { id: 1, english: 'a', phonemic: 'x', needsReview: false, createdAt: '2026-03-01T08:00:00.000Z', updatedAt: '2026-03-09T09:00:00.000Z' },
      { id: 2, english: 'b', phonemic: 'y', needsReview: false, createdAt: '2026-03-01T08:05:00.000Z', updatedAt: '2026-03-09T09:01:00.000Z' },
      { id: 3, english: 'c', phonemic: 'z', needsReview: true, createdAt: '2026-03-01T08:10:00.000Z' }
    ];
    const stats = progressStats([], corpus, { now: '2026-03-09T12:00:00.000Z', goal: 2, dayOf: day });
    expect(stats.today.sentences).toBe(2);
    expect(stats.streak.current).toBe(1);
  });
});
