import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { STRINGS, type Locale } from '../../i18n';
import type { CardDef } from '../../types/cards';
import type { AchievementEntry, SongRecord } from '../../types/records';
import { CARD_DEFS } from '../../utils/cards';
import { certView, pad3 } from './certView';
import { TIERS, albumStats, progressLabel } from './cardFlow';
import { loadCardRuntime, prefersReducedMotion, type CardRuntime } from './cardRuntime';
import { CardView } from './CardView';

interface CardAlbumProps {
  locale: Locale;
  achievements: Record<string, AchievementEntry>;
  songs: Record<string, SongRecord>;
  onClose: () => void;
}

const CELL_W = 132;
const LARGE_W = 340;
/** Hook: loads the card runtime once; `failed` when cards.js could not load. */
export function useCardRuntime(locale: Locale): { runtime: CardRuntime | null; failed: boolean } {
  const [runtime, setRuntime] = useState<CardRuntime | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    loadCardRuntime(locale).then(
      (rt) => alive && setRuntime(rt),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [locale]);
  return { runtime, failed };
}

export const CardAlbum: React.FC<CardAlbumProps> = ({ locale, achievements, songs, onClose }) => {
  const c = STRINGS[locale].cards;
  const { runtime, failed } = useCardRuntime(locale);
  const [open, setOpen] = useState<CardDef | null>(null);
  const reduced = prefersReducedMotion();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openRef = useRef<CardDef | null>(null);
  openRef.current = open;
  const stats = useMemo(() => albumStats(Object.keys(achievements)), [achievements]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (openRef.current) setOpen(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="album-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="album" role="dialog" aria-modal="true" aria-labelledby="album-title">
        <header className="album-head">
          <h2 id="album-title" className="album-title">
            {c.albumTitle}
          </h2>
          <span className="album-progress" aria-label={c.progressAria(stats.owned, stats.total)}>
            {progressLabel(stats)}
          </span>
          <button ref={closeRef} type="button" className="album-close" aria-label={c.close} onClick={onClose}>
            ×
          </button>
        </header>
        <div className="album-tiers">
          {TIERS.map((tier) => (
            <span key={tier} className={`album-tier ${tier}`}>
              <i aria-hidden="true" />
              {c.tiers[tier]} {stats.byTier[tier].owned} / {stats.byTier[tier].total}
            </span>
          ))}
          <span className="album-hint">{failed ? c.loadFailed : c.albumHint}</span>
        </div>
        <div className="album-grid">
          {CARD_DEFS.map((def) => {
            const entry = achievements[def.id];
            if (!entry || !runtime) {
              return (
                <div
                  key={def.id}
                  className={`slot album-slot${entry ? ' owned-loading' : ''}`}
                  style={{ '--w': `${CELL_W}px` } as React.CSSProperties}
                  aria-label={entry ? c.cardAria(def.order, def.name[locale]) : c.slotAria(def.order, def.how[locale])}
                  role="img"
                >
                  <b>No.{pad3(def.order)}</b>
                  <span>{entry ? def.name[locale] : def.how[locale]}</span>
                </div>
              );
            }
            return (
              <CardView
                key={def.id}
                runtime={runtime}
                def={def}
                locale={locale}
                width={CELL_W}
                cert={certView(def, entry, songs, locale)}
                label={c.cardAria(def.order, def.name[locale])}
                mode={{ kind: 'cell', onOpen: () => setOpen(def) }}
              />
            );
          })}
        </div>
      </section>

      {/* Portal: the album backdrop's backdrop-filter would otherwise pin this "fixed" layer to it. */}
      {open && runtime && createPortal(
        <div
          className="album-view"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(null);
          }}
        >
          <div className="album-view-inner">
            <CardView
              runtime={runtime}
              def={open}
              locale={locale}
              width={LARGE_W}
              cert={certView(open, achievements[open.id], songs, locale)}
              label={c.cardAria(open.order, open.name[locale])}
              mode={{ kind: 'large', reduced }}
            />
            <p className="album-view-hint">{reduced ? c.viewHintReduced : c.viewHint}</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
