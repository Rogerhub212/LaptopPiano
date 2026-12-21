import React from 'react';
import { STRINGS, localizeAudioStatus, type Locale } from '../i18n';
import type { LayoutMode } from '../types/music';
import type { PedalCueState } from '../utils/waterfallRenderer';

interface PedalFooterProps {
  locale: Locale;
  pedalDown: boolean;
  pedalCue: PedalCueState;
  autoPedal: boolean;
  onPedalChange: (down: boolean) => void;
  layout: LayoutMode;
  audioStatus: string;
  /** 随心弹: no waterfall, so the practice hint about its gold ribbon is hidden. */
  freestyle?: boolean;
}

export const PedalFooter: React.FC<PedalFooterProps> = ({
  locale,
  pedalDown,
  pedalCue,
  autoPedal,
  onPedalChange,
  layout,
  audioStatus,
  freestyle = false,
}) => {
  const t = STRINGS[locale];
  const layoutLabel = t.footerLayout[layout];
  const localizedAudioStatus = localizeAudioStatus(audioStatus, locale);

  const shouldPromptHold = !autoPedal && pedalCue === 'hold' && !pedalDown;
  const shouldPromptLift = !autoPedal && pedalCue === 'lift' && pedalDown;

  let pedalText = t.pedalDefault;
  if (autoPedal) {
    pedalText = pedalDown ? t.pedalAutoActive : t.pedalAutoRefresh;
  } else if (shouldPromptHold) {
    pedalText = t.pedalPromptHold;
  } else if (shouldPromptLift) {
    pedalText = t.pedalPromptLift;
  } else if (pedalDown) {
    pedalText = t.pedalSustaining;
  }

  return (
    <footer className="pedal-footer">
      <span className="footer-hint">{freestyle ? '' : t.footerLeftHint}</span>

      <button
        type="button"
        className={`pedal-pill${pedalDown ? ' down' : ''}${shouldPromptHold ? ' cue-hold' : ''}${shouldPromptLift ? ' cue-lift' : ''}`}
        onMouseDown={() => onPedalChange(true)}
        onMouseUp={() => onPedalChange(false)}
        onMouseLeave={() => {
          if (pedalDown) onPedalChange(false);
        }}
      >
        <span className="pedal-dot" />
        <span>{pedalText}</span>
      </button>

      <span className="footer-hint">
        {layoutLabel} · {localizedAudioStatus}
      </span>
    </footer>
  );
};
