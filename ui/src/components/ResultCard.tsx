import React, { useEffect, useRef, useState } from 'react';
import { STRINGS, type Locale } from '../i18n';
import type { RunOutcome, SegmentRunResult, SongRecord, TimelineTone } from '../types/records';
import { fmtTime } from '../utils/waterfallRenderer';

export interface ResultView {
  title: string;
  outcome: RunOutcome;
  /** Record after this run (lit state of every part, play_count for the rotating lines). */
  record: SongRecord;
  /** Segment scope: the practised part (0-based). */
  segment: number | null;
  /** Song length in ms, for the timeline labels. */
  total_ms: number;
}

interface ResultCardProps {
  locale: Locale;
  view: ResultView;
  onPlayAgain: () => void;
  onPracticeSegment: (index: number, speedPct?: number) => void;
  onFullTempo: () => void;
  /** Practice from the start of timeline cell `cell` (0..47). */
  onPracticeFromCell: (cell: number) => void;
  onClose: () => void;
  /** Shown under the A card (this run's new achievement cards). */
  below?: React.ReactNode;
}

const TIMELINE_CELLS = 48;

/** Part the A card offers: the suggested one, else the first unlit one; null when all are lit. */
export function practiceTarget(outcome: RunOutcome, record: SongRecord): number | null {
  const s = outcome.suggestion;
  if (s.kind === 'slow_down' || s.kind === 'practice_segment') return s.segment;
  const unlit = record.segments.findIndex((seg) => !seg.lit);
  return unlit >= 0 ? unlit : null;
}

/** The part a segment / from_position run reports its part best for. */
function practisedPart(view: ResultView): SegmentRunResult | null {
  const segs = view.outcome.segments;
  if (view.segment !== null) return segs.find((s) => s.index === view.segment) ?? null;
  return segs.find((s) => s.covered) ?? null;
}

const Stars: React.FC<{ n: number; label: string }> = ({ n, label }) => (
  <span className="result-stars" role="img" aria-label={label}>
    {[0, 1, 2].map((i) => (
      <span key={i} className={`result-star${i < n ? ' on' : ''}`} aria-hidden="true">
        ★
      </span>
    ))}
  </span>
);

