import type {
  ApplyRunResult,
  Milestone,
  RunOutcome,
  RunReport,
  RunSummaryEntry,
  SegmentPlan,
  SegmentRecord,
  SegmentRunResult,
  SongRecord,
  Suggestion,
  TimelineTone,
} from '../types/records';
import {
  groupNodes,
  groupNodesInPlanRange,
  scoreNodes,
  starsFor,
  TIMELINE_BUCKETS,
  type NoteNode,
} from './scoring.ts';

function emptySegments(plan: SegmentPlan): SegmentRecord[] {
  return plan.segments.map(() => ({
    lit: false,
    first_lit_at: null,
    best_score: 0,
    recent_scores: [],
    attempts: 0,
  }));
}

export function emptySongRecord(plan: SegmentPlan, now: number): SongRecord {
  return {
    play_count: 0,
    best_score: 0,
    best_stars: 0,
    best_full_speed_stars: 0,
    best_combo: 0,
    first_played_at: now,
    last_played_at: now,
    segment_fingerprint: plan.fingerprint,
    segments: emptySegments(plan),
    recent_runs: [],
    title_snapshot: '',
    source_type: 'builtin',
    first_star_at: null,
    first_three_stars_at: null,
    all_lit_at: null,
    first_combo_100_at: null,
    first_zero_miss_at: null,
  };
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(Number.isFinite(score) ? score : 0)));
}

function earliestTimestamp(existing: number | null, candidate: number | null): number | null {
  if (existing === null) return candidate;
  if (candidate === null) return existing;
  return Math.min(existing, candidate);
}

function earliestPositiveTimestamp(existing: number, candidate: number): number {
  if (existing <= 0) return candidate;
  if (candidate <= 0) return existing;
  return Math.min(existing, candidate);
}

function coveredByRun(firstNote: number, lastNote: number, rangeStart: number, rangeEnd: number): boolean {
  return firstNote >= rangeStart - 50 && lastNote <= rangeEnd + 50;
}

function segmentIsLit(nodes: readonly NoteNode[], score: number): boolean {
  if (nodes.length === 0) return false;
  const missedNodes = nodes.filter((node) => node.notes.some((note) => !note.hit || Boolean(note.assisted))).length;
  return score >= 85 && missedNodes <= Math.floor(nodes.length / 20);
}

function resolveSegmentTone(
  newlyLit: boolean,
  scoreValue: number,
  previous: SegmentRecord,
): TimelineTone {
  if (newlyLit) return 'improved';
  if (scoreValue >= 85) return 'stable';
  if (previous.attempts > 0 && scoreValue >= previous.best_score + 8) return 'improved';
  return 'unsteady';
}

function timelineFor(plan: SegmentPlan, result: readonly SegmentRunResult[], totalMs: number): TimelineTone[] {
  if (plan.segments.length === 0 || totalMs <= 0) return Array.from({ length: TIMELINE_BUCKETS }, () => 'empty');
  return Array.from({ length: TIMELINE_BUCKETS }, (_, bucket) => {
    const center = ((bucket + 0.5) / TIMELINE_BUCKETS) * totalMs;
    const segmentIndex = plan.segments.findIndex((segment) => center >= segment.start_ms && center < segment.end_ms);
    return segmentIndex < 0 ? 'empty' : result[segmentIndex].tone;
  });
}

function weakestSegment(segments: readonly SegmentRunResult[]): SegmentRunResult | undefined {
  return [...segments].sort((left, right) => (left.score as number) - (right.score as number) || left.index - right.index)[0];
}

function suggestionFor(
  result: readonly SegmentRunResult[],
  segments: readonly SegmentRecord[],
  slow: boolean,
): Suggestion {
  // PLAN §2.7：先挑覆盖、本局后仍未点亮、段分 < 85 的最低段；没有就挑覆盖且段分 < 85 的最低段。
  const weakCovered = result.filter((segment) => segment.covered && segment.score !== null && segment.score < 85);
  const weakest = weakestSegment(weakCovered.filter((segment) => !segments[segment.index].lit)) ?? weakestSegment(weakCovered);
  if (weakest) {
    if (!slow && (weakest.score as number) < 75) return { kind: 'slow_down', segment: weakest.index, speed_pct: 80 };
    return { kind: 'practice_segment', segment: weakest.index };
  }
  return slow ? { kind: 'try_full_speed' } : { kind: 'keep_going' };
}

