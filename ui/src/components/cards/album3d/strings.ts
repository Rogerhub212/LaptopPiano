import type { Locale } from '../../../i18n';

/** Every fixed text drawn on the album or read out. `{date}` / `{how}` are filled in per key. */
export interface AlbumStrings {
  /** Accessible name of the whole album. */
  title: string;
  loading: string;
  open: string;
  close: string;
  seeBack: string;
  seeFront: string;
  /** Leaves the album. */
  exit: string;
  earned: string;
  locked: string;
  certTitle: string;
  certSub: string;
  wordmark: string;
  /** Back cover, three lines. */
  thanks: readonly [string, string, string];
}

/** Back cover text, final wording by Roger: do not change a single character. */
export const THANKS: Record<Locale, readonly [string, string, string]> = {
  zh: ['谢谢你，一直弹到这里。', '三十六张卡，每一张都是你亲手弹出来的。', '感谢你对 LaptopPiano 的喜爱和支持。'],
  en: ['Thank you for playing all the way here.', 'Thirty-six cards, each one earned by your own hands.', 'Thank you for loving and supporting LaptopPiano.'],
};

export const ALBUM_STRINGS: Record<Locale, AlbumStrings> = {
  zh: {
    title: '全册',
    loading: '正在打开全册…',
    open: '打开',
    close: '合上',
    seeBack: '看背面',
    seeFront: '看正面',
    exit: '返回',
    earned: '获得于 {date}',
    locked: '未得 · {how}',
    certTitle: '全册',
    certSub: '集齐 36 张',
    wordmark: 'LAPTOP PIANO',
    thanks: THANKS.zh,
  },
  en: {
    title: 'Complete album',
    loading: 'Opening the album…',
    open: 'Open',
    close: 'Close',
    seeBack: 'See back',
    seeFront: 'See front',
    exit: 'Back',
    earned: 'Earned {date}',
    locked: 'Not earned yet · {how}',
    certTitle: 'COMPLETE',
    certSub: 'All 36 cards collected',
    wordmark: 'LAPTOP PIANO',
    thanks: THANKS.en,
  },
};
