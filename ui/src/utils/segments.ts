import type { TimelineBeatEvent } from '../types/music';
import type { Segment, SegmentPlan } from '../types/records';
import { NODE_EPS_MS } from './scoring.ts';

function finiteTimes(times: readonly number[]): number[] {
  return times.filter((time) => Number.isFinite(time)).sort((left, right) => left - right);
}

function nodeTimes(times: readonly number[]): number[] {
  const sorted = finiteTimes(times);
  const nodes: number[] = [];
  for (const time of sorted) {
    const anchor = nodes[nodes.length - 1];
    if (anchor === undefined || time - anchor > NODE_EPS_MS) {
      nodes.push(time);
    }
  }
  return nodes;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function extractBeatGrid(beatEvents: readonly TimelineBeatEvent[] | undefined): {
  downbeats: number[];
  toleranceMs: number;
} {
  if (!beatEvents || beatEvents.length === 0) {
    return { downbeats: [], toleranceMs: NODE_EPS_MS };
  }
  const validEvents = beatEvents
    .filter((event) => Number.isFinite(event.time_ms))
    .sort((left, right) => left.time_ms - right.time_ms);
  const sameBarIntervals: number[] = [];
  const allIntervals: number[] = [];
  for (let index = 1; index < validEvents.length; index += 1) {
    const delta = validEvents[index].time_ms - validEvents[index - 1].time_ms;
    if (delta > 0) {
      allIntervals.push(delta);
      if (validEvents[index].bar_index === validEvents[index - 1].bar_index) {
        sameBarIntervals.push(delta);
      }
    }
  }
  const beatMs = median(sameBarIntervals.length > 0 ? sameBarIntervals : allIntervals);
  const toleranceMs = beatMs !== null && beatMs > 0
    ? Math.min(120, Math.max(NODE_EPS_MS, beatMs * 0.15))
    : NODE_EPS_MS;
  const downbeats = validEvents
    .filter((event) => event.beat_in_bar === 0)
    .map((event) => event.time_ms);
  return { downbeats, toleranceMs };
}

function isDownbeatAligned(timeMs: number, downbeats: readonly number[], toleranceMs: number): boolean {
  return downbeats.some((downbeatMs) => Math.abs(downbeatMs - timeMs) <= toleranceMs);
}

function targetSegmentCount(nodeCount: number, totalMs: number): number {
  if (nodeCount < 8) {
    return Math.max(1, Math.floor(nodeCount / 2));
  }
  if (totalMs < 35_000 || nodeCount < 48) {
    return 4;
  }
  if (totalMs > 90_000 || nodeCount > 140) {
    return 6;
  }
  return 5;
}

function chooseGap(
  candidates: number[],
  nodeTimesList: number[],
  ideal: number,
  downbeats: readonly number[],
  toleranceMs: number,
): number {
  const intervalAt = (gap: number): number => nodeTimesList[gap] - nodeTimesList[gap - 1];
  const maxInterval = Math.max(...candidates.map(intervalAt));
  const nearMax = candidates.filter(
    (gap) => maxInterval - intervalAt(gap) <= maxInterval * 0.1 + 1e-9,
  );
  const downbeatNearMax = downbeats.length > 0
    ? nearMax.filter((gap) => isDownbeatAligned(nodeTimesList[gap], downbeats, toleranceMs))
    : [];
  const pool = downbeatNearMax.length > 0 ? downbeatNearMax : nearMax;
  return [...pool].sort((left, right) => {
    const intervalDiff = intervalAt(right) - intervalAt(left);
    if (intervalDiff !== 0) return intervalDiff;
    const leftIdealDistance = Math.abs(left - ideal);
    const rightIdealDistance = Math.abs(right - ideal);
    if (leftIdealDistance !== rightIdealDistance) return leftIdealDistance - rightIdealDistance;
    return left - right;
  })[0];
}

export function cutSegments(input: {
  note_times_ms: number[];
  total_ms: number;
  beat_events?: TimelineBeatEvent[];
}): SegmentPlan {
  const times = nodeTimes(input.note_times_ms);
  if (times.length === 0) {
    return { fingerprint: 'v1:0:0', segments: [] };
  }
  // 末段要包住最后一个音（含 time_ms == total_ms 和并入末节点、晚于锚点的音），段区间是左闭右开。
  const sortedTimes = finiteTimes(input.note_times_ms);
  const lastNoteMs = sortedTimes[sortedTimes.length - 1];
  const declaredTotalMs = Number.isFinite(input.total_ms) ? Math.max(0, input.total_ms) : 0;
  const totalMs = Math.max(declaredTotalMs, lastNoteMs + 1);

  const count = targetSegmentCount(times.length, totalMs);
  const { downbeats, toleranceMs } = extractBeatGrid(input.beat_events);
  const selectedGaps: number[] = [];

  for (let segmentIndex = 1; segmentIndex < count; segmentIndex += 1) {
    const ideal = (times.length * segmentIndex) / count;
    const windowRadius = times.length * 0.15;
    const minimumGap = (selectedGaps[selectedGaps.length - 1] ?? 0) + 2;
    const remainingCuts = count - segmentIndex - 1;
    const maximumGap = times.length - 2 - remainingCuts * 2;
    const candidates: number[] = [];
    const start = Math.max(minimumGap, Math.ceil(ideal - windowRadius), 2);
    const end = Math.min(maximumGap, Math.floor(ideal + windowRadius), times.length - 2);
    for (let gap = start; gap <= end; gap += 1) candidates.push(gap);
    if (candidates.length === 0) {
      candidates.push(Math.min(maximumGap, Math.max(minimumGap, Math.round(ideal))));
    }
    selectedGaps.push(chooseGap(candidates, times, ideal, downbeats, toleranceMs));
  }

  selectedGaps.sort((left, right) => left - right);
  const boundaries = [0, ...selectedGaps.map((gap) => times[gap]), totalMs];
  const segments: Segment[] = boundaries.slice(0, -1).map((startMs, index) => {
    const firstNodeIndex = index === 0 ? 0 : selectedGaps[index - 1];
    const lastNodeIndex = index === selectedGaps.length ? times.length - 1 : selectedGaps[index] - 1;
    return {
      index,
      first_note_ms: times[firstNodeIndex],
      last_note_ms: times[lastNodeIndex],
      start_ms: startMs,
      end_ms: boundaries[index + 1],
    };
  });
  return {
    fingerprint: `v1:${segments.length}:${times.length}`,
    segments,
  };
}