function makeMilestones(
  before: SongRecord | null,
  previousSegments: readonly SegmentRecord[],
  record: SongRecord,
  run: RunReport,
  stars: number,
  bestBefore: number | null,
  newlyLit: readonly number[],
  countsAsPlay: boolean,
): Milestone[] {
  const milestones: Milestone[] = [];
  const previousStars = before?.best_stars ?? 0;
  if (stars >= 3 && previousStars < 3) milestones.push({ kind: 'first_three_stars' });
  const wasAllLit = previousSegments.length > 0 && previousSegments.every((segment) => segment.lit);
  const isAllLit = record.segments.length > 0 && record.segments.every((segment) => segment.lit);
  // 「首次全段点亮」只看历史 all_lit_at：指纹重置后再全亮不算首次。
  const everAllLit = (before?.all_lit_at ?? null) !== null;
  if (isAllLit && !wasAllLit && !everAllLit) milestones.push({ kind: 'all_segments_lit' });
  if (stars >= 1 && previousStars < 1) milestones.push({ kind: 'first_star' });
  if (newlyLit.length > 0) milestones.push({ kind: 'segment_first_lit', segment: Math.min(...newlyLit) });
  if (run.scope === 'full' && bestBefore !== null && record.best_score > bestBefore) {
    milestones.push({ kind: 'best_score_up', from: bestBefore, to: record.best_score });
  }
  if (run.max_combo >= 100 && (before?.best_combo ?? 0) < 100) milestones.push({ kind: 'combo_100' });
  if (countsAsPlay && (before?.play_count ?? 0) === 0) milestones.push({ kind: 'first_play' });
  return milestones;
}

