import type { Locale } from '../../../i18n';
import type { CardTier } from '../../../types/cards';
import { acquireScene } from '../sceneLease';
import type { AlbumStrings } from './strings';

export { ALBUM_STRINGS, type AlbumStrings } from './strings';

export interface AlbumCard {
  displayNo: number;
  name: string;
  how: string;
  tier: CardTier;
  /** Emblem key of cards.js, or `orbit` for 星轨. */
  motif: string;
  owned: boolean;
  date?: string;
}

export interface MountedAlbum {
  open(): void;
  close(): void;
  flip(toBack?: boolean): void;
  /** True from open() on, also while the lid is still moving. */
  readonly isOpen: boolean;
  readonly isBack: boolean;
  releaseAll(): void;
  dispose(): void;
}

export interface MountAlbumOptions {
  /** Exactly the 36 numbered cards, sorted by displayNo. */
  cards: AlbumCard[];
  cert: { date?: string };
  locale: Locale;
  strings: AlbumStrings;
  reduced: boolean;
  /** Signature image url; omitted = left empty. */
  sign?: string;
  noteOn: (midi: number, velocity: number) => void;
  noteOff: (midi: number) => void;
  /** The mounted album is gone (context lost, or another 3D scene took over). Not called after dispose(). */
  onLost: () => void;
}

/** Rejects when loading fails, WebGL is missing, or the host / the scene lease goes away meanwhile. */
export async function mountAlbum(host: HTMLElement, opts: MountAlbumOptions): Promise<MountedAlbum> {
  let album: MountedAlbum | null = null;
  const attached = host.isConnected;
  const lost = () => {
    if (!album) return; // still loading: `alive` below makes the load reject
    album.dispose();
    opts.onLost();
  };
  const lease = acquireScene(lost);
  const alive = () => lease.active && (!attached || host.isConnected);
  try {
    const { createAlbum } = await import('./album');
    album = await createAlbum(host, { ...opts, onLost: lost, onDispose: lease.release }, alive);
    return album;
  } catch (e) {
    lease.release();
    throw e;
  }
}
