import React, { useEffect, useRef, useState } from 'react';
import type { AudioSettings, HarmonyMode, LayoutMode, PlayMode, TrackInfo } from '../types/music';
import {
  AccompIcon,
  BrandNoteIcon,
  MenuIcon,
  MetronomeIcon,
  RestartIcon,
  SlidersIcon,
} from './Icons';

interface TopBarProps {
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
  tracks: TrackInfo[];
  selectedTrack: number | null;
  onSelectTrack: (trackIndex: number | null) => void;
}

const MODE_LABELS: { id: PlayMode; label: string }[] = [
  { id: 'wait', label: '等待模式' },
  { id: 'follow', label: '跟随节奏' },
  { id: 'demo', label: '原曲试听' },
];

export const TopBar: React.FC<TopBarProps> = ({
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
  tracks,
  selectedTrack,
  onSelectTrack,
}) => {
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

  const flowTag = lookahead >= 4.4 ? '从容' : lookahead >= 3.6 ? '舒缓' : '紧凑';

  return (
    <header className="topbar">
      <button
        type="button"
        className="ctrl-btn"
        title="曲库"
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

      <div className="tabs">
        {MODE_LABELS.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`tab-btn${mode === m.id ? ' active' : ''}`}
            onClick={() => onModeChange(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="spacer" />

      <button
        type="button"
        className={`ctrl-btn${layout === 'flow' ? ' active' : ''}`}
        title="点击切换：顺手律动 8 键 (ASDF·JKL;) / 21 键入门 / 36 键原声"
        onClick={() => {
          const next: LayoutMode =
            layout === 'flow' ? '21' : layout === '21' ? '36' : 'flow';
          onLayoutChange(next);
        }}
      >
        <span>
          {layout === 'flow' ? '顺手 8 键' : layout === '36' ? '36 键原声' : '21 键入门'}
        </span>
      </button>

      <button
        type="button"
        className={`ctrl-btn${harmonyMode !== 'off' ? ' active' : ''}`}
        title="智能合音：按下主旋律时自动叠柔和协和和音，点击切换 关闭 / 柔和 / 丰满八度"
        onClick={() => {
          const next: HarmonyMode =
            harmonyMode === 'soft' ? 'rich' : harmonyMode === 'rich' ? 'off' : 'soft';
          onHarmonyModeChange(next);
        }}
      >
        <span>
          {harmonyMode === 'rich'
            ? '合音：丰满'
            : harmonyMode === 'soft'
              ? '合音：柔和'
              : '合音：关'}
        </span>
      </button>

      <button
        type="button"
        className={`ctrl-btn${autoAccomp ? ' active' : ''}`}
        title="左手和弦/背景伴奏由系统同步弹奏"
        onClick={onToggleAutoAccomp}
      >
        <AccompIcon />
        <span>自动伴奏</span>
      </button>

      <button
        type="button"
        className={`ctrl-btn${audioSettings.accomp_mode === 'band' ? ' active' : ''}`}
        title="一键切换原曲多乐器乐队伴奏（弦乐/吉他/贝斯/鼓组）或纯净钢琴伴奏"
        onClick={() =>
          onAudioSettingsChange({
            ...audioSettings,
            accomp_mode: audioSettings.accomp_mode === 'band' ? 'piano' : 'band',
          })
        }
      >
        <span>{audioSettings.accomp_mode === 'band' ? '原曲乐队' : '纯钢琴伴奏'}</span>
      </button>

      <button
        type="button"
        className={`ctrl-btn${metronome ? ' active' : ''}`}
        title="节拍器"
        onClick={onToggleMetronome}
      >
        <MetronomeIcon />
        <span>节拍器</span>
      </button>

      <div className="popover-anchor">
        <button
          ref={btnRef}
          type="button"
          className={`ctrl-btn${settingsOpen ? ' active' : ''}`}
          onClick={() => setSettingsOpen((prev) => !prev)}
        >
          <SlidersIcon />
          <span>键位与音效</span>
        </button>

        {settingsOpen && (
          <div ref={popRef} className="popover">
            <div className="pop-row">
              <div className="pop-head">
                <span>演奏速度</span>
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
                <span>自然尾音长度</span>
                <strong>{Math.round(audioSettings.natural_tail_ms)}ms</strong>
              </div>
              <input
                type="range"
                min={200}
                max={1500}
                step={50}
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
                <span>大厅混响强度</span>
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
                <span>伴奏音量</span>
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
                <span>瀑布流下落速度</span>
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
                <span>键位布局</span>
                <strong>
                  {layout === 'flow'
                    ? '顺手律动 8 键'
                    : layout === '36'
                      ? '36 键原声'
                      : '21 键入门'}
                </strong>
              </div>
              <select
                className="pop-select"
                value={layout}
                onChange={(e) => onLayoutChange(e.target.value as LayoutMode)}
              >
                <option value="flow">顺手律动 8 键（ASDF · JKL; 肌肉记忆 + 100% 原音）</option>
                <option value="21">21 键入门（Q–U / A–J / Z–M 纯白键）</option>
                <option value="36">36 键原声（含黑键 Shift+白键）</option>
              </select>
            </div>

            <div className="pop-row">
              <div className="pop-head">
                <span>智能合音（和声润色）</span>
                <strong>
                  {harmonyMode === 'rich'
                    ? '丰满八度'
                    : harmonyMode === 'soft'
                      ? '柔和三度/六度'
                      : '关闭'}
                </strong>
              </div>
              <select
                className="pop-select"
                value={harmonyMode}
                onChange={(e) => onHarmonyModeChange(e.target.value as HarmonyMode)}
              >
                <option value="soft">柔和和音（主旋律自动叠柔和协和三/六度，推荐）</option>
                <option value="rich">丰满八度（叠柔和三/六度 + 温暖低八度，音乐厅感）</option>
                <option value="off">关闭合音（纯单音旋律）</option>
              </select>
            </div>

            <div className="pop-toggle">
              <div>
                顺手双键位（K / L 承接高音 1&#x0307; 2&#x0307;）
                <small>从 G/H/J 过渡到高音 1&#x0307;/2&#x0307; 时推荐按 K/L，主次同显 + 乐句防抖</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={ergoOverlap}
                className={`switch${ergoOverlap ? ' on' : ''}`}
                onClick={onToggleErgoOverlap}
              />
            </div>

            <div className="pop-toggle">
              <div>
                按错自动继续（流畅练习）
                <small>等待模式下按错键时提示正确键位并平滑推进，避免卡死打断节奏</small>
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
                自动延音踏板
                <small>按小节自动踩踏与换踏板；关闭时可跟随左缘提示按住 Space 手动踩踏</small>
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
                显示自动伴奏音条
                <small>开启后极淡展示伴奏；关闭则隐藏伴奏音条，画面更纯净</small>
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
                    <span>主旋律音轨</span>
                    <strong>{tracks.length} 轨</strong>
                  </div>
                  <select
                    className="pop-select"
                    value={selectedTrack === null ? 'auto' : String(selectedTrack)}
                    onChange={(e) => {
                      const val = e.target.value;
                      onSelectTrack(val === 'auto' ? null : Number(val));
                    }}
                  >
                    <option value="auto">智能推荐主旋律（自动）</option>
                    {tracks.map((t) => (
                      <option key={t.index} value={String(t.index)}>
                        轨 {t.index + 1} · {t.name || '未命名'} ({t.note_count} 音)
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="v-sep" />

      <button
        type="button"
        className="ctrl-btn"
        title="重新开始 (F5)"
        onClick={onRestart}
      >
        <RestartIcon />
      </button>

      <button
        type="button"
        className="ctrl-btn play"
        onClick={onTogglePlay}
      >
        {playing ? '暂停' : '开始'}
      </button>
    </header>
  );
};
