import React, { useEffect, useRef } from 'react';
import type { Locale } from '../../i18n';
import type { CardDef } from '../../types/cards';
import type { CardElement, CardRuntime, PrismRecord } from './cardRuntime';

export type CardMode =
  /** Album cell: hover tilt only, click = `onOpen`. */
  | { kind: 'cell'; onOpen: () => void }
  /** Enlarged: drag to turn, click to flip (reduced motion: still). */
  | { kind: 'large'; reduced: boolean }
  /** Result page: starts on its back, `reveal` flips it (reduced motion: fades in). */
  | { kind: 'reveal'; reveal: boolean; reduced: boolean };

interface CardViewProps {
  runtime: CardRuntime;
  def: CardDef;
  locale: Locale;
  mode: CardMode;
  rec?: PrismRecord;
  /** Card width in px (sets the design's --w). */
  width: number;
  label: string;
}

/** Mounts one design card (DOM from cards.js) and wires its interaction for the given mode. */
export const CardView: React.FC<CardViewProps> = ({ runtime, def, locale, mode, rec, width, label }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<CardElement | null>(null);
  const onOpenRef = useRef<() => void>(() => {});
  if (mode.kind === 'cell') onOpenRef.current = mode.onOpen;
  const reduced = mode.kind !== 'cell' && mode.reduced;
  const recKey = rec ? JSON.stringify(rec) : '';
  const reveal = mode.kind === 'reveal' && mode.reveal;
  const revealRef = useRef(reveal);
  revealRef.current = reveal;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const el = runtime.create(def, locale, rec);
    el.style.setProperty('--w', `${width}px`);
    host.replaceChildren(el);
    cardRef.current = el;
    if (mode.kind === 'cell') {
      runtime.attachTilt(el, 10, () => onOpenRef.current());
    } else if (mode.kind === 'large') {
      // Reduced motion: no drag, no flip; a click does nothing.
      runtime.attachTilt(el, 8, reduced ? () => {} : undefined);
    } else {
      runtime.attachTilt(el, 8, () => {});
      // Waits on its back for its turn (a rebuild after its turn, e.g. language switch, shows the face).
      if (!reduced && !revealRef.current) {
        el.style.setProperty('--ft', '0s');
        el._set?.(0, -180, true);
      }
    }
    runtime.fit(el);
    return () => {
      host.replaceChildren();
      cardRef.current = null;
    };
    // Rebuild only when the card, language or record changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime, def, locale, recKey, width, mode.kind, reduced]);

  useEffect(() => {
    const el = cardRef.current;
    if (!reveal || !el) return;
    runtime.flip(el);
  }, [reveal, runtime]);

  const hidden = mode.kind === 'reveal' && mode.reduced && !mode.reveal;
  return (
    <div
      ref={hostRef}
      className={`ach-card-host${hidden ? ' waiting' : ''}`}
      style={{ width, aspectRatio: '5 / 7' }}
      role={mode.kind === 'cell' ? 'button' : 'img'}
      tabIndex={mode.kind === 'cell' ? 0 : undefined}
      aria-label={label}
      onKeyDown={
        mode.kind === 'cell'
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                mode.onOpen();
              }
            }
          : undefined
      }
    />
  );
};
