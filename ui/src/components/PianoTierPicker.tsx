import React, { useEffect, useId, useRef, useState } from 'react';
import { STRINGS, type Locale } from '../i18n';
import type { PianoDownloadId, PianoTierId } from '../types/music';
import {
  formatMegabytes,
  pianoDownloadCard,
  pianoTierHint,
  type PianoDownloadCard,
  type PianoTierView,
} from '../utils/pianoTiers';

interface PianoTierPickerProps {
  locale: Locale;
  view: PianoTierView;
  onSelect: (id: PianoTierId) => void;
  onDownload: (id: PianoDownloadId) => void;
  onCancelDownload: () => void;
  onRetry: () => Promise<void>;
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

const StartFailed: React.FC<{ locale: Locale; onRetry: () => Promise<void> }> = ({
  locale,
  onRetry,
}) => {
  const t = STRINGS[locale];
  const [retrying, setRetrying] = useState(false);

  const retry = async () => {
    setRetrying(true);
    await onRetry();
    setRetrying(false);
  };

  return (
    <section className="tier-panel" aria-label={t.tierHeading}>
      <div className="tier-head">
        <span>{t.tierHeading}</span>
      </div>
      <div className="tier-hint error" role="status">
        <p>{t.tierStartFailed}</p>
        <button
          type="button"
          className="pop-link-btn tier-retry"
          disabled={retrying}
          onClick={() => void retry()}
        >
          {retrying ? t.tierRetrying : t.tierRetry}
        </button>
      </div>
    </section>
  );
};

const DownloadProgress: React.FC<{
  locale: Locale;
  card: Extract<PianoDownloadCard, { kind: 'progress' }>;
  onCancel: () => void;
}> = ({ locale, card, onCancel }) => {
  const t = STRINGS[locale];
  const titleId = useId();
  const label = t.tierLabels[card.id];
  const total = formatMegabytes(card.total);

  return (
    <div className="tier-reveal">
      <div className="tier-card">
        <div className="tier-card-row">
          <span id={titleId} className="tier-card-title">
            {card.verifying ? t.tierVerifying(label) : t.tierDownloading(label)}
          </span>
          <span className="tier-percent">{card.percent}%</span>
        </div>
        <div
          className={`tier-track${card.verifying ? ' verifying' : ''}`}
          role="progressbar"
          aria-labelledby={titleId}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={card.percent}
        >
          <div style={{ transform: `scaleX(${card.percent / 100})` }} />
        </div>
        <div className="tier-card-row">
          <span className="tier-size">
            {card.verifying ? `${total} MB` : `${formatMegabytes(card.received)} / ${total} MB`}
          </span>
          <button type="button" className="pop-link-btn" onClick={onCancel}>
            {t.tierDownloadCancel}
          </button>
        </div>
      </div>
    </div>
  );
};

const DownloadFailed: React.FC<{
  locale: Locale;
  card: Extract<PianoDownloadCard, { kind: 'failed' }>;
  onRetry: () => void;
}> = ({ locale, card, onRetry }) => {
  const t = STRINGS[locale];
  const label = t.tierLabels[card.id];

  return (
    <div className="tier-reveal">
      <div className="tier-card failed">
        <div className="tier-card-row">
          <span className="tier-card-title">{t.tierDownloadFailed(label)}</span>
          <button type="button" className="pop-link-btn" onClick={onRetry}>
            {t.tierRetry}
          </button>
        </div>
        <p>{card.message}</p>
        <details>
          <summary>{t.tierManual}</summary>
          <p>{t.tierManualSteps(label, card.file)}</p>
          <FolderPath locale={locale} dir={card.dir} />
          <p>{t.tierManualAlt}</p>
        </details>
      </div>
    </div>
  );
};

export const PianoTierPicker: React.FC<PianoTierPickerProps> = ({
  locale,
  view,
  onSelect,
  onDownload,
  onCancelDownload,
  onRetry,
}) => {
  const t = STRINGS[locale];
  const noteId = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  const { state } = view;
  if (!state) return view.failed ? <StartFailed locale={locale} onRetry={onRetry} /> : null;
  const hint = pianoTierHint(view);
  const card = pianoDownloadCard(state);
  const progress = card?.kind === 'progress' ? card : null;

  // Cancel and Retry disappear when clicked, so hand the focus to the tier they were about.
  const focusTier = (id: PianoTierId) => {
    rowRef.current?.querySelector<HTMLButtonElement>(`[data-tier="${id}"]`)?.focus();
  };

  let announcement = '';
  if (progress) {
    const label = t.tierLabels[progress.id];
    announcement = progress.verifying ? t.tierVerifying(label) : t.tierDownloading(label);
  } else if (card?.kind === 'failed') {
    announcement = `${t.tierDownloadFailed(t.tierLabels[card.id])} ${card.message}`;
  }

  return (
    <section className="tier-panel" aria-label={t.tierHeading}>
      <div className="tier-head">
        <span>{t.tierHeading}</span>
        {state.active === 'custom' && <strong>{t.tierCustom}</strong>}
      </div>

      <div className="tier-row" ref={rowRef}>
        {state.tiers.map((tier) => {
          const { id } = tier;
          const label = t.tierLabels[id];
          const loading = state.loading === id;

          if (id !== 'plus' && !tier.installed && !loading) {
            const current = progress?.id === id;
            const waiting = progress !== null && !current;
            const size = formatMegabytes(tier.sizeBytes);
            return (
              <button
                key={id}
                type="button"
                data-tier={id}
                className={`tier-btn missing${current ? ' loading' : ''}${waiting ? ' waiting' : ''}`}
                aria-busy={current}
                aria-disabled={progress !== null}
                aria-describedby={waiting ? noteId : undefined}
                title={
                  waiting
                    ? t.tierDownloadWait(label, t.tierLabels[progress.id])
                    : current
                      ? undefined
                      : t.tierDownloadTitle(label, size)
                }
                onClick={() => {
                  if (!progress) onDownload(id);
                }}
              >
                <span>{label}</span>
                {current ? (
                  <small>{progress.verifying ? t.tierVerifyingTag : t.tierDownloadingTag}</small>
                ) : (
                  <small>
                    {!waiting && <span>{t.tierDownload} </span>}
                    <span>{size} MB</span>
                  </small>
                )}
              </button>
            );
          }

          const active = state.active === id;
          return (
            <button
              key={id}
              type="button"
              data-tier={id}
              className={`tier-btn${active ? ' active' : ''}${loading ? ' loading' : ''}`}
              aria-pressed={active}
              aria-busy={loading}
              title={tier.name}
              onClick={() => onSelect(id)}
            >
              <span>{label}</span>
              <small>{loading ? t.tierLoadingTag : t.tierNotes[id]}</small>
            </button>
          );
        })}
      </div>

      {progress && (
        <>
          <DownloadProgress
            locale={locale}
            card={progress}
            onCancel={() => {
              onCancelDownload();
              focusTier(progress.id);
            }}
          />
          <div className="tier-hint" id={noteId}>
            <p>{t.tierDownloadNote}</p>
            {progress.waiting && (
              <p>
                {t.tierDownloadWait(t.tierLabels[progress.waiting], t.tierLabels[progress.id])}
              </p>
            )}
          </div>
        </>
      )}
      {card?.kind === 'failed' && (
        <DownloadFailed
          locale={locale}
          card={card}
          onRetry={() => {
            onDownload(card.id);
            focusTier(card.id);
          }}
        />
      )}

      {/* Only changes with the phase, so screen readers do not read out every percent. */}
      <div className="tier-announce" role="status">
        {announcement}
      </div>

      <div role="status">
        {hint && (
          <div className={`tier-hint${hint.kind === 'error' ? ' error' : ''}`}>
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
            {hint.kind === 'paused' && <p>{t.tierDownloadPaused(t.tierLabels[hint.id])}</p>}
            {hint.kind === 'custom' && <p>{t.tierCustomHint(hint.name)}</p>}
          </div>
        )}
      </div>
    </section>
  );
};
