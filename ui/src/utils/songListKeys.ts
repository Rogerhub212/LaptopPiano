import { isSongActivateKey } from './keyboardTarget.ts';

/** The parts of a React or DOM keyboard event the song list handlers read. */
export interface SongKeyEvent {
  key: string;
  target: EventTarget | null;
  currentTarget: EventTarget | null;
  preventDefault(): void;
}

/**
 * Key down on a sidebar song item. Enter picks the song; Space is left to the sustain pedal.
 * Keys pressed on a child such as the delete button bubble up here and are ignored, so Enter
 * on the delete button deletes without also loading the song.
 */
export function handleSongItemKeyDown(e: SongKeyEvent, select: () => void): void {
  if (e.target !== e.currentTarget) return;
  if (isSongActivateKey(e.key)) {
    e.preventDefault();
    select();
  }
}

/**
 * Key up on a song's delete button. A button clicks itself when Space is released, and Space is
 * the sustain pedal here, so that click is cancelled. Enter still deletes.
 */
export function handleSongDeleteKeyUp(e: SongKeyEvent): void {
  if (e.key === ' ') e.preventDefault();
}