export const ResultCard: React.FC<ResultCardProps> = ({
  locale,
  view,
  onPlayAgain,
  onPracticeSegment,
  onFullTempo,
  onPracticeFromCell,
  onClose,
  below,
}) => {
  const r = STRINGS[locale].result;
  const { outcome, record } = view;
  const [expanded, setExpanded] = useState(false);
  const primaryRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    primaryRef.current?.focus();
  }, []);

  const full = outcome.scope === 'full';
  const segmentRun = outcome.scope === 'segment';
  const lit = record.segments.filter((s) => s.lit).length;
  const total = record.segments.length;
  const allLit = total > 0 && lit === total;
  const target = practiceTarget(outcome, record);
  const fullTempoInstead = allLit && outcome.slow;

  // One line: segment runs get their own line; otherwise the top milestone or a gentle fallback.
  const part = practisedPart(view);
  let line: string;
  if (segmentRun && part) {
    const variant = Math.max(0, (record.segments[part.index]?.attempts ?? 1) - 1);
    line = part.lit_now
      ? r.partLitLine(part.index + 1, variant)
      : r.partNotLitLine(part.index + 1, variant);
  } else if (outcome.milestones.length > 0) {
    line = r.milestone(outcome.milestones[0]);
  } else {
    line = r.fallback[record.play_count % 3];
  }

  let bestLine: string | null = null;
  if (full) {
    const before = outcome.best_before;
    bestLine =
      before !== null && outcome.best_after > before
        ? r.bestUp(before, outcome.best_after)
        : r.best(outcome.best_after);
  } else if (part) {
    bestLine =
      part.best_after > part.best_before && part.best_before > 0
        ? r.partBestUp(part.best_before, part.best_after)
        : r.partBest(part.best_after);
  }

  const suggestionVariant = record.play_count % 2;
  const sg = outcome.suggestion;
  const suggestionText = r.suggestion(sg, suggestionVariant);
  const suggestionAction =
    sg.kind === 'slow_down'
      ? () => onPracticeSegment(sg.segment, sg.speed_pct)
      : sg.kind === 'practice_segment'
        ? () => onPracticeSegment(sg.segment)
        : sg.kind === 'try_full_speed'
          ? onFullTempo
          : null;

  const toneLabel = (tone: TimelineTone) => (tone === 'empty' ? '' : r.tones[tone]);

  return (
    <div
      className="result-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="result-stack"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
      <section
        className={`result-card${expanded ? ' expanded' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="result-title"
      >
        <button type="button" className="result-close" aria-label={r.close} onClick={onClose}>
          ×
        </button>

        <header className="result-head">
          <h2 id="result-title" className="result-title">
            {view.title}
          </h2>
          <div className="result-sub">
            {full ? (
              <Stars n={outcome.stars} label={r.starsAria(outcome.stars)} />
            ) : (
              segmentRun && part && <span className="result-part-tag">{r.partTag(part.index + 1)}</span>
            )}
            {outcome.slow_badge && <span className="result-badge">{r.slowBadge}</span>}
          </div>
        </header>

        {total > 0 && (
          <div className="result-parts">
            <div className="result-partbar">
              {record.segments.map((seg, i) => {
                const run = outcome.segments[i];
                const cls = [
                  'result-part',
                  seg.lit ? 'lit' : '',
                  run?.newly_lit ? 'new' : '',
                  segmentRun && view.segment === i ? 'current' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <button
                    key={i}
                    type="button"
                    className={cls}
                    aria-label={r.partLabel(i + 1, seg.lit)}
                    title={r.partLabel(i + 1, seg.lit)}
                    onClick={() => onPracticeSegment(i)}
                  />
                );
              })}
            </div>
            <div className="result-parts-caption">{r.partsLit(lit, total)}</div>
          </div>
        )}

        <p className="result-line">{line}</p>
        {bestLine && <p className="result-best">{bestLine}</p>}

        <div className="result-actions">
          <button ref={primaryRef} type="button" className="result-btn primary" onClick={onPlayAgain}>
            {r.playAgain}
          </button>
          {fullTempoInstead ? (
            <button type="button" className="result-btn" onClick={onFullTempo}>
              {r.fullTempoAgain}
            </button>
          ) : (
            target !== null && (
              <button type="button" className="result-btn" onClick={() => onPracticeSegment(target)}>
                {r.practicePart(target + 1)}
              </button>
            )
          )}
          <button
            type="button"
            className="result-btn ghost"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? r.hide : r.details}
          </button>
        </div>

        {expanded && (
          <div className="result-details">
            <dl className="result-stats">
              <div>
                <dt>{r.starsLabel}</dt>
                <dd>
                  <Stars n={outcome.best_stars_after} label={r.starsAria(outcome.best_stars_after)} />
                  {outcome.slow_badge && <span className="result-badge small">{r.slowBadge}</span>}
                </dd>
              </div>
              <div>
                <dt>{r.bestLabel}</dt>
                <dd>{outcome.best_after}</dd>
              </div>
              <div>
                <dt>{r.longestRunLabel}</dt>
                <dd>{outcome.max_combo}</dd>
              </div>
            </dl>

            <div className="result-timeline" role="group" aria-label={r.timelineHint}>
              {outcome.timeline.slice(0, TIMELINE_CELLS).map((tone, i) => {
                const startMs = (i / TIMELINE_CELLS) * view.total_ms;
                const label = r.timelineCell(fmtTime(startMs / 1000));
                const tl = toneLabel(tone);
                // A stretch with nothing to play has nothing to practise: not clickable.
                if (tone === 'empty') {
                  return <span key={i} className="result-cell empty" aria-hidden="true" />;
                }
                return (
                  <button
                    key={i}
                    type="button"
                    className={`result-cell ${tone}`}
                    aria-label={`${label} · ${tl}`}
                    title={`${label} · ${tl}`}
                    onClick={() => onPracticeFromCell(i)}
                  />
                );
              })}
            </div>
            <div className="result-legend">
              <span className="hint">{r.timelineHint}</span>
              <span className="keys">
                <span className="legend stable">{r.tones.stable}</span>
                <span className="legend improved">{r.tones.improved}</span>
                <span className="legend unsteady">{r.tones.unsteady}</span>
              </span>
            </div>

            {suggestionAction ? (
              <button type="button" className="result-suggestion action" onClick={suggestionAction}>
                {suggestionText}
              </button>
            ) : (
              <p className="result-suggestion">{suggestionText}</p>
            )}
          </div>
        )}
      </section>
      {below}
      </div>
    </div>
  );
};
