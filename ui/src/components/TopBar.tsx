import React, { useEffect, useRef, useState } from 'react';
import audio from '../constants/audio.json';
import { STRINGS, type Locale } from '../i18n';
import type { AudioSettings, HarmonyMode, LayoutMode, PlayMode, TrackInfo } from '../types/music';
import { formatTakeClock } from '../utils/freestyleSettings';
import type { FreestylePanel } from './FreestyleDrawer';
import {
  AccompIcon,
  BrandNoteIcon,
  MenuIcon,
  MetronomeIcon,
  RestartIcon,
  SlidersIcon,
} from './Icons';

export type AppMode = 'practice' | 'freestyle';
export type RecPhase = 'idle' | 'countin' | 'rec' | 'saving';

/** Top-bar controls that only exist in 随心弹. */
export interface FreestyleBarProps {
  recPhase: RecPhase;
  recElapsedMs: number;
  onRecord: () => void;
  onStopRecord: () => void;
  panel: FreestylePanel | null;
  onTogglePanel: (panel: FreestylePanel) => void;
  settingsBtnRef: React.RefObject<HTMLButtonElement | null>;
  worksBtnRef: React.RefObject<HTMLButtonElement | null>;
}

const LAYOUT_CYCLE: LayoutMode[] = ['flow', '21', '36', 'cluster'];

interface TopBarProps {
  appMode: AppMode;
  onAppModeChange: (mode: AppMode) => void;
  freestyle: FreestyleBarProps;
  locale: Locale;
  onToggleLocale: () => void;
  /** Opens the achievement card album (both modes). */
  onOpenAlbum: () => void;
  mode: PlayMode;
  onModeChange: (mode: PlayMode) => void;
  autoAccomp: boolean;
  onToggleAutoAccomp: () => void;
  metronome: boolean;
  onToggleMetronome: () => void;
  playing: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onToggleSidebar: () => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  lookahead: number;
  onLookaheadChange: (lookahead: number) => void;
  audioSettings: AudioSettings;
  onAudioSettingsChange: (next: AudioSettings) => void;
  layout: LayoutMode;
  onLayoutChange: (layout: LayoutMode) => void;
  harmonyMode: HarmonyMode;
  onHarmonyModeChange: (mode: HarmonyMode) => void;
  ergoOverlap: boolean;
  onToggleErgoOverlap: () => void;
  showAccompBars: boolean;
  onToggleShowAccompBars: () => void;
  forgivingWait: boolean;
  onToggleForgivingWait: () => void;
  autoPedal: boolean;
  onToggleAutoPedal: () => void;
  flowKeyLabels: string[];
  capturingFlowLane: number | null;
  onStartCaptureFlowLane: (lane: number | null) => void;
  onResetFlowKeys: () => void;
  tracks: TrackInfo[];
  selectedTrack: number | null;
  onSelectTrack: (trackIndex: number | null) => void;
}

const MODE_IDS: PlayMode[] = ['wait', 'follow', 'demo'];

