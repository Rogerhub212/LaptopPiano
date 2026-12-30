import { getActiveFlowKeyCount } from '../constants/keyboard.ts';
import type { PianoTierId } from '../types/music';
import type { Milestone, Suggestion } from '../types/records';

export type Locale = 'zh' | 'en';

const LOCALE_STORAGE_KEY = 'laptoppiano_locale';

export function detectInitialLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'zh' || saved === 'en') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted webviews
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'zh';
}

export function saveLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage access errors
  }
}

/** Result page (v0.4.0, docs/copy-v0.4.0.md). Part numbers are 1-based for display. */
export interface ResultStrings {
  playAgain: string;
  practicePart: (n: number) => string;
  fullTempoAgain: string;
  details: string;
  hide: string;
  close: string;
  slowBadge: string;
  partsLit: (lit: number, total: number) => string;
  partTag: (n: number) => string;
  partLabel: (n: number, lit: boolean) => string;
  bestUp: (a: number, b: number) => string;
  best: (b: number) => string;
  partBestUp: (a: number, b: number) => string;
  partBest: (b: number) => string;
  starsAria: (n: number) => string;
  milestone: (m: Milestone) => string;
  /** Rotated by play_count % 3 when there is no milestone. */
  fallback: [string, string, string];
  /** Segment run ended; variant rotates by attempts % 2. */
  partLitLine: (n: number, variant: number) => string;
  partNotLitLine: (n: number, variant: number) => string;
  starsLabel: string;
  bestLabel: string;
  longestRunLabel: string;
  timelineHint: string;
  timelineCell: (time: string) => string;
  tones: { stable: string; improved: string; unsteady: string };
  suggestion: (s: Suggestion, variant: number) => string;
}

/** 随心弹 (Freestyle), drawer, recording and 我的作品 (PLAN-next §8.1). */
export interface FreestyleStrings {
  appPractice: string;
  appFreestyle: string;
  appSwitchTitle: string;
  traceHint: string;
  traceHintKeys: (layout: '21' | '36') => string;
  record: string;
  recordTitle: string;
  stop: string;
  stopTitle: string;
  countIn: (beat: number) => string;
  recordingAria: (clock: string) => string;
  settings: string;
  works: string;
  close: string;
  savedAs: (title: string) => string;
  rename: string;
  practiceIt: string;
  noTake: string;
  saveFailed: (msg: string) => string;
  autoStopped: string;
  common: string;
  advanced: string;
  tone: string;
  reverb: string;
  transpose: string;
  semitones: (n: number) => string;
  metronome: string;
  bpm: string;
  keyLayout: string;
  layout21: string;
  layout36: string;
  split: string;
  splitDesc: string;
  leftVoice: string;
  programs: Record<number, string>;
  splitPoint: string;
  octave: string;
  touch: string;
  touchOptions: { soft: string; balanced: string; bright: string; breath: string };
  touchBreathDesc: string;
  pedal: string;
  pedalHold: string;
  pedalToggle: string;
  countInLabel: string;
  countInOff: string;
  countInBar: string;
  webPianoOnly: string;
  worksHeading: string;
  worksEmpty: string;
  replay: string;
  exportMidi: string;
  delete: string;
  confirmDelete: string;
  save: string;
  cancel: string;
  renameInvalid: string;
  renamed: (title: string) => string;
  renameFailed: (msg: string) => string;
  exported: (where: string) => string;
  exportFailed: (msg: string) => string;
  workSub: (bpm: number) => string;
}

export interface CardStrings {
  albumTitle: string;
  albumOpen: string;
  albumHint: string;
  progressAria: (got: number, total: number) => string;
  tiers: { bronze: string; silver: string; gold: string; prism: string };
  slotAria: (no: number, how: string) => string;
  cardAria: (no: number, name: string) => string;
  viewHint: string;
  viewHintReduced: string;
  badgeHint: string;
  /** Opens the 3D album once 全册 is earned. */
  openComplete: string;
  close: string;
  /** Corner pop-up label above the card's name. */
  tierCard: { bronze: string; silver: string; gold: string; prism: string };
  cornerCounter: (index: number, total: number) => string;
  nextHint: string;
  collectHint: string;
  showAll: string;
  overviewTitle: (count: number, isRun: boolean) => string;
  overviewCollect: string;
  /** The card is owned but could not be written to disk yet. */
  unsaved: string;
  /** Result page, after the pop-ups. */
  runGot: (names: string) => string;
  moreTierCards: (tier: 'gold' | 'prism', count: number) => string;
  backfilled: (n: number) => string;
  gotCard: (names: string) => string;
  unrevealedCard: (tier: 'gold' | 'prism') => string;
  recordsUnavailable: string;
  loadFailed: string;
  /** Fixed lines printed on the design's card backs, keyed by their zh text. */
  backText: Record<string, string>;
}

export interface Strings {
  // TopBar
  toggleSidebarTitle: string;
  modes: {
    wait: string;
    follow: string;
    demo: string;
  };
  layoutCycleTitle: string;
  layouts: {
    flow: string;
    '21': string;
    '36': string;
    cluster: string;
  };
  harmonyCycleTitle: string;
  harmonyShort: {
    soft: string;
    rich: string;
    off: string;
  };
  autoAccomp: string;
  autoAccompTitle: string;
  accompBand: string;
  accompPiano: string;
  accompModeTitle: string;
  metronome: string;
  studioSettings: string;
  langSwitchLabel: string;
  langSwitchTitle: string;
  restartTitle: string;
  play: string;
  pause: string;

  // Settings Popover
  playbackSpeed: string;
  naturalTail: string;
  hallReverb: string;
  accompVolume: string;
  fallSpeed: string;
  flowTags: {
    relaxed: string;
    smooth: string;
    compact: string;
  };
  keyboardLayout: string;
  layoutLong: {
    flow: string;
    '21': string;
    '36': string;
    cluster: string;
  };
  layoutOptions: {
    flow: string;
    '21': string;
    '36': string;
    cluster: string;
  };
  smartHarmony: string;
  harmonyLong: {
    soft: string;
    rich: string;
    off: string;
  };
  harmonyOptions: {
    soft: string;
    rich: string;
    off: string;
  };
  ergoOverlapTitle: string;
  ergoOverlapDesc: string;
  forgivingWaitTitle: string;
  forgivingWaitDesc: string;
  autoPedalTitle: string;
  autoPedalDesc: string;
  showAccompBarsTitle: string;
  showAccompBarsDesc: string;
  customKeys: string;
  /** 6 / 8 key switch on the Flow deck. */
  flowCountSwitchTitle: string;
  flowCount6Short: string;
  flowCount8Short: string;
  flowCount6Title: string;
  flowCount8Title: string;
  pressAnyKey: string;
  resetKeys: string;
  melodyTrack: string;
  trackCount: (count: number) => string;
  smartAutoMelody: string;
  trackOption: (index: number, name: string, noteCount: number) => string;

