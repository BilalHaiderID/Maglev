/**
 * Persisted recent searches for the YouTube search screen.
 * Uses expo-sqlite/kv-store via kv.ts; falls back to memory in Node tests.
 */
import { kvGet, kvSet } from './kv.ts';

const KEY = 'maglev.youtube.recents.v1';
const MAX_RECENTS = 10;

export function loadYoutubeRecents(): string[] {
  const raw = kvGet(KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

export function addYoutubeRecent(query: string): string[] {
  const clean = query.trim();
  if (clean.length < 2) return loadYoutubeRecents();
  const prev = loadYoutubeRecents();
  const low = clean.toLowerCase();
  const next = [clean, ...prev.filter((item) => item.toLowerCase() !== low)].slice(0, MAX_RECENTS);
  kvSet(KEY, JSON.stringify(next));
  return next;
}

export function removeYoutubeRecent(query: string): string[] {
  const low = query.trim().toLowerCase();
  const next = loadYoutubeRecents().filter((item) => item.toLowerCase() !== low);
  kvSet(KEY, JSON.stringify(next));
  return next;
}

export function clearYoutubeRecents(): string[] {
  kvSet(KEY, JSON.stringify([]));
  return [];
}
