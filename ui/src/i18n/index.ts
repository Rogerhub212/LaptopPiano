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
  };
  layoutOptions: {
    flow: string;
    '21': string;
    '36': string;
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
  };

  // WaterfallStage & App
  loadingLibrary: string;
  comboUnit: string;
  bpmUnit: string;
  judgeTry: (keyLabel: string) => string;
  judgePress: (keyLabel: string) => string;
  dropTitle: string;
  dropDesc: string;
  unknownError: string;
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
    layoutCycleTitle: '点击切换：顺手律动 8 键 (ASDF·JKL;) / 21 键入门 / 36 键原声',
    layouts: {
      flow: '顺手 8 键',
      '21': '21 键入门',
      '36': '36 键原声',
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
      flow: '顺手律动 8 键',
      '21': '21 键入门',
      '36': '36 键原声',
    },
    layoutOptions: {
      flow: '顺手律动 8 键（ASDF · JKL; 肌肉记忆 + 100% 原音）',
      '21': '21 键入门（Q–U / A–J / Z–M 纯白键）',
      '36': '36 键原声（含黑键 Shift+白键）',
    },
    smartHarmony: '智能合音（和声润色）',
    harmonyLong: {
      soft: '柔和三度/六度',
      rich: '丰满八度',
      off: '关闭',
    },
    harmonyOptions: {
      soft: '柔和和音（主旋律自动叠柔和协和三/六度，推荐）',
      rich: '丰满八度（叠柔和三/六度 + 温暖低八度，音乐厅感）',
      off: '关闭合音（纯单音旋律）',
    },
    ergoOverlapTitle: '顺手双键位（K / L 承接高音 1\u0307 2\u0307）',
    ergoOverlapDesc: '从 G/H/J 过渡到高音 1\u0307/2\u0307 时推荐按 K/L，主次同显 + 乐句防抖',
    forgivingWaitTitle: '按错自动继续（流畅练习）',
    forgivingWaitDesc: '等待模式下按错键时提示正确键位并平滑推进，避免卡死打断节奏',
    autoPedalTitle: '自动延音踏板',
    autoPedalDesc: '按小节自动踩踏与换踏板；关闭时可跟随左缘提示按住 Space 手动踩踏',
    showAccompBarsTitle: '显示自动伴奏音条',
    showAccompBarsDesc: '开启后极淡展示伴奏；关闭则隐藏伴奏音条，画面更纯净',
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
    },

    loadingLibrary: '正在加载曲库...',
    comboUnit: 'Combo',
    bpmUnit: 'BPM',
    judgeTry: (keyLabel) => `应按 ${keyLabel}`,
    judgePress: (keyLabel) => `请按 ${keyLabel}`,
    dropTitle: '松开即可导入曲目',
    dropDesc: '支持 .mid / .midi 乐谱，或 .mp3 / .wav / .flac 音频 AI 扒谱',
    unknownError: '未知错误',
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
    layoutCycleTitle: 'Cycle layout: Flow 8-Key (ASDF·JKL;) / 21-Key / 36-Key',
    layouts: {
      flow: 'Flow 8-Key',
      '21': '21-Key',
      '36': '36-Key',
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
      flow: 'Flow 8-Key',
      '21': '21-Key',
      '36': '36-Key',
    },
    layoutOptions: {
      flow: 'Flow 8-Key (ASDF · JKL; muscle memory + 100% original pitch)',
      '21': '21-Key (Q–U / A–J / Z–M white keys only)',
      '36': '36-Key (chromatic with Shift + white keys)',
    },
    smartHarmony: 'Smart Harmony',
    harmonyLong: {
      soft: 'Soft 3rd / 6th',
      rich: 'Rich Octave',
      off: 'Off',
    },
    harmonyOptions: {
      soft: 'Soft Harmony (gentle consonant 3rds/6ths, recommended)',
      rich: 'Rich Octave (3rds/6ths + warm lower octave, concert hall)',
      off: 'Off (pure single-note melody)',
    },
    ergoOverlapTitle: 'Ergonomic K / L Overlap',
    ergoOverlapDesc: 'Use K/L to bridge G/H/J into high C5/D5 smoothly with phrase stabilization',
    forgivingWaitTitle: 'Auto-Advance on Mistake',
    forgivingWaitDesc: 'Show the expected key and advance smoothly on mistypes in Wait mode',
    autoPedalTitle: 'Auto Sustain Pedal',
    autoPedalDesc: 'Automatically press and refresh sustain per measure; disable for manual Space pedal',
    showAccompBarsTitle: 'Show Accompaniment Bars',
    showAccompBarsDesc: 'Subtly display backing notes in the waterfall, or hide for a cleaner stage',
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
    },

    loadingLibrary: 'Loading library...',
    comboUnit: 'Combo',
    bpmUnit: 'BPM',
    judgeTry: (keyLabel) => `Try ${keyLabel}`,
    judgePress: (keyLabel) => `Press ${keyLabel}`,
    dropTitle: 'Drop to Import',
    dropDesc: 'Supports .mid / .midi scores, or .mp3 / .wav / .flac audio for AI transcription',
    unknownError: 'Unknown error',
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
  '卡农（主题）': {
    title: 'Canon in C',
    subtitle: 'C Major · Lyrical tempo · Ideal for sustain pedal',
  },
  '卡农 · Canon in C': {
    title: 'Canon in C',
    subtitle: 'C Major · Lyrical tempo · Ideal for sustain pedal',
  },
  '致爱丽丝（开头）': {
    title: 'Für Elise',
    subtitle: 'A Minor · 3/8 time · Authentic D# / G# accidentals',
  },
  '致爱丽丝 · Für Elise': {
    title: 'Für Elise',
    subtitle: 'A Minor · 3/8 time · Authentic D# / G# accidentals',
  },
  '小星星': {
    title: 'Twinkle Twinkle Little Star',
    subtitle: 'C Major · Pure white-key beginner classic',
  },
  '小星星 · Twinkle Variations': {
    title: 'Twinkle Twinkle Little Star',
    subtitle: 'C Major · Pure white-key beginner classic',
  },
  '送别': {
    title: 'Farewell',
    subtitle: 'C Major · Expressive slow ballad',
  },
  '欢乐颂': {
    title: 'Ode to Joy',
    subtitle: 'C Major · Beethoven Symphony No. 9 theme',
  },
  '茉莉花（前半段）': {
    title: 'Jasmine Flower',
    subtitle: 'C Pentatonic · Traditional Chinese folk melody',
  },
  '两只老虎': {
    title: 'Frère Jacques',
    subtitle: 'C Major · Playful 4/4 rhythm',
  },
  '生日快乐': {
    title: 'Happy Birthday',
    subtitle: 'C Major · 3/4 waltz feel',
  },
  '铃儿响叮当': {
    title: 'Jingle Bells',
    subtitle: 'C Major · Lively dotted & eighth-note rhythm',
  },
  '新年好': {
    title: 'Happy New Year',
    subtitle: 'C Major · 3/4 waltz',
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
    .replace(/音色：音乐厅大钢琴\s*\+\s*原曲乐队音源/g, 'Concert Grand + Band SoundFont')
    .replace(/音色：音乐厅大钢琴音源/g, 'Concert Grand SoundFont')
    .replace(/本地钢琴音源/g, 'Local Piano Engine')
    .replace(/Web Audio 预览引擎/g, 'Web Audio Preview')
    .replace(/音乐厅大钢琴/g, 'Concert Grand')
    .replace(/原曲乐队音源/g, 'Band SoundFont')
    .replace(/大厅混响/g, 'Hall Reverb')
    .replace(/音色：/g, 'Tone: ')
    .replace(/缓冲/g, 'Buffer');
}
