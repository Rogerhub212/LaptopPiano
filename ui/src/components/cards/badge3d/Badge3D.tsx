import React, { useEffect, useRef, useState } from 'react';
import type { BadgeKind, CertView } from '../../../types/cards';
import { mountBadge } from './index';

interface Badge3DProps {
  kind: BadgeKind;
  cert: CertView;
  /** Reduced motion: turns only by hand or arrow keys. */
  reduced: boolean;
  label: string;
  /** Flat card shown while loading and whenever 3D is not available. */
  fallback: React.ReactNode;
}

/** 3D badge filling its parent (which must have a size). */
export const Badge3D: React.FC<Badge3DProps> = ({ kind, cert, reduced, label, fallback }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const certKey = JSON.stringify(cert);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const closed = new AbortController();
    const { signal } = closed;
    let dispose: (() => void) | null = null;
    mountBadge(host, { kind, cert, reduced, signal, onLost: () => setReady(false) }).then(
      (badge) => {
        if (signal.aborted) {
          badge.dispose();
          return;
        }
        dispose = badge.dispose;
        setReady(true);
      },
      (e: unknown) => {
        if ((e as Error | null)?.name !== 'AbortError') console.warn('3D badge unavailable:', e);
      },
    );
    return () => {
      closed.abort();
      dispose?.();
      setReady(false);
    };
    // `cert` by value: callers may build it on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, certKey, reduced]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', display: 'grid', placeItems: 'center' }}>
      {!ready && fallback}
      <div
        ref={hostRef}
        role="img"
        aria-label={label}
        tabIndex={0}
        style={{ position: 'absolute', inset: 0, visibility: ready ? 'visible' : 'hidden' }}
      />
    </div>
  );
};
