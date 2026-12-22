import type { NoteResult, SegmentPlan } from '../types/records';

export const NODE_EPS_MS = 55;
export const STAR_THRESHOLDS = [60, 80, 92] as const;
export const TIMELINE_BUCKETS = 48;

export interface NoteNode {
  time_ms: number;
  notes: NoteResult[];
}

export function scoreNote(note: NoteResult, mode: 'wait' | 'follow', beatMs: number): number {
  if (mode === 'wait' && note.assisted) {
    return note.hold_short ? 0.6 * 0.9 : 0.6;
  }
  if (!note.hit) return 0;

  let score: number;
  if (mode === 'follow') {
    const offsetMs = note.offset_ms;
    score = offsetMs !== undefined && Number.isFinite(offsetMs) && Math.abs(offsetMs) <= 150 ? 1 : 0.75;
  } else {
    const safeBeatMs = Number.isFinite(beatMs) && beatMs > 0 ? beatMs : 0;
    const waitMs = note.wait_ms !== undefined && Number.isFinite(note.wait_ms)
      ? Math.max(0, note.wait_ms)
      : Number.POSITIVE_INFINITY;
    const tierOneMs = Math.max(600, 1.2 * safeBeatMs);
    const tierTwoMs = Math.max(1500, 2.2 * safeBeatMs);
    if (waitMs <= tierOneMs) score = 1;
    else if (waitMs <= tierTwoMs) score = 0.8;
    else score = 0.6;
  }
  return note.hold_short ? score * 0.9 : score;
}

export function groupNodes(notes: readonly NoteResult[]): NoteNode[] {
  const sorted = notes
    .filter((note) => Number.isFinite(note.time_ms))
    .sort((left, right) => left.time_ms - right.time_ms);
  const nodes: NoteNode[] = [];
  for (const note of sorted) {
    const current = nodes[nodes.length - 1];
    if (!current || note.time_ms - current.time_ms > NODE_EPS_MS) {
      nodes.push({ time_ms: note.time_ms, notes: [note] });
    } else {
      current.notes.push(note);
    }
  }
  return nodes;
}

export function scoreNodes(
  nodes: readonly NoteNode[],
  mode: 'wait' | 'follow',
  beatMs: number,
): number | null {
  if (nodes.length === 0) return null;
  const totalNodeScore = nodes.reduce((nodeSum, node) => {
    const noteSum = node.notes.reduce((acc, note) => acc + scoreNote(note, mode, beatMs), 0);
    return nodeSum + noteSum / node.notes.length;
  }, 0);
  return Math.round((totalNodeScore / nodes.length) * 100);
}

export function groupNodesInPlanRange(
  notes: readonly NoteResult[],
  plan: SegmentPlan,
  startMs: number,
  endMs: number,
): NoteNode[] {
  const inRange = notes.filter(
    (note) => Number.isFinite(note.time_ms) && note.time_ms >= startMs && note.time_ms < endMs,
  );
  if (plan.segments.length === 0) {
    return groupNodes(inRange);
  }
  const segmentBuckets: NoteResult[][] = plan.segments.map(() => []);
  const beforeSegments: NoteResult[] = [];
  const afterSegments: NoteResult[] = [];
  const firstStartMs = plan.segments[0].start_ms;
  const lastEndMs = plan.segments[plan.segments.length - 1].end_ms;
  for (const note of inRange) {
    if (note.time_ms < firstStartMs) {
      beforeSegments.push(note);
    } else if (note.time_ms >= lastEndMs) {
      afterSegments.push(note);
    } else {
      const segmentIndex = plan.segments.findIndex(
        (segment) => note.time_ms >= segment.start_ms && note.time_ms < segment.end_ms,
      );
      if (segmentIndex >= 0) {
        segmentBuckets[segmentIndex].push(note);
      }
    }
  }
  const nodes: NoteNode[] = [];
  if (beforeSegments.length > 0) nodes.push(...groupNodes(beforeSegments));
  for (const bucket of segmentBuckets) {
    if (bucket.length > 0) nodes.push(...groupNodes(bucket));
  }
  if (afterSegments.length > 0) nodes.push(...groupNodes(afterSegments));
  return nodes;
}

export function scoreRange(
  notes: readonly NoteResult[],
  mode: 'wait' | 'follow',
  beatMs: number,
  startMs: number,
  endMs: number,
): number | null {
  const nodes = groupNodes(notes.filter((note) => note.time_ms >= startMs && note.time_ms < endMs));
  return scoreNodes(nodes, mode, beatMs);
}

export function starsFor(score: number): number {
  if (score >= STAR_THRESHOLDS[2]) return 3;
  if (score >= STAR_THRESHOLDS[1]) return 2;
  if (score >= STAR_THRESHOLDS[0]) return 1;
  return 0;
}
