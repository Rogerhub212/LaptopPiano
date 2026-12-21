/** Input types that take no typed text, so piano keys must keep working while they hold focus. */
const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'color',
  'image',
]);

type KeyTarget = Partial<Pick<HTMLInputElement, 'tagName' | 'type' | 'isContentEditable'>>;

/** True only where the user is really typing text. Sliders and dropdowns keep focus after use. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  const el = target as KeyTarget | null;
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.isContentEditable === true) return true;
  return el.tagName === 'INPUT' && !NON_TEXT_INPUT_TYPES.has(el.type ?? 'text');
}

/**
 * Printable key on a focused dropdown: the browser would open it or jump to a matching option
 * while the user is playing. Arrow keys, Enter, Tab and shortcuts are left alone.
 */
export function isSelectTypeahead(
  e: Pick<KeyboardEvent, 'target' | 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): boolean {
  return (
    (e.target as KeyTarget | null)?.tagName === 'SELECT' &&
    e.key.length === 1 &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey
  );
}

/**
 * Keys that pick a song from the sidebar list. Space is left out on purpose: it is the sustain
 * pedal, and a song item keeps focus after a click, so Space there would reload the song.
 */
export function isSongActivateKey(key: string): boolean {
  return key === 'Enter';
}
