import React from 'react';
import { STRINGS, type Locale } from '../i18n';

interface WaterfallStageProps {
  locale: Locale;
  wrapRef: React.RefObject<HTMLDivElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  timeCurRef: React.RefObject<HTMLSpanElement | null>;
  seekRef: React.RefObject<HTMLInputElement | null>;
  title: string;
  subtitle: string;
  effectiveBpm: number;
  combo: number;
  judgeText: string | null;
  totalTimeFormatted: string;
  onSeek: (ratio: number) => void;
}

export const WaterfallStage: React.FC<WaterfallStageProps> = ({
  locale,
  wrapRef,
  canvasRef,
  timeCurRef,
  seekRef,
  title,
  subtitle,
  effectiveBpm,
  combo,
  judgeText,
  totalTimeFormatted,
  onSeek,
}) => {
  const t = STRINGS[locale];

  return (
    <>
      <div className="waterfall-wrap" ref={wrapRef}>
        <canvas className="waterfall-canvas" ref={canvasRef} />

        {/* Frameless Editorial HUD */}
        <div className="hud-overlay">
          <div className="hud-left">
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          <div className="hud-right">
            <div className={`metric combo${combo >= 2 ? ' visible' : ''}`}>
              <span className="num">{combo}</span>
              <span className="unit">{t.comboUnit}</span>
            </div>
            <div className="metric">
              <span className="num">{effectiveBpm}</span>
              <span className="unit">{t.bpmUnit}</span>
            </div>
          </div>
        </div>

        <div className={`judge-label${judgeText ? ' show' : ''}`}>
          {judgeText ?? ''}
        </div>
      </div>

      <div className="scrubber">
        <span ref={timeCurRef}>0:00</span>
        <input
          ref={seekRef}
          type="range"
          min={0}
          max={1000}
          defaultValue={0}
          onChange={(e) => onSeek(parseFloat(e.target.value) / 1000)}
        />
        <span>{totalTimeFormatted}</span>
      </div>
    </>
  );
};
