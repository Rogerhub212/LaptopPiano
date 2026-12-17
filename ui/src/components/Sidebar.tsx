import React from 'react';
import type {
  SongSummary,
  TranscribePreset,
  TranscribeProgress,
} from '../types/music';
import { ImportMidiIcon, TrashIcon, WaveformIcon } from './Icons';

interface SidebarProps {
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
}

const PRESETS: { id: TranscribePreset; label: string }[] = [
  { id: 'piano', label: '钢琴独奏' },
  { id: 'vocal', label: '人声清唱' },
  { id: 'full', label: '完整歌曲' },
];

export const Sidebar: React.FC<SidebarProps> = ({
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
}) => {
  const builtinSongs = songs.filter((s) => s.source_type === 'builtin');
  const importedSongs = songs.filter((s) => s.source_type !== 'builtin');

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <div className="side-actions">
        <div className="side-btn-row">
          <button
            type="button"
            className="side-action-btn"
            onClick={onImportMidi}
            title="导入本地 .mid / .midi 文件"
          >
            <ImportMidiIcon />
            <span>导入 MIDI</span>
          </button>
          <button
            type="button"
            className="side-action-btn"
            onClick={onPickAudioTranscribe}
            disabled={transcribing !== null}
            title="选择 MP3 / WAV / FLAC 音频进行 AI 扒谱"
          >
            <WaveformIcon />
            <span>音频扒谱</span>
          </button>
        </div>

        <div className="preset-row" title="音频扒谱预设">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`preset-chip${preset === p.id ? ' active' : ''}`}
              onClick={() => onPresetChange(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {transcribing && (
        <div className="transcribe-card">
          <div className="transcribe-head">
            <span className="transcribe-title">正在扒谱 · {transcribing.title}</span>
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
        <div className="side-title">Repertoire · 精选曲目</div>
        <div className="song-list">
          {builtinSongs.map((s) => (
            <div
              key={s.id}
              role="button"
              tabIndex={0}
              className={`song-item${s.id === activeSongId ? ' active' : ''}`}
              onClick={() => onSelectSong(s)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSong(s);
                }
              }}
            >
              <div className="song-top-row">
                <div className="song-name">{s.title}</div>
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
          ))}
        </div>

        <div className="side-title">Imported · 我的曲库</div>
        {importedSongs.length === 0 ? (
          <div className="side-empty">
            拖入 MIDI 或音频文件至窗口即可快速导入并自动编配键位
          </div>
        ) : (
          <div className="song-list">
            {importedSongs.map((s) => (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                className={`song-item${s.id === activeSongId ? ' active' : ''}`}
                onClick={() => onSelectSong(s)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSong(s);
                  }
                }}
              >
                <div className="song-top-row">
                  <div className="song-name">{s.title}</div>
                  <button
                    type="button"
                    className="song-delete"
                    title="删除曲目"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSong(s);
                    }}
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

      <div className="side-guide">
        <div className="side-guide-head">顺手键位说明</div>
        <div>
          <span className="zone-dot" style={{ background: 'var(--high)' }} />
          高音：<b>Q–U</b>（1&#x0307; 2&#x0307; 亦可按 <b>K / L</b>）
        </div>
        <div>
          <span className="zone-dot" style={{ background: 'var(--mid)' }} />
          中音：<b>A–J</b>（主力指区）
        </div>
        <div>
          <span className="zone-dot" style={{ background: 'var(--low)' }} />
          低音：<b>Z–M</b>
        </div>
        <div style={{ marginTop: 7, color: 'var(--text-faint)' }}>
          按住 <b>Space</b> 踩延音踏板
          <br />
          <b>G → K</b> 无缝跨八度，音条主次同显
        </div>
      </div>
    </aside>
  );
};
