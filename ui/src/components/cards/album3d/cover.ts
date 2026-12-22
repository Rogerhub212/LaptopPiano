import * as THREE from 'three';
import type { Locale } from '../../../i18n';
import { albumCards, engrave } from './data';
import { loadEmblems } from './emblems';
import type { AlbumCard } from './index';
import { buildAlbum, dropBars, loadBackFonts } from './model';
import type { AlbumStrings } from './strings';

export interface AlbumCover {
  scene: THREE.Scene;
  /** Turn this one. The closed album stands in it, cover towards +Z, centred, 10 wide and 5.8 high. */
  grp: THREE.Group;
  key: THREE.PointLight;
  dispose: () => void;
}

/** The closed album as a plain object. The caller owns the renderer (ACES tone mapping), camera and loop. */
export async function createAlbumCover(
  renderer: THREE.WebGLRenderer,
  opts: { cards: AlbumCard[]; cert: { date?: string }; locale: Locale; strings: AlbumStrings; sign?: string },
): Promise<AlbumCover> {
  const [emblems] = await Promise.all([loadEmblems(opts.locale), loadBackFonts(opts.locale)]);
  const cards = albumCards(opts.cards, emblems);
  const M = await buildAlbum(renderer, cards, engrave, opts.cert, opts);
  const grp = new THREE.Group(), stand = new THREE.Group();
  M.scene.add(grp); grp.add(stand); stand.add(M.book);
  stand.rotation.x = Math.PI / 2; M.book.position.y = -.56;
  dropBars(M, 0, true);
  return { scene: M.scene, grp, key: M.lamp, dispose: M.dispose };
}
