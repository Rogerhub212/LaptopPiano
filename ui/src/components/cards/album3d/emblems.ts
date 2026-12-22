import type { Locale } from '../../../i18n';
import { loadCardRuntime } from '../cardRuntime';

// cards.js is a classic script: its top-level `const emblem` is a global binding, not a window property.
declare const emblem: ((motif: string) => string) | undefined;

export async function loadEmblems(locale: Locale): Promise<(motif: string) => string> {
  await loadCardRuntime(locale);
  if (typeof emblem !== 'function') throw new Error('cards.js has no emblem()');
  return emblem;
}
