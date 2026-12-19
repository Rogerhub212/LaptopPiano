import React from 'react';
import { CLUSTER_KEYS, pitchToName } from '../constants/keyboard';
import { STRINGS, type Locale } from '../i18n';

interface KeyboardMapProps {
  locale: Locale;
  mapElementsRef: React.MutableRefObject<Map<number, HTMLDivElement>>;
}

const MAP_LEFT = Math.min(...CLUSTER_KEYS.map((k) => k.x));
const BACKSLASH_WIDTH = 1.5;

/** Computer keyboard drawn to scale for Chord Cluster; highlights are set from the rAF loop. */
export const KeyboardMap: React.FC<KeyboardMapProps> = ({ locale, mapElementsRef }) => {
  const t = STRINGS[locale];

  const register = (pitch: number) => (el: HTMLDivElement | null) => {
    if (el) mapElementsRef.current.set(pitch, el);
    else mapElementsRef.current.delete(pitch);
  };

  return (
    <div className="key-map" role="img" aria-label={t.keyMapLabel}>
      <div className="key-map-board">
        <div className="key-map-legend">
          <span className="zone-low">{t.keyMapLow}</span>
          <span className="zone-mid">{t.keyMapMid}</span>
          <span className="zone-high">{t.keyMapHigh}</span>
        </div>
        {CLUSTER_KEYS.map((k) => (
          <div
            key={k.code}
            ref={register(k.pitch)}
            className={`map-key zone-${k.zone}${k.isBlack ? ' black' : ''}`}
            data-pitch={k.pitch}
            style={
              {
                '--x': k.x - MAP_LEFT,
                '--row': k.row,
                '--w': k.code === 'Backslash' ? BACKSLASH_WIDTH : 1,
              } as React.CSSProperties
            }
          >
            <b>{k.label}</b>
            <small>{pitchToName(k.pitch)}</small>
          </div>
        ))}
      </div>
    </div>
  );
};

/** Mirrors the piano's pressed keys and marks the next chord: 'target' is coming up, 'ready' already counts. */
export function syncKeyboardMap(
  mapElements: Map<number, HTMLDivElement>,
  pianoElements: Map<number, HTMLDivElement>,
  targets: Set<number>,
  judgeable: Set<number>,
): void {
  mapElements.forEach((el, pitch) => {
    el.classList.toggle('pressed', pianoElements.get(pitch)?.classList.contains('pressed') ?? false);
    el.classList.toggle('target', targets.has(pitch));
    el.classList.toggle('ready', targets.has(pitch) && judgeable.has(pitch));
  });
}
