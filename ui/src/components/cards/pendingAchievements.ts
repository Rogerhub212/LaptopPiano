import type { AchievementEntry, RecordsMeta } from '../../types/records.ts';

type AchievementEntries =
  | Record<string, AchievementEntry>
  | Map<string, AchievementEntry>
  | Iterable<readonly [string, AchievementEntry]>;

function entriesOf(entries: AchievementEntries): Iterable<readonly [string, AchievementEntry]> {
  if (entries instanceof Map) return entries.entries();
  if (Array.isArray(entries)) return entries;
  if (typeof entries === 'object' && entries !== null && Symbol.iterator in entries) {
    return entries as Iterable<readonly [string, AchievementEntry]>;
  }
  return Object.entries(entries);
}

function copyEntry(entry: AchievementEntry): AchievementEntry {
  const copied = { ...entry };
  if (entry.cert) copied.cert = { ...entry.cert };
  else delete copied.cert;
  return copied;
}

export function createPendingAchievements() {
  const pending = new Map<string, AchievementEntry>();

  return {
    add(entries: AchievementEntries): void {
      for (const [id, entry] of entriesOf(entries)) {
        if (!pending.has(id)) pending.set(id, copyEntry(entry));
      }
    },

    mergeInto(meta: RecordsMeta): RecordsMeta {
      const achievements = { ...meta.achievements };
      for (const [id, entry] of pending) {
        if (!Object.prototype.hasOwnProperty.call(achievements, id)) {
          achievements[id] = copyEntry(entry);
        }
      }
      return { ...meta, achievements };
    },

    settle(saved: RecordsMeta): void {
      for (const id of pending.keys()) {
        if (Object.prototype.hasOwnProperty.call(saved.achievements, id)) pending.delete(id);
      }
    },

    get size(): number {
      return pending.size;
    },
  };
}
