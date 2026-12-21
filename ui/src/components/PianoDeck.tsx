import React, { useEffect } from 'react';
import {
  BLACK_KEYS,
  WHITE_KEYS,
  flowKeyDefs,
  keyLabelForPitch,
  type FlowKeyCount,
} from '../constants/keyboard';
import { STRINGS, type Locale } from '../i18n';
import type { LayoutMode } from '../types/music';

interface PianoDeckProps {
  locale: Locale;
  layout: LayoutMode;
  ergoOverlap: boolean;
  flowKeyLabels: string[];
  flowKeyCount: FlowKeyCount;
  onFlowKeyCountChange: (count: FlowKeyCount) => void;
  usedBlackPitches: Set<number>;
  keyElementsRef: React.MutableRefObject<Map<number, HTMLDivElement>>;
  flowElementsRef: React.MutableRefObject<Map<number, HTMLDivElement>>;
  onPressPitch: (pitch: number) => void;
  onReleasePitch: (pitch: number) => void;
  isPitchPressed: (pitch: number) => boolean;
  onPressFlowLane: (lane: number) => void;
  onReleaseFlowLane: (lane: number) => void;
  isFlowLanePressed: (lane: number) => boolean;
  /** 随心弹: every black key is live in 36-key layout (no song decides which ones are used). */
  freestyle?: boolean;
}

export const PianoDeck: React.FC<PianoDeckProps> = ({
  locale,
  layout,
  ergoOverlap,
  flowKeyLabels,
  flowKeyCount,
  onFlowKeyCountChange,
  usedBlackPitches,
  keyElementsRef,
  flowElementsRef,
  onPressPitch,
  onReleasePitch,
  isPitchPressed,
  onPressFlowLane,
  onReleaseFlowLane,
  isFlowLanePressed,
  freestyle = false,
}) => {
  const t = STRINGS[locale];

  useEffect(() => {
    const map = keyElementsRef.current;
    const fmap = flowElementsRef.current;
    return () => {
      map.clear();
      fmap.clear();
    };
  }, [keyElementsRef, flowElementsRef]);

  const registerKey = (pitch: number) => (el: HTMLDivElement | null) => {
    if (el) keyElementsRef.current.set(pitch, el);
    else keyElementsRef.current.delete(pitch);
  };

  const registerFlow = (lane: number) => (el: HTMLDivElement | null) => {
    if (el) flowElementsRef.current.set(lane, el);
    else flowElementsRef.current.delete(lane);
  };

  if (layout === 'flow') {
    const defs = flowKeyDefs(flowKeyCount);
    const half = flowKeyCount / 2;
    // Two groups only to mirror the gap on the real keyboard; no hand labels or hand colours.
    const renderGroup = (side: 'left' | 'right') => (
      <div className="flow-group">
        {defs
          .filter((fk) => (side === 'left' ? fk.lane < half : fk.lane >= half))
          .map((fk) => (
            <div
              key={fk.lane}
              ref={registerFlow(fk.lane)}
              className="wkey flow-key zone-mid"
              data-lane={fk.lane}
              onMouseDown={() => onPressFlowLane(fk.lane)}
              onMouseUp={() => onReleaseFlowLane(fk.lane)}
              onMouseLeave={() => {
                if (isFlowLanePressed(fk.lane)) onReleaseFlowLane(fk.lane);
              }}
            >
              <div className="zone-dot-key" />
              <div className="flow-cap">{flowKeyLabels[fk.lane] ?? fk.label}</div>
            </div>
          ))}
      </div>
    );
    return (
      <div className={`piano-deck flow-count-${flowKeyCount}`}>
        <div className="flow-count-switch" role="group" aria-label={t.flowCountSwitchTitle}>
          {([6, 8] as const).map((count) => (
            <button
              key={count}
              type="button"
              className={`flow-count-btn${flowKeyCount === count ? ' active' : ''}`}
              aria-pressed={flowKeyCount === count}
              title={count === 6 ? t.flowCount6Title : t.flowCount8Title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (count !== flowKeyCount) onFlowKeyCountChange(count);
              }}
            >
              {count === 6 ? t.flowCount6Short : t.flowCount8Short}
            </button>
          ))}
        </div>
        <div className="felt-strip flow-felt" />
        <div className="flow-deck">
          {renderGroup('left')}
          <div className="flow-split-gap" />
          {renderGroup('right')}
        </div>
      </div>
    );
  }

  return (
    <div className={`piano-deck${layout === 'cluster' ? ' cluster' : ''}${freestyle ? ' freestyle' : ''}`}>
      <div className="felt-strip" />
      <div className="keyboard">
        {WHITE_KEYS.map((wk) => (
          <div
            key={wk.pitch}
            ref={registerKey(wk.pitch)}
            className={`wkey zone-${wk.zone}`}
            data-pitch={wk.pitch}
            onMouseDown={() => onPressPitch(wk.pitch)}
            onMouseUp={() => onReleasePitch(wk.pitch)}
            onMouseLeave={() => {
              if (isPitchPressed(wk.pitch)) onReleasePitch(wk.pitch);
            }}
          >
            <div className="zone-dot-key" />
            {ergoOverlap && layout !== 'cluster' && wk.altLabel && (
              <div className="keycap-alt">{wk.altLabel}</div>
            )}
            <div className="keycap">{keyLabelForPitch(wk.pitch, layout)}</div>
            <div className="jianpu">{wk.deg}</div>
          </div>
        ))}

        {BLACK_KEYS.map((bk) => {
          const dimmed =
            layout === '21' ||
            (!freestyle && layout !== 'cluster' && !usedBlackPitches.has(bk.pitch));
          const leftPct = ((bk.whiteIndex + 0.67) / WHITE_KEYS.length) * 100;
          const widthPct = (0.62 / WHITE_KEYS.length) * 100;

          return (
            <div
              key={bk.pitch}
              ref={registerKey(bk.pitch)}
              className={`bkey${dimmed ? ' dimmed' : ''}`}
              data-pitch={bk.pitch}
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              onMouseDown={(e) => {
                e.stopPropagation();
                onPressPitch(bk.pitch);
              }}
              onMouseUp={(e) => {
                e.stopPropagation();
                onReleasePitch(bk.pitch);
              }}
              onMouseLeave={() => {
                if (isPitchPressed(bk.pitch)) onReleasePitch(bk.pitch);
              }}
            >
              <div className="bcap">{layout === 'cluster' ? keyLabelForPitch(bk.pitch, layout) : bk.label}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
