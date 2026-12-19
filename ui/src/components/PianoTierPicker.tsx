import React, { useEffect, useState } from 'react';
import { STRINGS, type Locale } from '../i18n';
import type { PianoTierId } from '../types/music';
import { pianoTierHint, type PianoTierView } from '../utils/pianoTiers';

interface PianoTierPickerProps {
  locale: Locale;
  view: PianoTierView;
  onSelect: (id: PianoTierId) => void;
}

const FolderPath: React.FC<{ locale: Locale; dir: string }> = ({ locale, dir }) => {
  const t = STRINGS[locale];
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(dir);
      setCopied(true);
    } catch {
      // Clipboard blocked: the path can still be selected by hand.
    }
  };

  return (
    <div className="tier-path">
      <code>{dir}</code>
      <button type="button" className="pop-link-btn" onClick={() => void copy()}>
        {copied ? t.tierCopied : t.tierCopyPath}
      </button>
    </div>
  );
};

export const PianoTierPicker: React.FC<PianoTierPickerProps> = ({ locale, view, onSelect }) => {
  const t = STRINGS[locale];
  const { state } = view;
  if (!state) return null;
  const hint = pianoTierHint(view);

  return (
    <section className="tier-panel" aria-label={t.tierHeading}>
      <div className="tier-head">
        <span>{t.tierHeading}</span>
        {state.active === 'custom' && <strong>{t.tierCustom}</strong>}
      </div>

      <div className="tier-row">
        {state.tiers.map((tier) => {
          const active = state.active === tier.id;
          const loading = state.loading === tier.id;
          const note = loading
            ? t.tierLoadingTag
            : tier.installed
              ? t.tierNotes[tier.id]
              : t.tierNotInstalled;
          return (
            <button
              key={tier.id}
              type="button"
              className={`tier-btn${active ? ' active' : ''}${loading ? ' loading' : ''}${tier.installed ? '' : ' missing'}`}
              aria-pressed={active}
              aria-busy={loading}
              title={tier.name}
              onClick={() => onSelect(tier.id)}
            >
              <span>{t.tierLabels[tier.id]}</span>
              <small>{note}</small>
            </button>
          );
        })}
      </div>

      <div role="status">
        {hint && (
          <div className={`tier-hint${hint.kind === 'error' ? ' error' : ''}`}>
            {hint.kind === 'missing' && (
              <>
                <p>{t.tierMissing(t.tierLabels[hint.id], hint.file)}</p>
                <FolderPath locale={locale} dir={hint.dir} />
                <p>{t.tierMissingAlt}</p>
              </>
            )}
            {hint.kind === 'loading' && <p>{t.tierLoading(t.tierLabels[hint.id])}</p>}
            {hint.kind === 'error' && (
              <>
                <p>{hint.message}</p>
                {hint.dir && (
                  <>
                    <p>{t.tierFolder}</p>
                    <FolderPath locale={locale} dir={hint.dir} />
                  </>
                )}
              </>
            )}
            {hint.kind === 'custom' && <p>{t.tierCustomHint(hint.name)}</p>}
          </div>
        )}
      </div>
    </section>
  );
};
