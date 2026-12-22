import type { CardDef, CertView } from '../../types/cards.ts';
import type { AchievementEntry, SongRecord } from '../../types/records.ts';
import { CARD_DEFS, isLongEnough } from '../../utils/cards.ts';
import type { AlbumCard } from './album3d/index.ts';

type Songs = Record<string, SongRecord>;
type Owned = Record<string, AchievementEntry>;

/** Signature on the back cover of the album; undefined = the space stays empty. */
export const ALBUM_SIGNATURE: string | undefined = new URL('./album3d/sign.png', import.meta.url).href;

const COMBO_GOAL = 1000;
const FLAWLESS_GOAL = 10;

export function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

/** `2026.12.22`, local time; undefined for a missing or broken time. */
export function unlockDate(entry: AchievementEntry | undefined): string | undefined {
  const at = Number(entry?.unlocked_at);
  if (!Number.isFinite(at) || at <= 0) return undefined;
  const d = new Date(at * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

/** 千连 and 星轨 are earned across songs: their line is the goal the records really reached. */
function milestone(def: CardDef, locale: 'zh' | 'en', songs: Songs): string | undefined {
  const all = Object.values(songs);
  if (def.badge === 'run') {
    const sum = all.reduce((total, song) => total + (Number(song.best_combo) || 0), 0);
    if (sum < COMBO_GOAL) return undefined;
    return locale === 'zh' ? `累计 ${COMBO_GOAL}` : `${COMBO_GOAL} in total`;
  }
  const done = all.filter((song) => isLongEnough(song) && Number(song.first_zero_miss_at) > 0).length;
  return done >= FLAWLESS_GOAL ? `${FLAWLESS_GOAL}/${FLAWLESS_GOAL}` : undefined;
}

function runScore(entry: AchievementEntry | undefined): string | undefined {
  const { score, stars } = entry?.cert ?? {};
  const parts: string[] = [];
  if (stars !== undefined) parts.push(`${'★'.repeat(stars)}${'☆'.repeat(Math.max(0, 3 - stars))}`);
  if (score !== undefined) parts.push(String(score));
  return parts.length > 0 ? parts.join('  ·  ') : undefined;
}

/**
 * The one place certificate rows come from (flat backs, 3D badges, pop-up). Only what was recorded
 * when the card was earned; a row with no data is left out, never filled with today's best.
 */
export function certView(
  def: CardDef,
  entry: AchievementEntry | undefined,
  songs: Songs,
  locale: 'zh' | 'en',
): CertView {
  const cert: CertView = { locale, name: def.name[locale] };
  if (def.displayNo !== null) cert.no = pad3(def.displayNo);
  const date = unlockDate(entry);
  if (date) cert.date = date;
  const song = entry?.cert?.song_title || (entry?.song_id && songs[entry.song_id]?.title_snapshot);
  if (song) cert.song = song;
  const score =
    def.badge === 'run' || def.badge === 'orbit' ? milestone(def, locale, songs) : runScore(entry);
  if (score) cert.score = score;
  return cert;
}

/** The 36 numbered cards for the 3D album, by number. */
export function albumCardList(owned: Owned, locale: 'zh' | 'en'): AlbumCard[] {
  return CARD_DEFS.flatMap((def) => {
    if (def.displayNo === null) return [];
    const card: AlbumCard = {
      displayNo: def.displayNo,
      name: def.name[locale],
      how: def.how[locale],
      tier: def.tier,
      motif: def.motif,
      owned: owned[def.id] !== undefined,
    };
    const date = unlockDate(owned[def.id]);
    if (date) card.date = date;
    return [card];
  }).sort((a, b) => a.displayNo - b.displayNo);
}
