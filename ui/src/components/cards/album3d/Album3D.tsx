import React, { useEffect, useRef, useState } from 'react';
import { isAlbumKey } from './data';
import { mountAlbum, type MountAlbumOptions, type MountedAlbum } from './index';

export interface Album3DProps extends Omit<MountAlbumOptions, 'onLost'> {
  /** Esc on the closed album, or the exit button. */
  onClose: () => void;
  /** Shown instead when 3D cannot start or its context is lost. */
  fallback: React.ReactNode;
}

const EXIT: React.CSSProperties = {
  position: 'absolute', top: 20, right: 24, padding: '9px 20px', borderRadius: 6, cursor: 'pointer',
  border: '1px solid rgba(226,176,78,.45)', background: 'rgba(12,12,14,.7)', color: '#e6c472',
  fontSize: 14, letterSpacing: 2, fontFamily: 'inherit',
};
const CENTER: React.CSSProperties = { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' };

/** The 3D album; fills its parent and takes the keyboard while mounted. */
export const Album3D: React.FC<Album3DProps> = (props) => {
  const { cards, cert, locale, strings, reduced, sign, fallback } = props;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const albumRef = useRef<MountedAlbum | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const dataKey = JSON.stringify([cards, cert, strings]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let gone = false;
    setState('loading');
    const { cards: c, cert: ct, strings: s } = propsRef.current;
    mountAlbum(host, {
      cards: c, cert: ct, strings: s, locale, reduced, sign,
      noteOn: (midi, velocity) => propsRef.current.noteOn(midi, velocity),
      noteOff: (midi) => propsRef.current.noteOff(midi),
      onLost: () => {
        albumRef.current = null;
        if (!gone) setState('failed');
      },
    }).then(
      (album) => {
        if (gone) return album.dispose();
        albumRef.current = album;
        setState('ready');
      },
      (err) => {
        if (gone) return;
        console.warn('3D album unavailable:', err);
        setState('failed');
      },
    );
    return () => {
      gone = true;
      albumRef.current?.dispose();
      albumRef.current = null;
    };
  }, [dataKey, locale, reduced, sign]);

  // The album handles its own keys once it is up; before that, and for the last Esc, this does.
  useEffect(() => {
    const taken = new Set<string>();
    const onDown = (e: KeyboardEvent) => {
      const album = albumRef.current;
      if (!isAlbumKey(e)) return;
      if (album && (e.key !== 'Escape' || album.isOpen || album.isBack)) return;
      e.stopImmediatePropagation();
      const again = e.repeat || taken.has(e.code);
      taken.add(e.code);
      if (e.key !== 'Escape' || again) return;
      e.preventDefault();
      propsRef.current.onClose();
    };
    const onUp = (e: KeyboardEvent) => {
      if (taken.delete(e.code)) e.stopImmediatePropagation();
    };
    const onBlur = () => taken.clear();
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // A focused field behind the album would keep the letters: take focus, give it back on close.
  useEffect(() => {
    const before = document.activeElement;
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={strings.title}
      tabIndex={-1}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', outline: 'none', background: '#060607', color: '#d8d4cc' }}
    >
      <div ref={hostRef} style={{ position: 'absolute', inset: 0, visibility: state === 'failed' ? 'hidden' : 'visible' }} />
      {state === 'loading' && <div role="status" style={CENTER}>{strings.loading}</div>}
      {state === 'failed' && <div style={CENTER}>{fallback}</div>}
      <button type="button" style={EXIT} onClick={() => propsRef.current.onClose()}>{strings.exit}</button>
    </div>
  );
};
