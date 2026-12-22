import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { STRINGS, type Locale } from '../../i18n';
import type { CardDef } from '../../types/cards';
import type { AchievementEntry, SongRecord } from '../../types/records';
import { CARD_DEFS } from '../../utils/cards';
import { Album3D } from './album3d/Album3D';
import { ALBUM_STRINGS } from './album3d/strings';
import { Badge3D } from './badge3d/Badge3D';
import { TIERS, albumStats, cardDef, progressLabel } from './cardFlow';
import { loadCardRuntime, prefersReducedMotion, type CardRuntime } from './cardRuntime';
import { CardView } from './CardView';
import { ALBUM_SIGNATURE, albumCardList, certView, pad3, unlockDate } from './certView';

interface CardAlbumProps {
  locale: Locale;
  achievements: Record<string, AchievementEntry>;
  songs: Record<string, SongRecord>;
  onClose: () => void;
  /** Keys of the 3D album, played with the current piano sound. */
  noteOn: (midi: number, velocity: number) => void;
  noteOff: (midi: number) => void;
}

const CELL_W = 132;
const LARGE_W = 340;
/** The 36 numbered cards; 全册 has its own entry above them. */
const NUMBERED = CARD_DEFS.filter((def) => def.displayNo !== null).sort((a, b) => a.order - b.order);
const COMPLETE = cardDef('card_36')!;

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

export const CardAlbum: React.FC<CardAlbumProps> = ({
  locale,
  achievements,
  songs,
  onClose,
  noteOn,
  noteOff,
}) => {
  const c = STRINGS[locale].cards;
  const { runtime, failed } = useCardRuntime(locale);
  const [open, setOpen] = useState<CardDef | null>(null);
  const reduced = prefersReducedMotion();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openRef = useRef<CardDef | null>(null);
  openRef.current = open;
  const complete = achievements[COMPLETE.id];
  const stats = useMemo(() => albumStats(Object.keys(achievements)), [achievements]);

  const opener = useRef<Element | null>(null);
  const show = (def: CardDef) => {
    opener.current = document.activeElement;
    setOpen(def);
  };
  // Focus goes back to the card that was opened.
  useEffect(() => {
    if (open) return;
    const back = opener.current;
    (back instanceof HTMLElement && back.isConnected ? back : closeRef.current)?.focus();
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      // Still the press that closed a layer above.
      if (e.repeat) return;
      if (openRef.current) setOpen(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const cards = useMemo(() => albumCardList(achievements, locale), [achievements, locale]);

  const flatCard = (def: CardDef) =>
    runtime ? (
      <CardView
        runtime={runtime}
        def={def}
        locale={locale}
        width={LARGE_W}
        cert={certView(def, achievements[def.id], songs, locale)}
        label={def.displayNo === null ? def.name[locale] : c.cardAria(def.displayNo, def.name[locale])}
        mode={{ kind: 'large', reduced }}
      />
    ) : (
      <p className="album-view-hint">{failed ? c.loadFailed : def.name[locale]}</p>
    );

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
        <div className={`album-complete${complete ? ' owned' : ''}`}>
          <div>
            <b>{COMPLETE.name[locale]}</b>
            <span>{complete ? unlockDate(complete) : COMPLETE.how[locale]}</span>
          </div>
          {complete && (
            <button type="button" onClick={() => show(COMPLETE)}>
              {c.openComplete}
            </button>
          )}
        </div>
        <div className="album-grid">
          {NUMBERED.map((def) => {
            const no = def.displayNo!;
            const entry = achievements[def.id];
            if (entry && def.badge) {
              return (
                <button
                  key={def.id}
                  type="button"
                  className="album-badge"
                  style={{ width: CELL_W }}
                  aria-label={c.cardAria(no, def.name[locale])}
                  onClick={() => show(def)}
                >
                  <img src={`/badges/${def.badge}-still.webp`} alt="" draggable={false} />
                  <b>{def.name[locale]}</b>
                  <span>{pad3(no)} / {pad3(NUMBERED.length)}</span>
                </button>
              );
            }
            if (!entry || !runtime) {
              return (
                <div
                  key={def.id}
                  className={`slot album-slot${entry ? ' owned-loading' : ''}`}
                  style={{ '--w': `${CELL_W}px` } as React.CSSProperties}
                  aria-label={entry ? c.cardAria(no, def.name[locale]) : c.slotAria(no, def.how[locale])}
                  role="img"
                >
                  <b>No.{pad3(no)}</b>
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
                label={c.cardAria(no, def.name[locale])}
                mode={{ kind: 'cell', onOpen: () => show(def) }}
              />
            );
          })}
        </div>
      </section>

      {/* Portal: the album backdrop's backdrop-filter would otherwise pin this "fixed" layer to it. */}
      {open === COMPLETE &&
        createPortal(
          <div className="album-3d">
            <Album3D
              cards={cards}
              cert={{ date: unlockDate(complete) }}
              locale={locale}
              strings={ALBUM_STRINGS[locale]}
              reduced={reduced}
              sign={ALBUM_SIGNATURE}
              noteOn={noteOn}
              noteOff={noteOff}
              onClose={() => setOpen(null)}
              fallback={flatCard(COMPLETE)}
            />
          </div>,
          document.body,
        )}
      {open &&
        open !== COMPLETE &&
        createPortal(
          <div
            className="album-view"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setOpen(null);
            }}
          >
            <div className="album-view-inner">
              {open.badge ? (
                <div className="album-view-badge">
                  <Badge3D
                    kind={open.badge}
                    cert={certView(open, achievements[open.id], songs, locale)}
                    reduced={reduced}
                    label={c.cardAria(open.displayNo!, open.name[locale])}
                    fallback={flatCard(open)}
                  />
                </div>
              ) : (
                flatCard(open)
              )}
              {open.badge && (
                <div className="album-view-title">
                  <h3>{open.name[locale]}</h3>
                  <p>{open.how[locale]}</p>
                </div>
              )}
              <p className="album-view-hint">
                {open.badge ? c.badgeHint : reduced ? c.viewHintReduced : c.viewHint}
              </p>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
