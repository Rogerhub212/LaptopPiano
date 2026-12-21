import React from 'react';
import { CLUSTER_KEYS, flowKeyGuide, type OctaveZone } from '../constants/keyboard';
import { STRINGS, localizeSong, type Locale } from '../i18n';
import type {
  LayoutMode,
  PianoDownloadId,
  PianoTierId,
  SongSummary,
  TranscribePreset,
  TranscribeProgress,
} from '../types/music';
import { handleSongDeleteKeyUp, handleSongItemKeyDown } from '../utils/songListKeys';
import type { PianoTierView } from '../utils/pianoTiers';
import { ImportMidiIcon, TrashIcon, WaveformIcon } from './Icons';
import { WorksList, type WorksActions } from './FreestyleDrawer';
import { PianoTierPicker } from './PianoTierPicker';

const clusterZoneKeys = (zone: OctaveZone) =>
  CLUSTER_KEYS.filter((k) => k.zone === zone)
    .map((k) => k.label)
    .join(' ');

const CLUSTER_GUIDE = [
  { zone: 'high', prefix: 'guideHighPrefix', keys: clusterZoneKeys('high') },
  { zone: 'mid', prefix: 'guideMidPrefix', keys: clusterZoneKeys('mid') },
  { zone: 'low', prefix: 'guideLowPrefix', keys: clusterZoneKeys('low') },
] as const;

interface SidebarProps {
  locale: Locale;
  layout: LayoutMode;
  /** Current Flow key labels (6 or 8), shown in the Flow guide. */
  flowKeyLabels: string[];
  collapsed: boolean;
  songs: SongSummary[];
  activeSongId: string | null;
  onSelectSong: (song: SongSummary) => void;
  onDeleteSong: (song: SongSummary) => void;
  onImportMidi: () => void;
  onPickAudioTranscribe: () => void;
  preset: TranscribePreset;
  onPresetChange: (preset: TranscribePreset) => void;
  transcribing: TranscribeProgress | null;
  pianoTiers: PianoTierView;
  onSelectPianoTier: (id: PianoTierId) => void;
  onDownloadPianoTier: (id: PianoDownloadId) => void;
  onCancelPianoDownload: () => void;
  onRetryPianoTiers: () => Promise<void>;
  /** 我的作品 (source_type 'work') actions. */
  worksActions: WorksActions;
  renameRequestId: string | null;
  onRenameRequestHandled: () => void;
}

const PRESET_IDS: TranscribePreset[] = ['piano', 'vocal', 'full'];

