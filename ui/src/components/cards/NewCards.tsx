import React, { useEffect, useState } from 'react';
import { STRINGS, type Locale } from '../../i18n';
import type { AchievementEntry, SongRecord } from '../../types/records';
import { cardDef } from './cardFlow';
import { prismRecord, useCardRuntime } from './CardAlbum';
import { prefersReducedMotion } from './cardRuntime';
import { CardView } from './CardView';

interface NewCardsProps {
  locale: Locale;
  /** New card ids of this run, album order. */
  ids: string[];
  achievements: Record<string, AchievementEntry>;
  songs: Record<string, SongRecord>;
}

const WIDTH = 150;
/** First flip waits for the result card to settle; then one card at a time. */
const FIRST_DELAY_MS = 500;
const STEP_MS = 1500; // 1.2 s flip + a beat
const STEP_REDUCED_MS = 500; // 0.4 s fade + a beat

/** Result page: this run's new cards under the A card, revealed one after another. */
export const NewCards: React.FC<NewCardsProps> = ({ locale, ids, achievements, songs }) => {
  const c = STRINGS[locale].cards;
  const { runtime } = useCardRuntime(locale);
  const [shown, setShown] = useState(0);
  const reduced = prefersReducedMotion();
  const idsKey = ids.join(',');

  useEffect(() => {
    setShown(0);
  }, [idsKey]);

  useEffect(() => {
    if (!runtime || shown >= ids.length) return;
    const delay = shown === 0 ? FIRST_DELAY_MS : reduced ? STEP_REDUCED_MS : STEP_MS;
    const id = window.setTimeout(() => setShown((n) => n + 1), delay);
    return () => window.clearTimeout(id);
  }, [runtime, shown, ids.length, reduced]);

  if (ids.length === 0) return null;
  return (
    <div className="result-newcards" aria-live="polite">
      <p className="result-newcards-title">{c.newCards(ids.length)}</p>
      <div className="result-newcards-row">
        {runtime &&
          ids.map((id, i) => {
            const def = cardDef(id);
            if (!def) return null;
            return (
              <CardView
                key={id}
                runtime={runtime}
                def={def}
                locale={locale}
                width={WIDTH}
                rec={def.tier === 'prism' ? prismRecord(locale, achievements[id], songs) : undefined}
                label={c.cardAria(def.no, def.name[locale])}
                mode={{ kind: 'reveal', reveal: i < shown, reduced }}
              />
            );
          })}
      </div>
    </div>
  );
};