export const TopBar: React.FC<TopBarProps> = ({
  locale,
  onToggleLocale,
  onOpenAlbum,
  mode,
  onModeChange,
  autoAccomp,
  onToggleAutoAccomp,
  metronome,
  onToggleMetronome,
  playing,
  onTogglePlay,
  onRestart,
  onToggleSidebar,
  speed,
  onSpeedChange,
  lookahead,
  onLookaheadChange,
  audioSettings,
  onAudioSettingsChange,
  layout,
  onLayoutChange,
  harmonyMode,
  onHarmonyModeChange,
  ergoOverlap,
  onToggleErgoOverlap,
  showAccompBars,
  onToggleShowAccompBars,
  forgivingWait,
  onToggleForgivingWait,
  autoPedal,
  onToggleAutoPedal,
  flowKeyLabels,
  capturingFlowLane,
  onStartCaptureFlowLane,
  onResetFlowKeys,
  tracks,
  selectedTrack,
  onSelectTrack,
  appMode,
  onAppModeChange,
  freestyle,
}) => {
  const t = STRINGS[locale];
  const fs = t.freestyle;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popRef.current &&
        !popRef.current.contains(target) &&
        btnRef.current &&
        !btnRef.current.contains(target)
      ) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [settingsOpen]);

  const flowTag =
    lookahead >= 4.4
      ? t.flowTags.relaxed
      : lookahead >= 3.6
        ? t.flowTags.smooth
        : t.flowTags.compact;

  return (
    <header className="topbar">
      <button
        type="button"
        className="ctrl-btn"
        title={t.toggleSidebarTitle}
        onClick={onToggleSidebar}
      >
        <MenuIcon />
      </button>

      <div className="brand">
        <span className="brand-mark">
          <BrandNoteIcon />
        </span>
        <span>LaptopPiano</span>
      </div>

      <div className="v-sep" />

      <div className="tabs app-switch" role="group" aria-label={fs.appSwitchTitle} title={fs.appSwitchTitle}>
        {(['practice', 'freestyle'] as const).map((m) => (
          <button
            key={m}
            type="button"
            className={`tab-btn${appMode === m ? ' active' : ''}`}
            aria-pressed={appMode === m}
            data-app-mode={m}
            onClick={() => {
              if (m !== appMode) onAppModeChange(m);
            }}
          >
            {m === 'practice' ? fs.appPractice : fs.appFreestyle}
          </button>
        ))}
      </div>

      {appMode === 'practice' ? (
        <>
          <div className="tabs">
            {MODE_IDS.map((mId) => (
              <button
                key={mId}
                type="button"
                className={`tab-btn${mode === mId ? ' active' : ''}`}
                onClick={() => onModeChange(mId)}
              >
                {t.modes[mId]}
              </button>
            ))}
          </div>

          <div className="spacer" />

          <button
            type="button"
            className={`ctrl-btn${layout === 'flow' ? ' active' : ''}`}
            title={t.layoutCycleTitle}
            onClick={() => {
              onLayoutChange(LAYOUT_CYCLE[(LAYOUT_CYCLE.indexOf(layout) + 1) % LAYOUT_CYCLE.length]);
            }}
          >
            <span>{t.layouts[layout]}</span>
          </button>

          <button
            type="button"
            className={`ctrl-btn${harmonyMode !== 'off' ? ' active' : ''}`}
            title={t.harmonyCycleTitle}
            onClick={() => {
              const next: HarmonyMode =
                harmonyMode === 'soft' ? 'rich' : harmonyMode === 'rich' ? 'off' : 'soft';
              onHarmonyModeChange(next);
            }}
          >
            <span>{t.harmonyShort[harmonyMode]}</span>
          </button>

          <button
            type="button"
            className={`ctrl-btn${autoAccomp ? ' active' : ''}`}
            title={t.autoAccompTitle}
            aria-label={t.autoAccomp}
            onClick={onToggleAutoAccomp}
          >
            <AccompIcon />
            <span className="tb-label">{t.autoAccomp}</span>
          </button>

          <button
            type="button"
            className={`ctrl-btn${audioSettings.accomp_mode === 'band' ? ' active' : ''}`}
            title={t.accompModeTitle}
            onClick={() =>
              onAudioSettingsChange({
                ...audioSettings,
                accomp_mode: audioSettings.accomp_mode === 'band' ? 'piano' : 'band',
              })
            }
          >
            <span>{audioSettings.accomp_mode === 'band' ? t.accompBand : t.accompPiano}</span>
          </button>

          <button
            type="button"
            className={`ctrl-btn${metronome ? ' active' : ''}`}
            title={t.metronome}
            aria-label={t.metronome}
            onClick={onToggleMetronome}
          >
            <MetronomeIcon />
            <span className="tb-label">{t.metronome}</span>
          </button>

          <div className="popover-anchor">
            <button
              ref={btnRef}
              type="button"
              className={`ctrl-btn${settingsOpen ? ' active' : ''}`}
              title={t.studioSettings}
              aria-label={t.studioSettings}
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((prev) => !prev)}
            >
              <SlidersIcon />
              <span className="tb-label">{t.studioSettings}</span>
            </button>

            {settingsOpen && (
              <div ref={popRef} className="popover">
                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.playbackSpeed}</span>
                    <strong>{speed.toFixed(2)}x</strong>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.35}
                    step={0.05}
                    value={speed}
                    onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
                  />
                </div>

                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.naturalTail}</span>
                    <strong>{Math.round(audioSettings.natural_tail_ms)}ms</strong>
                  </div>
                  <input
                    type="range"
                    {...audio.tailRange}
                    value={audioSettings.natural_tail_ms}
                    onChange={(e) =>
                      onAudioSettingsChange({
                        ...audioSettings,
                        natural_tail_ms: parseFloat(e.target.value),
                      })
                    }
                  />
                </div>

                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.hallReverb}</span>
                    <strong>{Math.round(audioSettings.reverb * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={audioSettings.reverb}
                    onChange={(e) =>
                      onAudioSettingsChange({
                        ...audioSettings,
                        reverb: parseFloat(e.target.value),
                      })
                    }
                  />
                </div>

                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.accompVolume}</span>
                    <strong>{Math.round(audioSettings.accomp_volume * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={audioSettings.accomp_volume}
                    onChange={(e) =>
                      onAudioSettingsChange({
                        ...audioSettings,
                        accomp_volume: parseFloat(e.target.value),
                      })
                    }
                  />
                </div>

                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.fallSpeed}</span>
                    <strong>
                      {flowTag} ({lookahead.toFixed(1)}s)
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={2.8}
                    max={5.5}
                    step={0.1}
                    value={lookahead}
                    onChange={(e) => onLookaheadChange(parseFloat(e.target.value))}
                  />
                </div>

                <div className="pop-divider" />

                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.keyboardLayout}</span>
                    <strong>{t.layoutLong[layout]}</strong>
                  </div>
                  <select
                    className="pop-select"
                    value={layout}
                    onChange={(e) => onLayoutChange(e.target.value as LayoutMode)}
                  >
                    <option value="flow">{t.layoutOptions.flow}</option>
                    <option value="21">{t.layoutOptions['21']}</option>
                    <option value="36">{t.layoutOptions['36']}</option>
                    <option value="cluster">{t.layoutOptions.cluster}</option>
                  </select>
                </div>

                {layout === 'flow' && (
                  <div className="pop-row">
                    <div className="pop-head">
                      <span>{t.customKeys}</span>
                      <button
                        type="button"
                        className="pop-link-btn"
                        onClick={onResetFlowKeys}
                      >
                        {t.resetKeys}
                      </button>
                    </div>
                    <div className="keybind-grid">
                      {flowKeyLabels.map((lbl, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className={`keybind-slot${capturingFlowLane === idx ? ' capturing' : ''}${idx === 4 ? ' split-right' : ''}`}
                          onClick={() =>
                            onStartCaptureFlowLane(capturingFlowLane === idx ? null : idx)
                          }
                          title={t.pressAnyKey}
                        >
                          {capturingFlowLane === idx ? '…' : lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.smartHarmony}</span>
                    <strong>{t.harmonyLong[harmonyMode]}</strong>
                  </div>
                  <select
                    className="pop-select"
                    value={harmonyMode}
                    onChange={(e) => onHarmonyModeChange(e.target.value as HarmonyMode)}
                  >
                    <option value="soft">{t.harmonyOptions.soft}</option>
                    <option value="rich">{t.harmonyOptions.rich}</option>
                    <option value="off">{t.harmonyOptions.off}</option>
                  </select>
                </div>

                {layout !== 'cluster' && (
                  <div className="pop-toggle">
                    <div>
                      {t.ergoOverlapTitle}
                      <small>{t.ergoOverlapDesc}</small>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={ergoOverlap}
                      className={`switch${ergoOverlap ? ' on' : ''}`}
                      onClick={onToggleErgoOverlap}
                    />
                  </div>
                )}

                <div className="pop-toggle">
                  <div>
                    {t.forgivingWaitTitle}
                    <small>{t.forgivingWaitDesc}</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={forgivingWait}
                    className={`switch${forgivingWait ? ' on' : ''}`}
                    onClick={onToggleForgivingWait}
                  />
                </div>

                <div className="pop-toggle">
                  <div>
                    {t.autoPedalTitle}
                    <small>{t.autoPedalDesc}</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPedal}
                    className={`switch${autoPedal ? ' on' : ''}`}
                    onClick={onToggleAutoPedal}
                  />
                </div>

                <div className="pop-toggle">
                  <div>
                    {t.showAccompBarsTitle}
                    <small>{t.showAccompBarsDesc}</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showAccompBars}
                    className={`switch${showAccompBars ? ' on' : ''}`}
                    onClick={onToggleShowAccompBars}
                  />
                </div>

                {tracks.length > 1 && (
                  <>
                    <div className="pop-divider" />
                    <div className="pop-row">
                      <div className="pop-head">
                        <span>{t.melodyTrack}</span>
                        <strong>{t.trackCount(tracks.length)}</strong>
                      </div>
                      <select
                        className="pop-select"
                        value={selectedTrack === null ? 'auto' : String(selectedTrack)}
                        onChange={(e) => {
                          const val = e.target.value;
                          onSelectTrack(val === 'auto' ? null : Number(val));
                        }}
                      >
                        <option value="auto">{t.smartAutoMelody}</option>
                        {tracks.map((tr) => (
                          <option key={tr.index} value={String(tr.index)}>
                            {t.trackOption(tr.index, tr.name, tr.note_count)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      ) : null}

      {appMode === 'freestyle' && (
        <>
          <div className="spacer" />
          <button
            ref={freestyle.worksBtnRef}
            type="button"
            className={`ctrl-btn${freestyle.panel === 'works' ? ' active' : ''}`}
            aria-expanded={freestyle.panel === 'works'}
            onClick={() => freestyle.onTogglePanel('works')}
          >
            <span>{fs.works}</span>
          </button>
          <button
            ref={freestyle.settingsBtnRef}
            type="button"
            className={`ctrl-btn${freestyle.panel === 'settings' ? ' active' : ''}`}
            aria-expanded={freestyle.panel === 'settings'}
            onClick={() => freestyle.onTogglePanel('settings')}
          >
            <SlidersIcon />
            <span>{fs.settings}</span>
          </button>
        </>
      )}

      <button
        type="button"
        className="ctrl-btn album-btn"
        title={STRINGS[locale].cards.albumTitle}
        aria-label={STRINGS[locale].cards.albumTitle}
        onClick={onOpenAlbum}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="5" y="3" width="12" height="17" rx="1.6" />
          <path d="M19 6.5v13a1.5 1.5 0 0 1-1.5 1.5H8" />
        </svg>
        <span className="album-btn-label">{STRINGS[locale].cards.albumOpen}</span>
      </button>

      <button
        type="button"
        className="ctrl-btn lang-btn"
        title={t.langSwitchTitle}
        onClick={onToggleLocale}
      >
        {t.langSwitchLabel}
      </button>

      {appMode === 'practice' && (
        <>
          <div className="v-sep" />

          <button
            type="button"
            className="ctrl-btn"
            title={t.restartTitle}
            onClick={onRestart}
          >
            <RestartIcon />
          </button>

          <button
            type="button"
            className="ctrl-btn play"
            onClick={onTogglePlay}
          >
            {playing ? t.pause : t.play}
          </button>
        </>
      )}

      {appMode === 'freestyle' && (
        <>
          <div className="v-sep" />
          {freestyle.recPhase === 'idle' || freestyle.recPhase === 'saving' ? (
            <button
              type="button"
              className="ctrl-btn rec-btn"
              title={fs.recordTitle}
              aria-label={fs.record}
              disabled={freestyle.recPhase === 'saving'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={freestyle.onRecord}
            >
              <span className="rec-glyph" aria-hidden="true">●</span>
              <span>{fs.record}</span>
            </button>
          ) : (
            <button
              type="button"
              className="ctrl-btn rec-btn recording"
              title={fs.stopTitle}
              aria-label={fs.stop}
              onMouseDown={(e) => e.preventDefault()}
              onClick={freestyle.onStopRecord}
            >
              <span className="rec-dot" aria-hidden="true" />
              <span className="rec-clock" aria-live="off">
                {freestyle.recPhase === 'countin' ? '—:—' : formatTakeClock(freestyle.recElapsedMs)}
              </span>
              <span className="rec-glyph" aria-hidden="true">■</span>
            </button>
          )}
        </>
      )}
    </header>
  );
};