export function applyRun(
  before: SongRecord | null,
  run: RunReport,
  plan: SegmentPlan,
  totalMs: number,
  rawNow: number,
): ApplyRunResult {
  // 后端时间字段是 u64 秒，统一取整。
  const now = Math.floor(rawNow);
  const samePlan = before !== null
    && before.segment_fingerprint === plan.fingerprint
    && before.segments.length === plan.segments.length;
  const base = before ?? emptySongRecord(plan, now);
  const previousSegments = samePlan ? base.segments : emptySegments(plan);
  const previousRecord = samePlan ? base : { ...base, segments: previousSegments };
  const slow = run.mode === 'wait' || run.min_speed < 1.0;
  const runNodes = groupNodesInPlanRange(run.notes, plan, run.range_start_ms, run.range_end_ms);
  const overallScore = clampScore(scoreNodes(runNodes, run.mode, run.beat_ms) ?? 0);
  // 范围内一个可计分节点都没有的 full 局不算「弹完一次」：不加 play_count、不进 recent_runs、不给 first_play。
  const countsAsPlay = run.scope === 'full' && runNodes.length > 0;
  const stars = run.scope === 'full' ? starsFor(overallScore) : 0;
  const previousBest = before !== null && before.play_count > 0 ? before.best_score : null;
  const segmentResults: SegmentRunResult[] = [];
  const segments = previousSegments.map((previous, index) => {
    const segment = plan.segments[index];
    const covered = coveredByRun(segment.first_note_ms, segment.last_note_ms, run.range_start_ms, run.range_end_ms);
    const segmentNotes = covered
      ? run.notes.filter(
        (note) => Number.isFinite(note.time_ms) && note.time_ms >= segment.start_ms && note.time_ms < segment.end_ms,
      )
      : [];
    const segmentNodes = covered ? groupNodes(segmentNotes) : [];
    const score = covered ? scoreNodes(segmentNodes, run.mode, run.beat_ms) : null;
    if (!covered || score === null) {
      segmentResults.push({
        index,
        covered,
        score: null,
        lit_now: false,
        newly_lit: false,
        best_before: previous.best_score,
        best_after: previous.best_score,
        tone: 'empty',
      });
      return {
        ...previous,
        recent_scores: [...previous.recent_scores],
      };
    }
    const scoreValue = clampScore(score);
    const litNow = segmentIsLit(segmentNodes, scoreValue);
    const newlyLit = litNow && !previous.lit;
    const tone = resolveSegmentTone(newlyLit, scoreValue, previous);
    const bestAfter = Math.max(previous.best_score, scoreValue);
    const next: SegmentRecord = {
      lit: previous.lit || litNow,
      first_lit_at: earliestTimestamp(previous.first_lit_at, litNow ? now : null),
      best_score: bestAfter,
      recent_scores: [...previous.recent_scores, scoreValue].slice(-5),
      attempts: previous.attempts + 1,
    };
    segmentResults.push({ index, covered: true, score: scoreValue, lit_now: litNow, newly_lit: newlyLit, best_before: previous.best_score, best_after: bestAfter, tone });
    return next;
  });

  const bestScore = run.scope === 'full' ? Math.max(previousRecord.best_score, overallScore) : previousRecord.best_score;
  const bestStars = Math.max(previousRecord.best_stars, stars);
  const bestFullSpeedStars = !slow ? Math.max(previousRecord.best_full_speed_stars, stars) : previousRecord.best_full_speed_stars;
  const playCount = countsAsPlay ? previousRecord.play_count + 1 : previousRecord.play_count;
  const recentRuns: RunSummaryEntry[] = countsAsPlay
    ? [...previousRecord.recent_runs, {
      at: now,
      score: overallScore,
      stars,
      slow,
      speed_pct: Math.round(run.min_speed * 100),
    }].slice(-20)
    : [...previousRecord.recent_runs];
  const isAllLit = segments.length > 0 && segments.every((segment) => segment.lit);
  const zeroMiss = run.scope === 'full' && !slow && run.notes.length > 0 && run.notes.every((note) => note.hit && !note.assisted);
  const record: SongRecord = {
    play_count: playCount,
    best_score: bestScore,
    best_stars: bestStars,
    best_full_speed_stars: bestFullSpeedStars,
    best_combo: Math.max(previousRecord.best_combo, run.max_combo),
    first_played_at: earliestPositiveTimestamp(previousRecord.first_played_at, now),
    last_played_at: Math.max(previousRecord.last_played_at, now),
    segment_fingerprint: plan.fingerprint,
    segments,
    recent_runs: recentRuns,
    title_snapshot: run.title,
    source_type: run.source_type,
    first_star_at: earliestTimestamp(previousRecord.first_star_at, stars >= 1 ? now : null),
    first_three_stars_at: earliestTimestamp(previousRecord.first_three_stars_at, stars >= 3 ? now : null),
    all_lit_at: earliestTimestamp(previousRecord.all_lit_at, isAllLit ? now : null),
    first_combo_100_at: earliestTimestamp(previousRecord.first_combo_100_at, run.max_combo >= 100 ? now : null),
    first_zero_miss_at: earliestTimestamp(previousRecord.first_zero_miss_at, zeroMiss ? now : null),
    first_score: previousRecord.first_score ?? (run.scope === 'full' ? overallScore : null),
  };
  const newlyLit = segmentResults.filter((segment) => segment.newly_lit).map((segment) => segment.index);
  const bestBefore = previousBest;
  const outcome: RunOutcome = {
    scope: run.scope,
    score: overallScore,
    stars,
    slow,
    max_combo: run.max_combo,
    best_before: bestBefore,
    best_after: record.best_score,
    best_stars_after: record.best_stars,
    slow_badge: record.best_stars > record.best_full_speed_stars,
    segments: segmentResults,
    timeline: timelineFor(plan, segmentResults, totalMs),
    milestones: makeMilestones(before, previousSegments, record, run, stars, bestBefore, newlyLit, countsAsPlay),
    suggestion: suggestionFor(segmentResults, segments, slow),
  };
  return { record, outcome };
}
