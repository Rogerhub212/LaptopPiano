import React from 'react';
import type { LayoutMode } from '../types/music';
import type { PedalCueState } from '../utils/waterfallRenderer';

interface PedalFooterProps {
  pedalDown: boolean;
  pedalCue: PedalCueState;
  autoPedal: boolean;
  onPedalChange: (down: boolean) => void;
  layout: LayoutMode;
  audioStatus: string;
}

export const PedalFooter: React.FC<PedalFooterProps> = ({
  pedalDown,
  pedalCue,
  autoPedal,
  onPedalChange,
  layout,
  audioStatus,
}) => {
  const layoutLabel =
    layout === 'flow'
      ? '顺手律动 8 键 (ASDF · JKL;)'
      : layout === '36'
        ? '36 键原声模式'
        : '21 键入门模式';

  const shouldPromptHold = !autoPedal && pedalCue === 'hold' && !pedalDown;
  const shouldPromptLift = !autoPedal && pedalCue === 'lift' && pedalDown;

  let pedalText = 'SPACE 延音踏板（按住踩下）';
  if (autoPedal) {
    pedalText = pedalDown ? '自动延音踏板 · 延音中' : '自动延音踏板 · 换踏板';
  } else if (shouldPromptHold) {
    pedalText = '按住 SPACE 踩延音踏板';
  } else if (shouldPromptLift) {
    pedalText = '轻抬 SPACE 换踏板';
  } else if (pedalDown) {
    pedalText = '延音中 · 小节末轻抬换踏板';
  }

  return (
    <footer className="pedal-footer">
      <span className="footer-hint">
        左缘金色条 = 踩住空格延音 · 断口 = 轻抬换踏板
      </span>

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
        {layoutLabel} · {audioStatus}
      </span>
    </footer>
  );
};