  // Sidebar
  importMidi: string;
  importMidiTitle: string;
  aiTranscribe: string;
  aiTranscribeTitle: string;
  presetRowTitle: string;
  presets: {
    piano: string;
    vocal: string;
    full: string;
  };
  transcribing: string;
  repertoireHeading: string;
  importedHeading: string;
  emptyDropHint: string;
  deleteSongTitle: string;
  guideFlowHead: string;
  guideFlowKeys: string;
  guideFlowHintLine1Prefix: string;
  guideFlowHintLine1Suffix: string;
  guideFlowHintLine2: string;
  guidePianoHead: string;
  guideHighPrefix: string;
  guideHighAltPrefix: string;
  guideHighAltSuffix: string;
  guideMidPrefix: string;
  guideMidSuffix: string;
  guideLowPrefix: string;
  guidePianoHintLine1Prefix: string;
  guidePianoHintLine1Suffix: string;
  guidePianoHintLine2Suffix: string;
  guideClusterExample: string;
  keyMapLabel: string;
  keyMapLow: string;
  keyMapMid: string;
  keyMapHigh: string;

  // Piano sound picker
  tierHeading: string;
  tierLabels: Record<PianoTierId, string>;
  tierNotes: Record<PianoTierId, string>;
  tierDownload: string;
  tierDownloadTitle: (label: string, size: string) => string;
  tierDownloadingTag: string;
  tierVerifyingTag: string;
  tierDownloading: (label: string) => string;
  tierVerifying: (label: string) => string;
  tierDownloadCancel: string;
  tierDownloadNote: string;
  tierDownloadWait: (waiting: string, current: string) => string;
  tierDownloadPaused: (label: string) => string;
  tierDownloadFailed: (label: string) => string;
  tierLoadingTag: string;
  tierCustom: string;
  tierCustomHint: (name: string | null) => string;
  tierLoading: (label: string) => string;
  tierManual: string;
  tierManualSteps: (label: string, file: string) => string;
  tierManualAlt: string;
  tierFolder: string;
  tierCopyPath: string;
  tierCopied: string;
  tierStartFailed: string;
  tierRetry: string;
  tierRetrying: string;
  toastTierFailed: (msg: string) => string;
  toastTierDownloadFailed: (msg: string) => string;
  toastTierCancelFailed: (msg: string) => string;

  // PianoDeck

  // PedalFooter
  pedalDefault: string;
  pedalAutoActive: string;
  pedalAutoRefresh: string;
  pedalPromptHold: string;
  pedalPromptLift: string;
  pedalSustaining: string;
  footerLeftHint: string;
  footerLayout: {
    flow: string;
    '21': string;
    '36': string;
    cluster: string;
  };

  // WaterfallStage & App
  loadingLibrary: string;
  comboUnit: string;
  bpmUnit: string;
  judgeHoldShort: string;
  judgeHoldPerfect: string;
  holdTag: string;
  dropTitle: string;
  dropDesc: string;
  unknownError: string;
  toastProgressFailed: string;
  toastLoadFailed: (msg: string) => string;
  toastListFailed: (msg: string) => string;
  toastImportedMidi: (title: string) => string;
  toastImportMidiFailed: (msg: string) => string;
  toastTranscribeStartFailed: (msg: string) => string;
  toastUnsupportedFormat: (fmt: string) => string;
  toastTranscribeDone: (title: string) => string;
  toastTranscribeFailed: (msg: string) => string;
  toastDragDropDesktopOnly: string;
  toastDeleted: (title: string) => string;
  toastDeleteFailed: (msg: string) => string;
  toastMidiDesktopOnly: string;
  toastAudioDesktopOnly: string;
  toastFilePickerFailed: (msg: string) => string;
  toastAudioPickerFailed: (msg: string) => string;
  toastRecordsSaveFailed: string;
  toastRecordsReset: string;
  result: ResultStrings;
  freestyle: FreestyleStrings;
  cards: CardStrings;
}

/** Flow wording follows the 6 / 8 key setting; read at render time through getters below. */
const six = (): boolean => getActiveFlowKeyCount() === 6;

