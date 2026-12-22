import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { STRINGS, type Locale } from '../i18n';

/** Imperative handle: notes are added straight to the DOM so fast playing never re-renders React. */
export interface FreestyleViewHandle {
  /** Leave a trace mark above the key for `keyPitch` (the on-screen key, not the sounding pitch). */
  spawn: (keyPitch: number, velocity: number) => void;
  clear: () => void;
}

interface FreestyleViewProps {
  locale: Locale;
  layout: '21' | '36';
  keyElementsRef: React.MutableRefObject<Map<number, HTMLDivElement>>;
  /** Count-in beat (1…4) while counting in, else null. The take clock lives in the top bar. */
  countInBeat: number | null;
}

const MAX_MARKS = 80;

function zoneFor(pitch: number): 'low' | 'mid' | 'high' {
  return pitch < 60 ? 'low' : pitch < 72 ? 'mid' : 'high';
}

/** 「音迹」: a quiet area where played notes rise from their key and fade (PLAN-next §5 FS2). */
export const FreestyleView = forwardRef<FreestyleViewHandle, FreestyleViewProps>(
  ({ locale, layout, keyElementsRef, countInBeat }, ref) => {
    const t = STRINGS[locale].freestyle;
    const layerRef = useRef<HTMLDivElement | null>(null);
    const hintRef = useRef<HTMLDivElement | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        spawn: (keyPitch, velocity) => {
          const layer = layerRef.current;
          if (!layer) return;
          const box = layer.getBoundingClientRect();
          const keyEl = keyElementsRef.current.get(keyPitch);
          let x = box.width / 2;
          if (keyEl && box.width > 0) {
            const k = keyEl.getBoundingClientRect();
            x = k.left + k.width / 2 - box.left;
          }
          hintRef.current?.classList.add('faded');
          while (layer.childElementCount >= MAX_MARKS) layer.firstElementChild?.remove();
          const mark = document.createElement('span');
          mark.className = `fs-mark zone-${zoneFor(keyPitch)}`;
          const size = 8 + Math.round((Math.max(1, Math.min(127, velocity)) / 127) * 10);
          mark.style.left = `${x}px`;
          mark.style.width = `${size}px`;
          mark.style.height = `${size}px`;
          // A small sideways drift so repeated notes do not stack on one line.
          mark.style.setProperty('--drift', `${Math.round((Math.random() - 0.5) * 18)}px`);
          mark.addEventListener('animationend', () => mark.remove(), { once: true });
          layer.appendChild(mark);
        },
        clear: () => {
          layerRef.current?.replaceChildren();
        },
      }),
      [keyElementsRef],
    );

    return (
      <section className="fs-stage" aria-label={t.appFreestyle}>
        <div ref={hintRef} className="fs-hint">
          <div>{t.traceHint}</div>
          <small>{t.traceHintKeys(layout)}</small>
        </div>
        {countInBeat !== null && (
          <div className="fs-countin" aria-live="assertive">
            {t.countIn(countInBeat)}
          </div>
        )}
        <div ref={layerRef} className="fs-trace" aria-hidden="true" />
      </section>
    );
  },
);
FreestyleView.displayName = 'FreestyleView';
