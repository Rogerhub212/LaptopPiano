import type { PianoTierId } from '../types/music';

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
  guideFlowLeft: string;
  guideFlowRight: string;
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
  leftHand: string;
  rightHand: string;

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
  judgeTry: (keyLabel: string) => string;
  judgePress: (keyLabel: string) => string;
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
}

export const STRINGS: Record<Locale, Strings> = {
  zh: {
    toggleSidebarTitle: '曲库',
    modes: {
      wait: '等待模式',
      follow: '跟随节奏',
      demo: '原曲试听',
    },
    layoutCycleTitle: '点击切换：顺手律动 8 键 (ASDF·JKL;) / 21 键入门 / 36 键原声 / 和弦簇',
    layouts: {
      flow: '顺手 8 键',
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
      flow: '8 键演奏',
      '21': '21 键白键',
      '36': '36 键全音',
      cluster: '和弦簇',
    },
    layoutOptions: {
      flow: '8 键演奏（单排顺手）',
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
    guideFlowHead: '顺手 8 键说明',
    guideFlowLeft: '左手：',
    guideFlowRight: '右手：',
    guideFlowHintLine1Prefix: '按住 ',
    guideFlowHintLine1Suffix: ' 踩延音踏板',
    guideFlowHintLine2: '8 键轻松律动，100% 还原原曲音高',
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

    leftHand: '左手',
    rightHand: '右手',

    pedalDefault: 'SPACE 延音踏板（按住踩下）',
    pedalAutoActive: '自动延音踏板 · 延音中',
    pedalAutoRefresh: '自动延音踏板 · 换踏板',
    pedalPromptHold: '按住 SPACE 踩延音踏板',
    pedalPromptLift: '轻抬 SPACE 换踏板',
    pedalSustaining: '延音中 · 小节末轻抬换踏板',
    footerLeftHint: '左缘金色条 = 踩住空格延音 · 断口 = 轻抬换踏板',
    footerLayout: {
      flow: '顺手律动 8 键 (ASDF · JKL;)',
      '21': '21 键入门模式',
      '36': '36 键原声模式',
      cluster: '和弦簇模式',
    },

    loadingLibrary: '正在加载曲库...',
    comboUnit: 'Combo',
    bpmUnit: 'BPM',
    judgeTry: (keyLabel) => `应按 ${keyLabel}`,
    judgePress: (keyLabel) => `请按 ${keyLabel}`,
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
  },

  en: {
    toggleSidebarTitle: 'Library',
    modes: {
      wait: 'Wait',
      follow: 'Follow',
      demo: 'Preview',
    },
    layoutCycleTitle: 'Cycle layout: Flow 8-Key (ASDF·JKL;) / 21-Key / 36-Key / Chord Cluster',
    layouts: {
      flow: 'Flow 8-Key',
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
      flow: '8-Key Flow',
      '21': '21-Key',
      '36': '36-Key',
      cluster: 'Chord Cluster',
    },
    layoutOptions: {
      flow: '8-Key Flow (Home Row)',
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
    guideFlowHead: 'Flow 8-Key Guide',
    guideFlowLeft: 'Left: ',
    guideFlowRight: 'Right: ',
    guideFlowHintLine1Prefix: 'Hold ',
    guideFlowHintLine1Suffix: ' for sustain pedal',
    guideFlowHintLine2: 'Effortless 8-key flow with 100% original pitch',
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

    leftHand: 'Left',
    rightHand: 'Right',

    pedalDefault: 'Hold SPACE for Sustain Pedal',
    pedalAutoActive: 'Auto Sustain · Active',
    pedalAutoRefresh: 'Auto Sustain · Refresh',
    pedalPromptHold: 'Hold SPACE to Sustain',
    pedalPromptLift: 'Lift SPACE to Re-pedal',
    pedalSustaining: 'Sustaining · Lift at Bar End',
    footerLeftHint: 'Left gold ribbon = Hold Space · Gap = Lift to re-pedal',
    footerLayout: {
      flow: 'Flow 8-Key (ASDF · JKL;)',
      '21': '21-Key Mode',
      '36': '36-Key Chromatic',
      cluster: 'Chord Cluster',
    },

    loadingLibrary: 'Loading library...',
    comboUnit: 'Combo',
    bpmUnit: 'BPM',
    judgeTry: (keyLabel) => `Try ${keyLabel}`,
    judgePress: (keyLabel) => `Press ${keyLabel}`,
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
  },
};

const BUILTIN_SONG_EN: Record<string, { title: string; subtitle: string }> = {
  '月光奏鸣曲': {
    title: 'Moonlight Sonata',
    subtitle: 'Beethoven · C# Minor · 56 BPM',
  },
  '圣诞快乐，劳伦斯先生': {
    title: 'Merry Christmas Mr. Lawrence',
    subtitle: 'Ryuichi Sakamoto · F Major · 96 BPM',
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