export const STRINGS: Record<Locale, Strings> = {
  zh: {
    toggleSidebarTitle: '曲库',
    modes: {
      wait: '等待模式',
      follow: '跟随节奏',
      demo: '原曲试听',
    },
    get layoutCycleTitle() {
      return `点击切换：${six() ? '顺手 6 键 (ASD·JKL)' : '顺手 8 键 (ASDF·JKL;)'} / 21 键入门 / 36 键原声 / 和弦簇`;
    },
    layouts: {
      get flow() {
        return six() ? '顺手 6 键' : '顺手 8 键';
      },
      '21': '21 键入门',
      '36': '36 键原声',
      cluster: '和弦簇',
    },
    harmonyCycleTitle: '智能合音：按下主旋律时自动叠柔和协和和音，点击切换 关闭 / 柔和 / 丰满八度',
    harmonyShort: {
      soft: '合音：柔和',
      rich: '合音：丰满',
      off: '合音：关',
    },
    autoAccomp: '自动伴奏',
    autoAccompTitle: '左手和弦/背景伴奏由系统同步弹奏',
    accompBand: '原曲乐队',
    accompPiano: '纯钢琴伴奏',
    accompModeTitle: '一键切换原曲多乐器乐队伴奏（弦乐/吉他/贝斯/鼓组）或纯净钢琴伴奏',
    metronome: '节拍器',
    studioSettings: '键位与音效',
    langSwitchLabel: 'EN',
    langSwitchTitle: 'Switch to English',
    restartTitle: '重新开始 (F5)',
    play: '开始',
    pause: '暂停',

    playbackSpeed: '演奏速度',
    naturalTail: '自然尾音长度',
    hallReverb: '大厅混响强度',
    accompVolume: '伴奏音量',
    fallSpeed: '瀑布流下落速度',
    flowTags: {
      relaxed: '从容',
      smooth: '舒缓',
      compact: '紧凑',
    },
    keyboardLayout: '键位布局',
    layoutLong: {
      get flow() {
        return six() ? '顺手 6 键' : '顺手 8 键（含小指）';
      },
      '21': '21 键白键',
      '36': '36 键全音',
      cluster: '和弦簇',
    },
    layoutOptions: {
      get flow() {
        return six() ? '顺手 6 键（A S D · J K L）' : '顺手 8 键（含小指，A S D F · J K L ;）';
      },
      '21': '21 键白键（Q–U / A–J / Z–M）',
      '36': '36 键全音（含黑键）',
      cluster: '和弦簇（和弦挤在一小片键上）',
    },
    smartHarmony: '智能合音',
    harmonyLong: {
      soft: '柔和和声',
      rich: '丰满八度',
      off: '关闭',
    },
    harmonyOptions: {
      soft: '柔和和声',
      rich: '丰满八度',
      off: '关闭',
    },
    ergoOverlapTitle: 'K / L 跨区衔接',
    ergoOverlapDesc: '中音右侧就近按 K / L 弹高音',
    forgivingWaitTitle: '等待模式按错跳过',
    forgivingWaitDesc: '按错时提示并自动继续',
    autoPedalTitle: '自动延音踏板',
    autoPedalDesc: '随小节自动踩踏与换踏板',
    showAccompBarsTitle: '显示伴奏音条',
    showAccompBarsDesc: '在瀑布流中展示伴奏音符',
    customKeys: '自定义键位',
    flowCountSwitchTitle: '顺手键数',
    flowCount6Short: '6 键',
    flowCount8Short: '8 键',
    flowCount6Title: '顺手 6 键：A S D | J K L',
    flowCount8Title: '顺手 8 键（含小指）：A S D F | J K L ;',
    pressAnyKey: '请按任意键…',
    resetKeys: '恢复默认',
    melodyTrack: '主旋律音轨',
    trackCount: (count) => `${count} 轨`,
    smartAutoMelody: '智能推荐主旋律（自动）',
    trackOption: (index, name, noteCount) =>
      `轨 ${index + 1} · ${name || '未命名'} (${noteCount} 音)`,

    importMidi: '导入 MIDI',
    importMidiTitle: '导入本地 .mid / .midi 文件',
    aiTranscribe: '音频扒谱',
    aiTranscribeTitle: '选择 MP3 / WAV / FLAC 音频进行 AI 扒谱',
    presetRowTitle: '音频扒谱预设',
    presets: {
      piano: '钢琴独奏',
      vocal: '人声清唱',
      full: '完整歌曲',
    },
    transcribing: '正在扒谱',
    repertoireHeading: 'Repertoire · 精选曲目',
    importedHeading: 'Imported · 我的曲库',
    emptyDropHint: '拖入 MIDI 或音频文件至窗口即可快速导入并自动编配键位',
    deleteSongTitle: '删除曲目',
    get guideFlowHead() {
      return six() ? '顺手 6 键说明' : '顺手 8 键说明';
    },
    guideFlowKeys: '键位：',
    guideFlowHintLine1Prefix: '按住 ',
    guideFlowHintLine1Suffix: ' 踩延音踏板',
    get guideFlowHintLine2() {
      return six() ? '6 键更轻松，100% 还原原曲音高' : '8 键含小指，100% 还原原曲音高';
    },
    guidePianoHead: '顺手键位说明',
    guideHighPrefix: '高音：',
    guideHighAltPrefix: '（1\u0307 2\u0307 亦可按 ',
    guideHighAltSuffix: '）',
    guideMidPrefix: '中音：',
    guideMidSuffix: '（主力指区）',
    guideLowPrefix: '低音：',
    guidePianoHintLine1Prefix: '按住 ',
    guidePianoHintLine1Suffix: ' 踩延音踏板',
    guidePianoHintLine2Suffix: ' 无缝跨八度，音条主次同显',
    guideClusterExample: ' 一起按就是 C 大三和弦',
    keyMapLabel: '电脑键盘图',
    keyMapLow: '低音',
    keyMapMid: '中音',
    keyMapHigh: '高音',

    tierHeading: '钢琴音色',
    tierLabels: { plus: 'Plus', pro: 'Pro', ultra: 'Ultra' },
    tierNotes: { plus: '自带', pro: '雅马哈', ultra: '施坦威' },
    tierDownload: '下载',
    tierDownloadTitle: (label, size) => `下载 ${label}，约 ${size} MB`,
    tierDownloadingTag: '下载中',
    tierVerifyingTag: '校验中',
    tierDownloading: (label) => `正在下载 ${label}`,
    tierVerifying: (label) => `正在校验 ${label}`,
    tierDownloadCancel: '取消',
    tierDownloadNote: '下载时可以照常弹琴、换音色。',
    tierDownloadWait: (waiting, current) => `${waiting} 要等 ${current} 下完才能下载。`,
    tierDownloadPaused: (label) => `${label} 已停止下载。再点一下 ${label}，会接着上次的进度下。`,
    tierDownloadFailed: (label) => `${label} 没有下载成功`,
    tierLoadingTag: '加载中',
    tierCustom: '自定义音源',
    tierCustomHint: (name) =>
      `正在用你自己放的音源${name ? `：${name}` : ''}。想换的话，点上面任意一档。`,
    tierLoading: (label) => `正在加载 ${label}，可以接着弹，好了会自动换上。`,
    tierManual: '也可以自己放文件',
    tierManualSteps: (label, file) =>
      `把 ${file} 放进下面这个文件夹（没有就新建），再点一次 ${label}。`,
    tierManualAlt: '直接放在本程序旁边也行。',
    tierFolder: '音色目录：',
    tierCopyPath: '复制路径',
    tierCopied: '已复制',
    tierStartFailed: '没读到钢琴音色，暂时不能切换。',
    tierRetry: '重试',
    tierRetrying: '正在重试…',
    toastTierFailed: (msg) => `切换音色失败：${msg}`,
    toastTierDownloadFailed: (msg) => `没能开始下载：${msg}`,
    toastTierCancelFailed: (msg) => `没能停止下载：${msg}`,


    pedalDefault: 'SPACE 延音踏板（按住踩下）',
    pedalAutoActive: '自动延音踏板 · 延音中',
    pedalAutoRefresh: '自动延音踏板 · 换踏板',
    pedalPromptHold: '按住 SPACE 踩延音踏板',
    pedalPromptLift: '轻抬 SPACE 换踏板',
    pedalSustaining: '延音中 · 小节末轻抬换踏板',
    footerLeftHint: '左缘金色条 = 踩住空格延音 · 断口 = 轻抬换踏板',
    footerLayout: {
      get flow() {
        return six() ? '顺手 6 键 (ASD · JKL)' : '顺手 8 键 · 含小指 (ASDF · JKL;)';
      },
      '21': '21 键入门模式',
      '36': '36 键原声模式',
      cluster: '和弦簇模式',
    },

    loadingLibrary: '正在加载曲库...',
    comboUnit: 'Combo',
    bpmUnit: 'BPM',
    judgeHoldShort: '松早了 · 需长按',
    judgeHoldPerfect: '长按完美',
    holdTag: '长按',
    dropTitle: '松开即可导入曲目',
    dropDesc: '支持 .mid / .midi 乐谱，或 .mp3 / .wav / .flac 音频 AI 扒谱',
    unknownError: '未知错误',
    toastProgressFailed: '练习进度未保存，将自动重试。',
    toastLoadFailed: (msg) => `加载曲目失败：${msg}`,
    toastListFailed: (msg) => `读取曲库失败：${msg}`,
    toastImportedMidi: (title) => `已导入 MIDI：${title}`,
    toastImportMidiFailed: (msg) => `MIDI 导入失败：${msg}`,
    toastTranscribeStartFailed: (msg) => `音频扒谱启动失败：${msg}`,
    toastUnsupportedFormat: (fmt) => `不支持的文件格式：${fmt}`,
    toastTranscribeDone: (title) => `扒谱完成：${title}`,
    toastTranscribeFailed: (msg) => `扒谱失败：${msg}`,
    toastDragDropDesktopOnly: '拖拽导入 MIDI / 音频文件需要在桌面客户端（Tauri）中运行',
    toastDeleted: (title) => `已删除：${title}`,
    toastDeleteFailed: (msg) => `删除失败：${msg}`,
    toastMidiDesktopOnly: 'MIDI 导入需要在桌面客户端（Tauri）中运行',
    toastAudioDesktopOnly: '音频 AI 扒谱需要在桌面客户端（Tauri）中运行',
    toastFilePickerFailed: (msg) => `打开文件选择器失败：${msg}`,
    toastAudioPickerFailed: (msg) => `打开音频选择器失败：${msg}`,
    toastRecordsSaveFailed: '这次记录暂时没存上，不影响继续练，下次弹完会再试。',
    toastRecordsReset: '旧的练习记录文件读不出来了，已自动帮你备份好，现在从新文件继续记。',
    result: {
      playAgain: '再弹一次',
      practicePart: (n) => `只练第 ${n} 段`,
      fullTempoAgain: '原速再弹',
      details: '看细节',
      hide: '收起',
      close: '关闭',
      slowBadge: '慢速通过',
      partsLit: (lit, total) => `${total} 段亮了 ${lit} 段`,
      partTag: (n) => `第 ${n} 段`,
      partLabel: (n, lit) => `第 ${n} 段${lit ? '，已点亮' : ''}，点一下单练`,
      bestUp: (a, b) => `最高 ${a} → ${b}`,
      best: (b) => `最高 ${b}`,
      partBestUp: (a, b) => `本段最高 ${a} → ${b}`,
      partBest: (b) => `本段最高 ${b}`,
      starsAria: (n) => `${n} 颗星`,
      milestone: (m) => {
        switch (m.kind) {
          case 'first_three_stars':
            return '第一次拿到三星，这首弹得很稳了。';
          case 'all_segments_lit':
            return '整首每一段都点亮了。';
          case 'first_star':
            return '这首拿到第一颗星了。';
          case 'segment_first_lit':
            return `第 ${m.segment + 1} 段第一次点亮了。`;
          case 'best_score_up':
            return `新高了，${m.from} → ${m.to}。`;
          case 'combo_100':
            return '第一次顺顺当当连上 100 个音。';
          case 'first_play':
            return '第一次把这首完整弹下来了。';
        }
      },
      fallback: [
        '又完整走了一遍，手感会慢慢熟起来的。',
        '安静弹完一遍，本身就是练习。',
        '这一遍落下来了，歇会儿或者再来都行。',
      ],
      partLitLine: (n, v) =>
        v % 2 === 0 ? `第 ${n} 段亮了，这段已经顺手了。` : '这段点亮了，可以接回整首试试。',
      partNotLitLine: (n, v) =>
        v % 2 === 0 ? `第 ${n} 段再顺两遍，会越来越稳。` : '指法在慢慢熟，不急，放慢一点也能练。',
      starsLabel: '星级',
      bestLabel: '最高分',
      longestRunLabel: '最长连击',
      timelineHint: '点任意位置从那里开始练',
      timelineCell: (time) => `从 ${time} 开始练`,
      tones: { stable: '弹得稳', improved: '这次进步', unsteady: '还没稳' },
      suggestion: (sg, v) => {
        switch (sg.kind) {
          case 'slow_down':
            return v % 2 === 0
              ? `把速度调到 ${sg.speed_pct}%，单独顺顺第 ${sg.segment + 1} 段。`
              : `第 ${sg.segment + 1} 段有点赶，${sg.speed_pct}% 速度慢练两遍会轻松些。`;
          case 'practice_segment':
            return v % 2 === 0
              ? `可以先单独练练第 ${sg.segment + 1} 段。`
              : `第 ${sg.segment + 1} 段再拆出来过两遍，整首会顺很多。`;
          case 'try_full_speed':
            return v % 2 === 0 ? '每一段都亮了，可以试试原速弹一遍。' : '慢速已经很稳了，原速应该能接住。';
          case 'keep_going':
            return v % 2 === 0
              ? '整体已经很稳了，按自己的节奏弹就好。'
              : '这首已经很熟了，想多弹几遍或换一首都好。';
        }
      },
    },
    freestyle: {
      appPractice: '练习',
      appFreestyle: '随心弹',
      appSwitchTitle: '练习跟谱，或者随心弹',
      traceHint: '随便弹，这里会留下音迹',
      traceHintKeys: (layout) =>
        layout === '36'
          ? 'Z–M 低音 · A–J 中音 · Q–U 高音 · Shift 升半音 · Space 踏板'
          : 'Z–M 低音 · A–J 中音 · Q–U 高音 · Space 踏板',
      record: '录音',
      recordTitle: '开始录音（停止后自动存进「我的作品」）',
      stop: '停止',
      stopTitle: '停止并保存',
      countIn: (beat) => `预备 ${beat}`,
      recordingAria: (clock) => `录音中 ${clock}`,
      settings: '设置',
      works: '我的作品',
      close: '收起',
      savedAs: (title) => `已存为 ${title}`,
      rename: '改名',
      practiceIt: '拿来练',
      noTake: '没有录到音',
      saveFailed: (msg) => `作品没存上：${msg}`,
      autoStopped: '已录满 30 分钟，自动停止',
      common: '常用',
      advanced: '进阶',
      tone: '音色',
      reverb: '混响',
      transpose: '移调',
      semitones: (n) => (n === 0 ? '原调' : `${n > 0 ? '+' : ''}${n} 半音`),
      metronome: '节拍器',
      bpm: '速度',
      keyLayout: '键位',
      layout21: '21 键',
      layout36: '36 键',
      split: '左右手不同音色',
      splitDesc: '切分点以下用左手音色',
      leftVoice: '左手音色',
      programs: { 4: '电钢', 48: '弦乐', 32: '原声贝斯', 19: '风琴' },
      splitPoint: '切分点',
      octave: '八度',
      touch: '力度风格',
      touchOptions: { soft: '柔和', balanced: '均衡', bright: '明亮', breath: '自动呼吸' },
      touchBreathDesc: '同时按的键越多越轻，高音和快速连奏略轻',
      pedal: '踏板（Space）',
      pedalHold: '按住',
      pedalToggle: '切换',
      countInLabel: '录音前倒数',
      countInOff: '关',
      countInBar: '1 小节',
      webPianoOnly: '网页预览只有钢琴声',
      worksHeading: '我的作品',
      worksEmpty: '还没有作品。点 ● 录一段，停下就自动存在这里。',
      replay: '回放',
      exportMidi: '导出 MIDI',
      delete: '删除',
      confirmDelete: '再点一次删除',
      save: '保存',
      cancel: '取消',
      renameInvalid: '名字要 1–40 个字',
      renamed: (title) => `已改名为 ${title}`,
      renameFailed: (msg) => `改名失败：${msg}`,
      exported: (where) => `已导出：${where}`,
      exportFailed: (msg) => `导出失败：${msg}`,
      workSub: (bpm) => `${Math.round(bpm)} BPM · 作品`,
    },
    cards: {
      albumTitle: '收集册',
      albumOpen: '收集册',
      albumHint: '按编号排。点一张已得的卡放大看。',
      progressAria: (got, total) => `已得 ${got} / ${total} 张`,
      tiers: { bronze: '铜', silver: '银', gold: '金', prism: '幻彩' },
      slotAria: (no, how) => `第 ${no} 张，未得：${how}`,
      cardAria: (no, name) => `第 ${no} 张：${name}`,
      viewHint: '拖动转卡 · 单击翻面 · Esc 关闭',
      viewHintReduced: 'Esc 关闭',
      badgeHint: '拖动转徽章 · Esc 关闭',
      openComplete: '打开琴册',
      close: '关闭',
      tierCard: { bronze: '铜卡', silver: '银卡', gold: '金卡', prism: '幻彩卡' },
      cornerCounter: (index, total) => `第 ${index} / ${total} 张`,
      nextHint: '点一下看下一张',
      collectHint: '点一下收下',
      showAll: '全部展开',
      overviewTitle: (count, isRun) => (isRun ? `本局获得 ${count} 张成就卡` : `获得 ${count} 张成就卡`),
      overviewCollect: '收下',
      unsaved: '这张卡暂时没存上，下次存记录时会自动补上。',
      runGot: (names) => `这一局得到：${names}`,
      moreTierCards: (tier, count) => (tier === 'prism' ? `还有 ${count} 张彩色卡` : `还有 ${count} 张金卡`),
      backfilled: (n) => `补发了 ${n} 张成就卡`,
      gotCard: (names) => `得到成就卡：${names}`,
      unrevealedCard: (tier) => (tier === 'prism' ? '获得 1 张彩色卡' : '获得 1 张金卡'),
      recordsUnavailable: '练习记录读不了，这次成就卡先不记，弹琴和作品不受影响。',
      loadFailed: '卡面没加载出来，稍后再打开试试。',
      backText: {},
    },
  },

  en: {
    toggleSidebarTitle: 'Library',
    modes: {
      wait: 'Wait',
      follow: 'Follow',
      demo: 'Preview',
    },
    get layoutCycleTitle() {
      return `Cycle layout: ${six() ? 'Flow 6-Key (ASD·JKL)' : 'Flow 8-Key (ASDF·JKL;)'} / 21-Key / 36-Key / Chord Cluster`;
    },
    layouts: {
      get flow() {
        return six() ? 'Flow 6-Key' : 'Flow 8-Key';
      },
      '21': '21-Key',
      '36': '36-Key',
      cluster: 'Chord Cluster',
    },
    harmonyCycleTitle: 'Smart Harmony: layers gentle consonant harmonies on melody notes. Click to cycle Off / Soft / Rich',
    harmonyShort: {
      soft: 'Harmony: Soft',
      rich: 'Harmony: Rich',
      off: 'Harmony: Off',
    },
    autoAccomp: 'Auto-Accomp',
    autoAccompTitle: 'Automatically play left-hand chords and backing tracks in sync',
    accompBand: 'Full Band',
    accompPiano: 'Solo Piano',
    accompModeTitle: 'Switch between multi-instrument full band backing and pure solo piano accompaniment',
    metronome: 'Metronome',
    studioSettings: 'Studio',
    langSwitchLabel: '中',
    langSwitchTitle: '切换为中文',
    restartTitle: 'Restart (F5)',
    play: 'Play',
    pause: 'Pause',

    playbackSpeed: 'Playback Speed',
    naturalTail: 'Natural Release Tail',
    hallReverb: 'Hall Reverb',
    accompVolume: 'Accompaniment Volume',
    fallSpeed: 'Note Fall Speed',
    flowTags: {
      relaxed: 'Relaxed',
      smooth: 'Smooth',
      compact: 'Compact',
    },
    keyboardLayout: 'Keyboard Layout',
    layoutLong: {
      get flow() {
        return six() ? 'Flow 6-Key' : 'Flow 8-Key (with pinkies)';
      },
      '21': '21-Key',
      '36': '36-Key',
      cluster: 'Chord Cluster',
    },
    layoutOptions: {
      get flow() {
        return six() ? 'Flow 6-Key (A S D · J K L)' : 'Flow 8-Key, with pinkies (A S D F · J K L ;)';
      },
      '21': '21-Key White Keys',
      '36': '36-Key Chromatic',
      cluster: 'Chord Cluster (chords in one spot)',
    },
    smartHarmony: 'Smart Harmony',
    harmonyLong: {
      soft: 'Soft Harmony',
      rich: 'Concert Octave',
      off: 'Off',
    },
    harmonyOptions: {
      soft: 'Soft Harmony',
      rich: 'Concert Octave',
      off: 'Off',
    },
    ergoOverlapTitle: 'K / L Octave Bridge',
    ergoOverlapDesc: 'Reach upper C / D from home row',
    forgivingWaitTitle: 'Skip on Mistake',
    forgivingWaitDesc: 'Keep moving in Wait mode',
    autoPedalTitle: 'Auto Sustain',
    autoPedalDesc: 'Pedal automatically per measure',
    showAccompBarsTitle: 'Show Accompaniment',
    showAccompBarsDesc: 'Display backing notes in waterfall',
    customKeys: 'Key Bindings',
    flowCountSwitchTitle: 'Flow keys',
    flowCount6Short: '6 keys',
    flowCount8Short: '8 keys',
    flowCount6Title: 'Flow 6-Key: A S D | J K L',
    flowCount8Title: 'Flow 8-Key, with pinkies: A S D F | J K L ;',
    pressAnyKey: 'Press a key…',
    resetKeys: 'Reset',
    melodyTrack: 'Melody Track',
    trackCount: (count) => `${count} tracks`,
    smartAutoMelody: 'Smart Auto Melody',
    trackOption: (index, name, noteCount) =>
      `Track ${index + 1} · ${name || 'Untitled'} (${noteCount} notes)`,

    importMidi: 'Import MIDI',
    importMidiTitle: 'Import a local .mid / .midi file',
    aiTranscribe: 'AI Transcribe',
    aiTranscribeTitle: 'Select MP3 / WAV / FLAC audio for AI piano transcription',
    presetRowTitle: 'AI Transcription Preset',
    presets: {
      piano: 'Solo Piano',
      vocal: 'Vocals',
      full: 'Full Mix',
    },
    transcribing: 'Transcribing',
    repertoireHeading: 'Repertoire',
    importedHeading: 'My Library',
    emptyDropHint: 'Drop MIDI or audio files here to import and auto-arrange',
    deleteSongTitle: 'Delete song',
    get guideFlowHead() {
      return six() ? 'Flow 6-Key Guide' : 'Flow 8-Key Guide';
    },
    guideFlowKeys: 'Keys: ',
    guideFlowHintLine1Prefix: 'Hold ',
    guideFlowHintLine1Suffix: ' for sustain pedal',
    get guideFlowHintLine2() {
      return six()
        ? '6 easy keys, 100% original pitch'
        : '8 keys with pinkies, 100% original pitch';
    },
    guidePianoHead: 'Keyboard Guide',
    guideHighPrefix: 'High: ',
    guideHighAltPrefix: ' (C5/D5 also on ',
    guideHighAltSuffix: ')',
    guideMidPrefix: 'Mid: ',
    guideMidSuffix: ' (home row)',
    guideLowPrefix: 'Low: ',
    guidePianoHintLine1Prefix: 'Hold ',
    guidePianoHintLine1Suffix: ' for sustain pedal',
    guidePianoHintLine2Suffix: ' bridges octaves seamlessly',
    guideClusterExample: ' together play a C major chord',
    keyMapLabel: 'Computer keyboard map',
    keyMapLow: 'Low',
    keyMapMid: 'Mid',
    keyMapHigh: 'High',

    tierHeading: 'Piano Sound',
    tierLabels: { plus: 'Plus', pro: 'Pro', ultra: 'Ultra' },
    tierNotes: { plus: 'Built-in', pro: 'Yamaha', ultra: 'Steinway' },
    tierDownload: 'Get',
    tierDownloadTitle: (label, size) => `Download ${label}, about ${size} MB`,
    tierDownloadingTag: 'Getting…',
    tierVerifyingTag: 'Checking',
    tierDownloading: (label) => `Downloading ${label}`,
    tierVerifying: (label) => `Checking ${label}`,
    tierDownloadCancel: 'Cancel',
    tierDownloadNote: 'You can keep playing and switch sounds.',
    tierDownloadWait: (waiting, current) => `${waiting} can be downloaded once ${current} is done.`,
    tierDownloadPaused: (label) =>
      `${label} download stopped. Click ${label} again to continue where it left off.`,
    tierDownloadFailed: (label) => `${label} was not downloaded`,
    tierLoadingTag: 'Loading',
    tierCustom: 'Custom sound',
    tierCustomHint: (name) =>
      `Using your own sound file${name ? `: ${name}` : ''}. Pick any option above to switch.`,
    tierLoading: (label) => `Loading ${label}. Keep playing, it switches when ready.`,
    tierManual: 'Or add the file yourself',
    tierManualSteps: (label, file) =>
      `Put ${file} in this folder (create it if needed), then click ${label} again.`,
    tierManualAlt: 'Right next to the app works too.',
    tierFolder: 'Sound folder:',
    tierCopyPath: 'Copy path',
    tierCopied: 'Copied',
    tierStartFailed: 'Could not read the piano sounds, so switching is unavailable for now.',
    tierRetry: 'Retry',
    tierRetrying: 'Retrying…',
    toastTierFailed: (msg) => `Could not switch the piano sound: ${msg}`,
    toastTierDownloadFailed: (msg) => `Could not start the download: ${msg}`,
    toastTierCancelFailed: (msg) => `Could not stop the download: ${msg}`,


    pedalDefault: 'Hold SPACE for Sustain Pedal',
    pedalAutoActive: 'Auto Sustain · Active',
    pedalAutoRefresh: 'Auto Sustain · Refresh',
    pedalPromptHold: 'Hold SPACE to Sustain',
    pedalPromptLift: 'Lift SPACE to Re-pedal',
    pedalSustaining: 'Sustaining · Lift at Bar End',
    footerLeftHint: 'Left gold ribbon = Hold Space · Gap = Lift to re-pedal',
    footerLayout: {
      get flow() {
        return six() ? 'Flow 6-Key (ASD · JKL)' : 'Flow 8-Key · with pinkies (ASDF · JKL;)';
      },
      '21': '21-Key Mode',
      '36': '36-Key Chromatic',
      cluster: 'Chord Cluster',
    },

    loadingLibrary: 'Loading library...',
    comboUnit: 'Combo',
    bpmUnit: 'BPM',
    judgeHoldShort: 'HELD TOO SHORT',
    judgeHoldPerfect: 'HOLD PERFECT',
    holdTag: 'HOLD',
    dropTitle: 'Drop to Import',
    dropDesc: 'Supports .mid / .midi scores, or .mp3 / .wav / .flac audio for AI transcription',
    unknownError: 'Unknown error',
    toastProgressFailed: 'Progress could not be saved. Retrying automatically.',
    toastLoadFailed: (msg) => `Failed to load song: ${msg}`,
    toastListFailed: (msg) => `Failed to load library: ${msg}`,
    toastImportedMidi: (title) => `Imported MIDI: ${title}`,
    toastImportMidiFailed: (msg) => `MIDI import failed: ${msg}`,
    toastTranscribeStartFailed: (msg) => `Failed to start transcription: ${msg}`,
    toastUnsupportedFormat: (fmt) => `Unsupported file format: ${fmt}`,
    toastTranscribeDone: (title) => `Transcription complete: ${title}`,
    toastTranscribeFailed: (msg) => `Transcription failed: ${msg}`,
    toastDragDropDesktopOnly: 'Drag-and-drop import requires the desktop app (Tauri)',
    toastDeleted: (title) => `Deleted: ${title}`,
    toastDeleteFailed: (msg) => `Delete failed: ${msg}`,
    toastMidiDesktopOnly: 'MIDI import requires the desktop app (Tauri)',
    toastAudioDesktopOnly: 'AI audio transcription requires the desktop app (Tauri)',
    toastFilePickerFailed: (msg) => `Failed to open file picker: ${msg}`,
    toastAudioPickerFailed: (msg) => `Failed to open audio picker: ${msg}`,
    toastRecordsSaveFailed: "Couldn't save this run just now. You can keep playing—we'll try saving next time.",
    toastRecordsReset: "Your old practice log couldn't be read, so we backed it up and started a fresh one.",
    result: {
      playAgain: 'Play again',
      practicePart: (n) => `Practice part ${n}`,
      fullTempoAgain: 'Try full tempo',
      details: 'Details',
      hide: 'Hide',
      close: 'Close',
      slowBadge: 'Slow tempo',
      partsLit: (lit, total) => `${lit} of ${total} ${total === 1 ? 'part' : 'parts'} lit`,
      partTag: (n) => `Part ${n}`,
      partLabel: (n, lit) => `Part ${n}${lit ? ', lit' : ''}. Click to practice`,
      bestUp: (a, b) => `Best ${a} → ${b}`,
      best: (b) => `Best ${b}`,
      partBestUp: (a, b) => `Part best ${a} → ${b}`,
      partBest: (b) => `Part best ${b}`,
      starsAria: (n) => (n === 1 ? '1 star' : `${n} stars`),
      milestone: (m) => {
        switch (m.kind) {
          case 'first_three_stars':
            return 'First three-star run. That sounded steady.';
          case 'all_segments_lit':
            return 'Every part is lit now.';
          case 'first_star':
            return 'First star on this piece.';
          case 'segment_first_lit':
            return `Part ${m.segment + 1} lit up for the first time.`;
          case 'best_score_up':
            return `New best: ${m.from} → ${m.to}.`;
          case 'combo_100':
            return 'First time flowing through 100 notes in a row.';
          case 'first_play':
            return 'First full run of this piece.';
        }
      },
      fallback: [
        'Another full run. Your hands are getting used to it.',
        'Playing it through calmly is practice in itself.',
        "That run is done. Take a breath, or play when you're ready.",
      ],
      partLitLine: (n, v) =>
        v % 2 === 0
          ? `Part ${n} is lit. It's sitting nicely under your fingers.`
          : 'This part is lit. Try bringing it back into the full piece.',
      partNotLitLine: (n, v) =>
        v % 2 === 0
          ? `A couple more runs on part ${n} will make it feel steadier.`
          : 'The fingering is settling in. Slowing down helps too.',
      starsLabel: 'Stars',
      bestLabel: 'Best',
      longestRunLabel: 'Longest streak',
      timelineHint: 'Click anywhere to start practicing from there',
      timelineCell: (time) => `Practice from ${time}`,
      tones: { stable: 'Steady', improved: 'Improved', unsteady: 'Getting there' },
      suggestion: (sg, v) => {
        switch (sg.kind) {
          case 'slow_down':
            return v % 2 === 0
              ? `Try part ${sg.segment + 1} on its own at ${sg.speed_pct}% speed.`
              : `Part ${sg.segment + 1} feels a bit rushed—${sg.speed_pct}% speed makes it easier to settle in.`;
          case 'practice_segment':
            return v % 2 === 0
              ? `You could spend a minute on part ${sg.segment + 1} alone.`
              : `A few solo runs on part ${sg.segment + 1} will smooth out the whole piece.`;
          case 'try_full_speed':
            return v % 2 === 0
              ? 'Every part is lit—try a run at full tempo.'
              : 'Steady at this pace. Full tempo is within reach.';
          case 'keep_going':
            return v % 2 === 0
              ? 'Already steady throughout. Just play at your own pace.'
              : "You've got this one down comfortably. Stay with it, or switch pieces whenever you like.";
        }
      },
    },
    freestyle: {
      appPractice: 'Practice',
      appFreestyle: 'Freestyle',
      appSwitchTitle: 'Practice with a score, or just play',
      traceHint: 'Play anything — your notes leave a trace here',
      traceHintKeys: (layout) =>
        layout === '36'
          ? 'Z–M low · A–J middle · Q–U high · Shift for sharps · Space pedal'
          : 'Z–M low · A–J middle · Q–U high · Space pedal',
      record: 'Record',
      recordTitle: 'Start recording (saved to My Takes when you stop)',
      stop: 'Stop',
      stopTitle: 'Stop and save',
      countIn: (beat) => `Count-in ${beat}`,
      recordingAria: (clock) => `Recording ${clock}`,
      settings: 'Settings',
      works: 'My Takes',
      close: 'Close',
      savedAs: (title) => `Saved as ${title}`,
      rename: 'Rename',
      practiceIt: 'Practice it',
      noTake: 'Nothing was recorded',
      saveFailed: (msg) => `Could not save the take: ${msg}`,
      autoStopped: 'Reached 30 minutes — recording stopped',
      common: 'Common',
      advanced: 'Advanced',
      tone: 'Piano',
      reverb: 'Reverb',
      transpose: 'Transpose',
      semitones: (n) => (n === 0 ? 'Original' : `${n > 0 ? '+' : ''}${n} st`),
      metronome: 'Metronome',
      bpm: 'Tempo',
      keyLayout: 'Keys',
      layout21: '21 keys',
      layout36: '36 keys',
      split: 'Split hands',
      splitDesc: 'Notes below the split use the left-hand voice',
      leftVoice: 'Left-hand voice',
      programs: { 4: 'E-Piano', 48: 'Strings', 32: 'Acoustic Bass', 19: 'Organ' },
      splitPoint: 'Split point',
      octave: 'Octave',
      touch: 'Touch',
      touchOptions: { soft: 'Soft', balanced: 'Balanced', bright: 'Bright', breath: 'Breathing' },
      touchBreathDesc: 'Lighter with more keys held, up high, and in fast runs',
      pedal: 'Pedal (Space)',
      pedalHold: 'Hold',
      pedalToggle: 'Toggle',
      countInLabel: 'Count-in',
      countInOff: 'Off',
      countInBar: '1 bar',
      webPianoOnly: 'The browser preview plays piano only',
      worksHeading: 'My Takes',
      worksEmpty: 'No takes yet. Press ● to record — it saves here when you stop.',
      replay: 'Play back',
      exportMidi: 'Export MIDI',
      delete: 'Delete',
      confirmDelete: 'Click again to delete',
      save: 'Save',
      cancel: 'Cancel',
      renameInvalid: 'Names need 1–40 characters',
      renamed: (title) => `Renamed to ${title}`,
      renameFailed: (msg) => `Rename failed: ${msg}`,
      exported: (where) => `Exported: ${where}`,
      exportFailed: (msg) => `Export failed: ${msg}`,
      workSub: (bpm) => `${Math.round(bpm)} BPM · Take`,
    },
    cards: {
      albumTitle: 'Card Album',
      albumOpen: 'Album',
      albumHint: 'In number order. Click a card you own to look closer.',
      progressAria: (got, total) => `${got} of ${total} cards`,
      tiers: { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', prism: 'Prism' },
      slotAria: (no, how) => `No. ${no}, not yet: ${how}`,
      cardAria: (no, name) => `No. ${no}: ${name}`,
      viewHint: 'Drag to turn · Click to flip · Esc to close',
      viewHintReduced: 'Esc to close',
      badgeHint: 'Drag to turn · Esc to close',
      openComplete: 'Open piano album',
      close: 'Close',
      tierCard: { bronze: 'Bronze card', silver: 'Silver card', gold: 'Gold card', prism: 'Prism card' },
      cornerCounter: (index, total) => `${index} / ${total}`,
      nextHint: 'Click for next',
      collectHint: 'Click to collect',
      showAll: 'Show all',
      overviewTitle: (count, isRun) =>
        isRun ? `Earned ${count} card${count === 1 ? '' : 's'} this run` : `Earned ${count} card${count === 1 ? '' : 's'}`,
      overviewCollect: 'Collect',
      unsaved: "This card isn't saved yet. It will be saved the next time your records update.",
      runGot: (names) => `Earned this run: ${names}`,
      moreTierCards: (tier, count) =>
        tier === 'prism'
          ? `${count} more Prism card${count === 1 ? '' : 's'}`
          : `${count} more Gold card${count === 1 ? '' : 's'}`,
      backfilled: (n) => `${n} achievement card${n > 1 ? 's' : ''} added from your past play`,
      gotCard: (names) => `New card: ${names}`,
      unrevealedCard: (tier) => (tier === 'prism' ? 'Earned 1 Prism card' : 'Earned 1 Gold card'),
      recordsUnavailable: "Your practice log can't be read, so cards aren't saved for now. Playing and takes still work.",
      loadFailed: "The cards didn't load. Try opening the album again later.",
      backText: {
        '这一刻，你弹的是': 'THIS MOMENT, YOU PLAYED',
        '每张卡都是你弹出来的。': 'Every card here, you played for.',
      },
    },
  },
};

const BUILTIN_SONG_EN: Record<string, { title: string; subtitle: string }> = {
  '月光奏鸣曲': {
    title: 'Moonlight Sonata',
    subtitle: 'Beethoven · C# Minor · 56 BPM',
  },
  'G 大调小步舞曲': {
    title: 'Minuet in G Major',
    subtitle: 'Petzold (attr. J. S. Bach) · G Major · 112 BPM',
  },
  '卡农': {
    title: 'Canon in C',
    subtitle: 'Pachelbel · C Major · 72 BPM',
  },
  '致爱丽丝': {
    title: 'Für Elise',
    subtitle: 'Beethoven · A Minor · 92 BPM',
  },
  '小星星': {
    title: 'Twinkle Twinkle Little Star',
    subtitle: 'Mozart · C Major · 96 BPM',
  },
};

export function localizeSong(
  title: string,
  subtitle: string,
  locale: Locale,
): { title: string; subtitle: string } {
  if (locale === 'zh') {
    return { title, subtitle };
  }
  const mapped = BUILTIN_SONG_EN[title];
  if (mapped) {
    return mapped;
  }
  return { title, subtitle };
}

export function localizeAudioStatus(status: string, locale: Locale): string {
  if (locale === 'zh') {
    return status;
  }
  return status
    .replace(/音色：Yamaha\s*音乐厅大钢琴\s*\+\s*原曲乐队音源/g, 'Yamaha Concert Grand + Band SoundFont')
    .replace(/音色：Yamaha\s*音乐厅大钢琴音源/g, 'Yamaha Concert Grand SoundFont')
    .replace(/音色：音乐厅大钢琴\s*\+\s*原曲乐队音源/g, 'Concert Grand + Band SoundFont')
    .replace(/音色：音乐厅大钢琴音源/g, 'Concert Grand SoundFont')
    .replace(/自定义音源/g, 'Custom sound')
    .replace(/本地钢琴音源/g, 'Local Piano Engine')
    .replace(/Web Audio 预览引擎/g, 'Web Audio Preview')
    .replace(/音乐厅大钢琴/g, 'Concert Grand')
    .replace(/原曲乐队音源/g, 'Band SoundFont')
    .replace(/大厅混响/g, 'Hall Reverb')
    .replace(/音色：/g, 'Tone: ')
    .replace(/缓冲/g, 'Buffer');
}