export const Sidebar: React.FC<SidebarProps> = ({
  locale,
  layout,
  flowKeyLabels,
  collapsed,
  songs,
  activeSongId,
  onSelectSong,
  onDeleteSong,
  onImportMidi,
  onPickAudioTranscribe,
  preset,
  onPresetChange,
  transcribing,
  pianoTiers,
  onSelectPianoTier,
  onDownloadPianoTier,
  onCancelPianoDownload,
  onRetryPianoTiers,
  worksActions,
  renameRequestId,
  onRenameRequestHandled,
}) => {
  const t = STRINGS[locale];
  const builtinSongs = songs.filter((s) => s.source_type === 'builtin');
  const works = songs.filter((s) => s.source_type === 'work');
  const importedSongs = songs.filter((s) => s.source_type !== 'builtin' && s.source_type !== 'work');

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <div className="side-actions">
        <div className="side-btn-row">
          <button
            type="button"
            className="side-action-btn"
            onClick={onImportMidi}
            title={t.importMidiTitle}
          >
            <ImportMidiIcon />
            <span>{t.importMidi}</span>
          </button>
          <button
            type="button"
            className="side-action-btn"
            onClick={onPickAudioTranscribe}
            disabled={transcribing !== null}
            title={t.aiTranscribeTitle}
          >
            <WaveformIcon />
            <span>{t.aiTranscribe}</span>
          </button>
        </div>

        <div className="preset-row" title={t.presetRowTitle}>
          {PRESET_IDS.map((pId) => (
            <button
              key={pId}
              type="button"
              className={`preset-chip${preset === pId ? ' active' : ''}`}
              onClick={() => onPresetChange(pId)}
            >
              {t.presets[pId]}
            </button>
          ))}
        </div>
      </div>

      {transcribing && (
        <div className="transcribe-card">
          <div className="transcribe-head">
            <span className="transcribe-title">
              {t.transcribing} · {transcribing.title}
            </span>
            <span>{Math.round(transcribing.progress * 100)}%</span>
          </div>
          <div className="transcribe-track">
            <div
              className="transcribe-fill"
              style={{ width: `${Math.max(4, Math.min(100, transcribing.progress * 100))}%` }}
            />
          </div>
        </div>
      )}

      <div className="side-scroll">
        <div className="side-title">{t.repertoireHeading}</div>
        <div className="song-list">
          {builtinSongs.map((s) => {
            const loc = localizeSong(s.title, s.subtitle, locale);
            return (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                className={`song-item${s.id === activeSongId ? ' active' : ''}`}
                onClick={() => onSelectSong(s)}
                onKeyDown={(e) => handleSongItemKeyDown(e, () => onSelectSong(s))}
              >
                <div className="song-top-row">
                  <div className="song-name">{loc.title}</div>
                </div>
                <div className="song-sub">
                  <span>{Math.round(s.bpm)} BPM</span>
                  {s.progress_pct > 0 ? (
                    <span className="song-progress">{Math.round(s.progress_pct)}%</span>
                  ) : (
                    <span>{s.beats_per_bar}/4</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="side-title">{t.freestyle.worksHeading}</div>
        <WorksList
          locale={locale}
          works={works}
          activeSongId={activeSongId}
          renameRequestId={renameRequestId}
          onRenameRequestHandled={onRenameRequestHandled}
          {...worksActions}
        />

        <div className="side-title">{t.importedHeading}</div>
        {importedSongs.length === 0 ? (
          <div className="side-empty">{t.emptyDropHint}</div>
        ) : (
          <div className="song-list">
            {importedSongs.map((s) => (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                className={`song-item${s.id === activeSongId ? ' active' : ''}`}
                onClick={() => onSelectSong(s)}
                onKeyDown={(e) => handleSongItemKeyDown(e, () => onSelectSong(s))}
              >
                <div className="song-top-row">
                  <div className="song-name">{s.title}</div>
                  <button
                    type="button"
                    className="song-delete"
                    title={t.deleteSongTitle}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSong(s);
                    }}
                    onKeyUp={handleSongDeleteKeyUp}
                  >
                    <TrashIcon />
                  </button>
                </div>
                <div className="song-sub">
                  <span>{Math.round(s.bpm)} BPM</span>
                  {s.progress_pct > 0 ? (
                    <span className="song-progress">{Math.round(s.progress_pct)}%</span>
                  ) : (
                    <span>MIDI</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <PianoTierPicker
        locale={locale}
        view={pianoTiers}
        onSelect={onSelectPianoTier}
        onDownload={onDownloadPianoTier}
        onCancelDownload={onCancelPianoDownload}
        onRetry={onRetryPianoTiers}
      />

      {layout === 'flow' ? (
        <div className="side-guide">
          <div className="side-guide-head">{t.guideFlowHead}</div>
          <div>
            <span className="zone-dot" style={{ background: 'var(--mid)' }} />
            {t.guideFlowKeys}
            <b>{flowKeyGuide(flowKeyLabels)}</b>
          </div>
          <div style={{ marginTop: 7, color: 'var(--text-faint)' }}>
            {t.guideFlowHintLine1Prefix}
            <b>Space</b>
            {t.guideFlowHintLine1Suffix}
            <br />
            {t.guideFlowHintLine2}
          </div>
        </div>
      ) : layout === 'cluster' ? (
        <div className="side-guide">
          <div className="side-guide-head">{t.guidePianoHead}</div>
          {CLUSTER_GUIDE.map(({ zone, prefix, keys }) => (
            <div key={zone}>
              <span className="zone-dot" style={{ background: `var(--${zone})` }} />
              {t[prefix]}
              <b>{keys}</b>
            </div>
          ))}
          <div style={{ marginTop: 7, color: 'var(--text-faint)' }}>
            {t.guidePianoHintLine1Prefix}
            <b>Space</b>
            {t.guidePianoHintLine1Suffix}
            <br />
            <b>G + H + J</b>
            {t.guideClusterExample}
          </div>
        </div>
      ) : (
        <div className="side-guide">
          <div className="side-guide-head">{t.guidePianoHead}</div>
          <div>
            <span className="zone-dot" style={{ background: 'var(--high)' }} />
            {t.guideHighPrefix}
            <b>Q–U</b>
            {t.guideHighAltPrefix}
            <b>K / L</b>
            {t.guideHighAltSuffix}
          </div>
          <div>
            <span className="zone-dot" style={{ background: 'var(--mid)' }} />
            {t.guideMidPrefix}
            <b>A–J</b>
            {t.guideMidSuffix}
          </div>
          <div>
            <span className="zone-dot" style={{ background: 'var(--low)' }} />
            {t.guideLowPrefix}
            <b>Z–M</b>
          </div>
          <div style={{ marginTop: 7, color: 'var(--text-faint)' }}>
            {t.guidePianoHintLine1Prefix}
            <b>Space</b>
            {t.guidePianoHintLine1Suffix}
            <br />
            <b>G → K</b>
            {t.guidePianoHintLine2Suffix}
          </div>
        </div>
      )}
    </aside>
  );
};
