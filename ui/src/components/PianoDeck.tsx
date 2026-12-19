import React, { useEffect } from 'react';
import { BLACK_KEYS, FLOW_KEYS, WHITE_KEYS, keyLabelForPitch } from '../constants/keyboard';
import { STRINGS, type Locale } from '../i18n';
import type { LayoutMode } from '../types/music';

interface PianoDeckProps {
  locale: Locale;
  layout: LayoutMode;
  ergoOverlap: boolean;
  flowKeyLabels: string[];
  usedBlackPitches: Set<number>;
  keyElementsRef: React.MutableRefObject<Map<number, HTMLDivElement>>;
  flowElementsRef: React.MutableRefObject<Map<number, HTMLDivElement>>;
  onPressPitch: (pitch: number) => void;
  onReleasePitch: (pitch: number) => void;
  isPitchPressed: (pitch: number) => boolean;
  onPressFlowLane: (lane: number) => void;
  onReleaseFlowLane: (lane: number) => void;
  isFlowLanePressed: (lane: number) => boolean;
}

export const PianoDeck: React.FC<PianoDeckProps> = ({
  locale,
  layout,
  ergoOverlap,
  flowKeyLabels,
  usedBlackPitches,
  keyElementsRef,
  flowElementsRef,
  onPressPitch,
  onReleasePitch,
  isPitchPressed,
  onPressFlowLane,
  onReleaseFlowLane,
  isFlowLanePressed,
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
    const leftKeys = FLOW_KEYS.slice(0, 4);
    const rightKeys = FLOW_KEYS.slice(4, 8);
    return (
      <div className="piano-deck">
        <div className="felt-strip flow-felt" />
        <div className="flow-deck">
          <div className="flow-hand">
            {leftKeys.map((fk) => (
              <div
                key={fk.lane}
                ref={registerFlow(fk.lane)}
                className="wkey flow-key zone-low"
                data-lane={fk.lane}
                onMouseDown={() => onPressFlowLane(fk.lane)}
                onMouseUp={() => onReleaseFlowLane(fk.lane)}
                onMouseLeave={() => {
                  if (isFlowLanePressed(fk.lane)) onReleaseFlowLane(fk.lane);
                }}
              >
                <div className="zone-dot-key" />
                <div className="flow-cap">{flowKeyLabels[fk.lane] ?? fk.label}</div>
                <div className="flow-hand-tag">{t.leftHand}</div>
              </div>
            ))}
          </div>

          <div className="flow-split-gap" />

          <div className="flow-hand">
            {rightKeys.map((fk) => (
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
                <div className="flow-hand-tag">{t.rightHand}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`piano-deck${layout === 'cluster' ? ' cluster' : ''}`}>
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
            layout === '21' || (layout !== 'cluster' && !usedBlackPitches.has(bk.pitch));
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
