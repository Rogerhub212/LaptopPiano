import React, { useEffect, useRef, useState } from 'react';
import { STRINGS, type Locale } from '../i18n';
import type { PianoDownloadId, PianoTierId, SongSummary } from '../types/music';
import {
  LEFT_PROGRAMS,
  LIMITS,
  validateWorkTitle,
  type FreestyleSettings,
  type LeftProgram,
  type TouchStyle,
} from '../utils/freestyleSettings';
import type { PianoTierView } from '../utils/pianoTiers';
import { PianoTierPicker } from './PianoTierPicker';

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const noteName = (pitch: number) => `${NOTE_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
const TOUCH_IDS: TouchStyle[] = ['soft', 'balanced', 'bright', 'breath'];

/* ------------------------------------------------------------------ */
/* 我的作品 list: shared by the sidebar group and the freestyle panel. */
/* ------------------------------------------------------------------ */

export interface WorksActions {
  onReplay: (song: SongSummary) => void;
  onPractice: (song: SongSummary) => void;
  /** Resolves true when the rename was saved. */
  onRename: (song: SongSummary, title: string) => Promise<boolean>;
  onExport: (song: SongSummary) => void;
  onDelete: (song: SongSummary) => void;
}

interface WorksListProps extends WorksActions {
  locale: Locale;
  works: SongSummary[];
  activeSongId: string | null;
  /** Item id whose rename editor should open right away (set from the 「改名」 toast). */
  renameRequestId?: string | null;
  onRenameRequestHandled?: () => void;
}

export const WorksList: React.FC<WorksListProps> = ({
  locale,
  works,
  activeSongId,
  renameRequestId,
  onRenameRequestHandled,
  onReplay,
  onPractice,
  onRename,
  onExport,
  onDelete,
}) => {
  const t = STRINGS[locale].freestyle;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!renameRequestId) return;
    const song = works.find((w) => w.id === renameRequestId);
    if (song) {
      setEditingId(song.id);
      setDraft(song.title);
      setInvalid(false);
    }
    onRenameRequestHandled?.();
  }, [renameRequestId, works, onRenameRequestHandled]);

  // The armed button stays armed until the user clicks somewhere else. A timer here made a
  // second click after 3 s silently arm it again, so the take looked undeletable (E9).
  useEffect(() => {
    if (!confirmId) return;
    const onDown = (e: MouseEvent) => {
      if ((e.target as Element).closest?.('.work-btn.danger.confirm')) return;
      setConfirmId(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [confirmId]);

  const commitRename = async (song: SongSummary) => {
    const check = validateWorkTitle(draft);
    if (!check.ok) {
      setInvalid(true);
      return;
    }
    if (check.title === song.title) {
      setEditingId(null);
      return;
    }
    if (await onRename(song, check.title)) setEditingId(null);
  };

  if (works.length === 0) return <div className="side-empty">{t.worksEmpty}</div>;

  return (
    <div className="song-list works-list">
      {works.map((s) => {
        const editing = editingId === s.id;
        return (
          <div
            key={s.id}
            className={`song-item work-item${s.id === activeSongId ? ' active' : ''}`}
            data-work-id={s.id}
          >
            {editing ? (
              <form
                className="work-rename"
                onSubmit={(e) => {
                  e.preventDefault();
                  void commitRename(s);
                }}
              >
                <input
                  autoFocus
                  className={`work-rename-input${invalid ? ' invalid' : ''}`}
                  value={draft}
                  aria-invalid={invalid}
                  aria-label={t.rename}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setInvalid(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setEditingId(null);
                    }
                  }}
                />
                <div className="work-rename-row">
                  {invalid ? (
                    <span className="work-hint" role="alert">
                      {t.renameInvalid}
                    </span>
                  ) : (
                    <span />
                  )}
                  <button type="submit" className="work-btn">
                    {t.save}
                  </button>
                  <button type="button" className="work-btn" onClick={() => setEditingId(null)}>
                    {t.cancel}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="song-top-row">
                  <div className="song-name" title={s.title}>
                    {s.title}
                  </div>
                </div>
                <div className="song-sub">
                  <span>{t.workSub(s.bpm)}</span>
                </div>
                <div className="work-actions">
                  <button type="button" className="work-btn" onClick={() => onReplay(s)}>
                    {t.replay}
                  </button>
                  <button type="button" className="work-btn primary" onClick={() => onPractice(s)}>
                    {t.practiceIt}
                  </button>
                  <button
                    type="button"
                    className="work-btn"
                    onClick={() => {
                      setEditingId(s.id);
                      setDraft(s.title);
                      setInvalid(false);
                    }}
                  >
                    {t.rename}
                  </button>
                  <button type="button" className="work-btn" onClick={() => onExport(s)}>
                    {t.exportMidi}
                  </button>
                  <button
                    type="button"
                    className={`work-btn danger${confirmId === s.id ? ' confirm' : ''}`}
                    onClick={() => {
                      if (confirmId === s.id) {
                        setConfirmId(null);
                        onDelete(s);
                      } else {
                        setConfirmId(s.id);
                      }
                    }}
                  >
                    {confirmId === s.id ? t.confirmDelete : t.delete}
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Right-side drawer: settings or works, one at a time.               */
/* ------------------------------------------------------------------ */

export type FreestylePanel = 'settings' | 'works';

interface FreestyleDrawerProps extends WorksActions {
  locale: Locale;
  panel: FreestylePanel | null;
  onClose: () => void;
  /** Elements whose clicks must not count as "outside" (the top-bar toggle buttons). */
  ignoreOutsideRefs: React.RefObject<HTMLElement | null>[];
  settings: FreestyleSettings;
  onSettingsChange: (patch: Partial<FreestyleSettings>) => void;
  reverb: number;
  onReverbChange: (reverb: number) => void;
  pianoTiers: PianoTierView;
  onSelectPianoTier: (id: PianoTierId) => void;
  onDownloadPianoTier: (id: PianoDownloadId) => void;
  onCancelPianoDownload: () => void;
  onRetryPianoTiers: () => Promise<void>;
  /** Left-hand GM voices only exist in the desktop app. */
  pianoOnlyPreview: boolean;
  works: SongSummary[];
  activeSongId: string | null;
  renameRequestId: string | null;
  onRenameRequestHandled: () => void;
}

const Toggle: React.FC<{ on: boolean; label: string; onChange: (on: boolean) => void }> = ({
  on,
  label,
  onChange,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    className={`switch${on ? ' on' : ''}`}
    onClick={() => onChange(!on)}
  />
);

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="fs-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.id)}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          className={`fs-seg-btn${value === o.id ? ' active' : ''}`}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const Stepper: React.FC<{
  label: string;
  display: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}> = ({ label, display, value, min, max, onChange }) => (
  <div className="fs-stepper" aria-label={label}>
    <button type="button" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`${label} −`}>
      −
    </button>
    <strong>{display}</strong>
    <button type="button" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`${label} +`}>
      +
    </button>
  </div>
);

export const FreestyleDrawer: React.FC<FreestyleDrawerProps> = (props) => {
  const {
    locale,
    panel,
    onClose,
    ignoreOutsideRefs,
    settings: s,
    onSettingsChange,
    reverb,
    onReverbChange,
    pianoOnlyPreview,
  } = props;
  const t = STRINGS[locale].freestyle;
  const [commonOpen, setCommonOpen] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!panel) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (ignoreOutsideRefs.some((r) => r.current?.contains(target))) return;
      // Clicks on the toast (rename / practice actions) are not "outside" either.
      if ((target as Element).closest?.('.toast')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [panel, onClose, ignoreOutsideRefs]);

  if (!panel) return null;

  return (
    <aside
      ref={ref}
      className="fs-drawer"
      role="dialog"
      aria-label={panel === 'settings' ? t.settings : t.works}
    >
      <div className="fs-drawer-head">
        <span>{panel === 'settings' ? t.settings : t.worksHeading}</span>
        <button type="button" className="pop-link-btn" onClick={onClose}>
          {t.close}
        </button>
      </div>

      <div className="fs-drawer-body">
        {panel === 'works' ? (
          <WorksList
            locale={locale}
            works={props.works}
            activeSongId={props.activeSongId}
            renameRequestId={props.renameRequestId}
            onRenameRequestHandled={props.onRenameRequestHandled}
            onReplay={props.onReplay}
            onPractice={props.onPractice}
            onRename={props.onRename}
            onExport={props.onExport}
            onDelete={props.onDelete}
          />
        ) : (
          <>
            <button
              type="button"
              className="fs-section-head"
              aria-expanded={commonOpen}
              onClick={() => setCommonOpen((v) => !v)}
            >
              <span>{t.common}</span>
              <span className="fs-caret">{commonOpen ? '▾' : '▸'}</span>
            </button>
            {commonOpen && (
              <div className="fs-section">
                <div className="fs-tier">
                  <div className="fs-label">{t.tone}</div>
                  {/* The web preview has one built-in piano; the picker renders nothing there. */}
                  {pianoOnlyPreview && <div className="fs-note">{t.webPianoOnly}</div>}
                  <PianoTierPicker
                    locale={locale}
                    view={props.pianoTiers}
                    onSelect={props.onSelectPianoTier}
                    onDownload={props.onDownloadPianoTier}
                    onCancelDownload={props.onCancelPianoDownload}
                    onRetry={props.onRetryPianoTiers}
                  />
                </div>

                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.reverb}</span>
                    <strong>{Math.round(reverb * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={reverb}
                    aria-label={t.reverb}
                    onChange={(e) => onReverbChange(parseFloat(e.target.value))}
                  />
                </div>

                <div className="fs-row">
                  <span>{t.transpose}</span>
                  <Stepper
                    label={t.transpose}
                    display={t.semitones(s.transpose)}
                    value={s.transpose}
                    min={LIMITS.transpose[0]}
                    max={LIMITS.transpose[1]}
                    onChange={(v) => onSettingsChange({ transpose: v })}
                  />
                </div>

                <div className="fs-row">
                  <span>{t.metronome}</span>
                  <Toggle
                    on={s.metronome}
                    label={t.metronome}
                    onChange={(on) => onSettingsChange({ metronome: on })}
                  />
                </div>
                <div className="pop-row">
                  <div className="pop-head">
                    <span>{t.bpm}</span>
                    <strong>{s.bpm} BPM</strong>
                  </div>
                  <input
                    type="range"
                    min={LIMITS.bpm[0]}
                    max={LIMITS.bpm[1]}
                    step={1}
                    value={s.bpm}
                    aria-label={t.bpm}
                    onChange={(e) => onSettingsChange({ bpm: parseInt(e.target.value, 10) })}
                  />
                </div>

                <div className="fs-row">
                  <span>{t.keyLayout}</span>
                  <Segmented
                    label={t.keyLayout}
                    value={s.layout}
                    options={[
                      { id: '21', label: t.layout21 },
                      { id: '36', label: t.layout36 },
                    ]}
                    onChange={(id) => onSettingsChange({ layout: id })}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              className="fs-section-head"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              <span>{t.advanced}</span>
              <span className="fs-caret">{advancedOpen ? '▾' : '▸'}</span>
            </button>
            {advancedOpen && (
              <div className="fs-section">
                <div className="pop-toggle">
                  <div>
                    {t.split}
                    <small>{t.splitDesc}</small>
                  </div>
                  <Toggle
                    on={s.split}
                    label={t.split}
                    onChange={(on) => onSettingsChange({ split: on })}
                  />
                </div>
                {s.split && (
                  <>
                    <div className="fs-row">
                      <span>{t.leftVoice}</span>
                      <select
                        className="pop-select fs-select"
                        value={s.leftProgram}
                        aria-label={t.leftVoice}
                        onChange={(e) =>
                          onSettingsChange({ leftProgram: Number(e.target.value) as LeftProgram })
                        }
                      >
                        {LEFT_PROGRAMS.map((p) => (
                          <option key={p} value={p}>
                            {t.programs[p]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="fs-row">
                      <span>{t.splitPoint}</span>
                      <Stepper
                        label={t.splitPoint}
                        display={noteName(s.splitPoint)}
                        value={s.splitPoint}
                        min={LIMITS.splitPoint[0]}
                        max={LIMITS.splitPoint[1]}
                        onChange={(v) => onSettingsChange({ splitPoint: v })}
                      />
                    </div>
                    {pianoOnlyPreview && <div className="fs-note">{t.webPianoOnly}</div>}
                  </>
                )}

                <div className="fs-row">
                  <span>{t.octave}</span>
                  <Stepper
                    label={t.octave}
                    display={s.octave > 0 ? `+${s.octave}` : String(s.octave)}
                    value={s.octave}
                    min={LIMITS.octave[0]}
                    max={LIMITS.octave[1]}
                    onChange={(v) => onSettingsChange({ octave: v })}
                  />
                </div>

                <div className="fs-col">
                  <span>{t.touch}</span>
                  <Segmented
                    label={t.touch}
                    value={s.touch}
                    options={TOUCH_IDS.map((id) => ({ id, label: t.touchOptions[id] }))}
                    onChange={(id) => onSettingsChange({ touch: id })}
                  />
                  {s.touch === 'breath' && <div className="fs-note">{t.touchBreathDesc}</div>}
                </div>

                <div className="fs-row">
                  <span>{t.pedal}</span>
                  <Segmented
                    label={t.pedal}
                    value={s.pedalMode}
                    options={[
                      { id: 'hold', label: t.pedalHold },
                      { id: 'toggle', label: t.pedalToggle },
                    ]}
                    onChange={(id) => onSettingsChange({ pedalMode: id })}
                  />
                </div>

                <div className="fs-row">
                  <span>{t.countInLabel}</span>
                  <Segmented
                    label={t.countInLabel}
                    value={s.countIn}
                    options={[
                      { id: 'off', label: t.countInOff },
                      { id: 'bar', label: t.countInBar },
                    ]}
                    onChange={(id) => onSettingsChange({ countIn: id })}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
