import React, { useEffect, useMemo, useState } from 'react';
import { STRINGS, type Locale } from '../../i18n';
import type { CardDef } from '../../types/cards';
import type { AchievementEntry, SongRecord } from '../../types/records';
import { cardDef, sortForPopup } from './cardFlow';
import { loadCardRuntime, type CardRuntime } from './cardRuntime';
import { CardView } from './CardView';
import { certView } from './certView';

interface ResultCardsSummaryProps {
  locale: Locale;
  cardIds: string[];
  isPending: (id: string) => boolean;
  achievements: Record<string, AchievementEntry>;
  songs: Record<string, SongRecord>;
}

export const ResultCardsSummary: React.FC<ResultCardsSummaryProps> = ({
  locale,
  cardIds,
  isPending,
  achievements,
  songs,
}) => {
  const [runtime, setRuntime] = useState<CardRuntime | null>(null);
  useEffect(() => {
    let alive = true;
    loadCardRuntime(locale).then(
      (rt) => {
        if (alive) setRuntime(rt);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [locale]);

  const defs = useMemo(
    () =>
      sortForPopup(cardIds)
        .map((id) => cardDef(id))
        .filter((def): def is CardDef => Boolean(def)),
    [cardIds],
  );
  if (defs.length === 0) return null;

  const c = STRINGS[locale].cards;
  const visibleDefs: CardDef[] = [];
  let pendingGold = 0;
  let pendingPrism = 0;
  for (const def of defs) {
    if (def.tier === 'gold' && isPending(def.id)) {
      pendingGold += 1;
    } else if (def.tier === 'prism' && isPending(def.id)) {
      pendingPrism += 1;
    } else {
      visibleDefs.push(def);
    }
  }

  const compact = defs.length >= 7;
  const miniW = compact ? 26 : 34;

  return (
    <div className={`result-cards-summary${compact ? ' compact' : ''}`} data-testid="result-cards-summary">
      <p className="result-gotcards">{c.overviewTitle(defs.length, true)}</p>
      <div className="result-summary-grid">
        {visibleDefs.map((def) => (
          <div key={def.id} className={`result-summary-item tier-${def.tier}`} data-card-id={def.id}>
            <div className="result-summary-face" aria-hidden="true">
              {runtime ? (
                <CardView
                  runtime={runtime}
                  def={def}
                  locale={locale}
                  mode={{ kind: 'show' }}
                  cert={certView(def, achievements[def.id], songs, locale)}
                  width={miniW}
                  label={def.name[locale]}
                />
              ) : (
                <div className="result-summary-fallback" />
              )}
            </div>
            <div className="result-summary-meta">
              <span className="result-summary-name">{def.name[locale]}</span>
              <span className={`result-summary-tier ${def.tier}`}>{c.tiers[def.tier]}</span>
            </div>
          </div>
        ))}
        {pendingGold > 0 && (
          <div className="result-summary-item mystery tier-gold" data-testid="result-summary-mystery-gold">
            <span className="result-summary-mystery-dot gold" aria-hidden="true" />
            <span className="result-summary-mystery-text">{c.moreTierCards('gold', pendingGold)}</span>
          </div>
        )}
        {pendingPrism > 0 && (
          <div className="result-summary-item mystery tier-prism" data-testid="result-summary-mystery-prism">
            <span className="result-summary-mystery-dot prism" aria-hidden="true" />
            <span className="result-summary-mystery-text">{c.moreTierCards('prism', pendingPrism)}</span>
          </div>
        )}
      </div>
    </div>
  );
};
