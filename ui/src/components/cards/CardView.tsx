import React, { useEffect, useRef } from 'react';
import type { Locale } from '../../i18n';
import type { CardDef, CertView } from '../../types/cards';
import type { CardElement, CardRuntime } from './cardRuntime';

export type CardMode =
  /** Album cell: hover tilt only, click = `onOpen`. */
  | { kind: 'cell'; onOpen: () => void }
  /** Enlarged: drag to turn, click to flip (reduced motion: still). */
  | { kind: 'large'; reduced: boolean }
  /** Unlock pop-up without 3D: face up, hover tilt only; the pop-up handles the click. */
  | { kind: 'show' };

interface CardViewProps {
  runtime: CardRuntime;
  def: CardDef;
  locale: Locale;
  mode: CardMode;
  cert?: CertView;
  /** Card width in px (sets the design's --w). */
  width: number;
  label: string;
}

/** Mounts one design card (DOM from cards.js) and wires its interaction for the given mode. */
export const CardView: React.FC<CardViewProps> = ({ runtime, def, locale, mode, cert, width, label }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onOpenRef = useRef<() => void>(() => {});
  if (mode.kind === 'cell') onOpenRef.current = mode.onOpen;
  const reduced = mode.kind === 'large' && mode.reduced;
  const certKey = cert ? JSON.stringify(cert) : '';

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const el: CardElement = runtime.create(def, locale, cert);
    el.style.setProperty('--w', `${width}px`);
    host.replaceChildren(el);
    if (mode.kind === 'cell') {
      runtime.attachTilt(el, 10, () => onOpenRef.current());
    } else if (mode.kind === 'large') {
      // Reduced motion: no drag, no flip; a click does nothing.
      runtime.attachTilt(el, 8, reduced ? () => {} : undefined);
    } else {
      runtime.attachTilt(el, 8, () => {});
    }
    runtime.fit(el);
    return () => {
      host.replaceChildren();
    };
    // Rebuild only when the card, language or certificate changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime, def, locale, certKey, width, mode.kind, reduced]);

  return (
    <div
      ref={hostRef}
      className="ach-card-host"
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
