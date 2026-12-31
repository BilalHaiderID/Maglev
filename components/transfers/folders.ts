/**
 * Pure folder grouping and folding helpers for the Transfers list.
 * No React imports so Node tests can import and verify this directly.
 */
import type { NotStartedHeader } from './resumeRules.ts';

export const DEFAULT_FOLDER_NAME = 'Downloads';

export interface TransferFolderHeader {
  kind: 'folder';
  key: string;
  /** Normalized key used for persisting collapsed state (lowercase). */
  folderKey: string;
  name: string;
  count: number;
  totalBytes: number;
  activeCount: number;
  downSpeedBytes: number;
  collapsed: boolean;
}

type TorrentLike = {
  id: string;
  sortedInto?: string | null;
  outputFolder?: string | null;
  totalSizeBytes?: number | null;
  includedBytes?: number | null;
  downloadSpeedBytes?: number | null;
  state?: string;
};

type DownloadLike = {
  id: string;
  sortedInto?: string | null;
  folder?: string | null;
  size?: number | null;
  downBps?: number | null;
  state?: string;
};

type DebridLike = {
  job: { id: string; debridSubfolder?: string | null };
  children: readonly DownloadLike[];
};

type TransferRowLike =
  | { kind: 'torrent'; key: string; torrent: TorrentLike }
  | { kind: 'download'; key: string; download: DownloadLike }
  | { kind: 'debrid'; key: string; row: DebridLike };

/** Strip trailing slashes and normalize separators for path comparisons. */
function cleanPath(p: string | null | undefined): string {
  if (!p) return '';
  return p.trim().replace(/\\/g, '/').replace(/\/+$/, '');
}

/** First non-empty path segment after a known root folder, or the last segment of a custom folder. */
export function folderNameOfPath(rawPath: string | null | undefined, rootFolder?: string | null): string | null {
  const path = cleanPath(rawPath);
  if (!path) return null;
  const root = cleanPath(rootFolder);
  if (root) {
    const lowPath = path.toLowerCase();
    const lowRoot = root.toLowerCase();
    if (lowPath === lowRoot) return null;
    if (lowPath.startsWith(`${lowRoot}/`)) {
      const rest = path.slice(root.length + 1).split('/').find((seg) => seg.trim().length > 0);
      return rest ? rest.trim() : null;
    }
  }
  // Common Maglev default path pattern when rootFolder isn't known yet.
  const maglevMatch = /\/download\/maglev\/([^/]+)/i.exec(path);
  if (maglevMatch?.[1]) return maglevMatch[1].trim();
  if (/\/download\/maglev$/i.test(path)) return null;
  // A content:// SAF URI often ends in encoded path segments.
  if (path.startsWith('content://')) {
    const decoded = safeDecode(path);
    const seg = decoded.replace(/\\/g, '/').split(':').pop()?.split('/').filter(Boolean).pop();
    if (!seg || /^maglev$/i.test(seg) || /^downloads?$/i.test(seg)) return null;
    return seg.trim();
  }
  const seg = path.split('/').filter(Boolean).pop();
  if (!seg || /^maglev$/i.test(seg) || /^downloads?$/i.test(seg)) return null;
  return seg.trim();
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Pick the real destination folder name for one transfer row. */
export function folderOfTransfer(item: TransferRowLike, rootFolder?: string | null): string {
  if (item.kind === 'torrent') {
    const sorted = item.torrent.sortedInto?.trim();
    if (sorted) return sorted;
    return folderNameOfPath(item.torrent.outputFolder, rootFolder) ?? DEFAULT_FOLDER_NAME;
  }
  if (item.kind === 'download') {
    const sorted = item.download.sortedInto?.trim();
    if (sorted) return sorted;
    return folderNameOfPath(item.download.folder, rootFolder) ?? DEFAULT_FOLDER_NAME;
  }
  const sub = item.row.job.debridSubfolder?.trim();
  if (sub) {
    const top = sub.replace(/\\/g, '/').split('/').find((seg) => seg.trim().length > 0);
    if (top) return top.trim();
  }
  const firstChild = item.row.children[0];
  if (firstChild) {
    const sorted = firstChild.sortedInto?.trim();
    if (sorted) return sorted;
    const fromPath = folderNameOfPath(firstChild.folder, rootFolder);
    if (fromPath) return fromPath;
  }
  return DEFAULT_FOLDER_NAME;
}

export function folderKeyOf(name: string): string {
  return name.trim().toLowerCase() || DEFAULT_FOLDER_NAME.toLowerCase();
}

function itemStats(item: TransferRowLike): { bytes: number; active: boolean; downBps: number } {
  if (item.kind === 'torrent') {
    const t = item.torrent;
    const target = t.includedBytes && t.includedBytes > 0 ? t.includedBytes : (t.totalSizeBytes ?? 0);
    const active = t.state === 'DOWNLOADING' || t.state === 'QUEUED' || t.state === 'INITIALIZING' || t.state === 'CHECKING';
    const downBps = t.state === 'DOWNLOADING' && (t.downloadSpeedBytes ?? 0) > 0 ? (t.downloadSpeedBytes ?? 0) : 0;
    return { bytes: target > 0 && Number.isFinite(target) ? target : 0, active, downBps };
  }
  if (item.kind === 'download') {
    const d = item.download;
    const active = d.state === 'downloading' || d.state === 'queued' || d.state === 'resolving' || d.state === 'verifying';
    const downBps = d.state === 'downloading' && (d.downBps ?? 0) > 0 ? (d.downBps ?? 0) : 0;
    return { bytes: d.size && d.size > 0 && Number.isFinite(d.size) ? d.size : 0, active, downBps };
  }
  let bytes = 0;
  let active = false;
  let downBps = 0;
  for (const child of item.row.children) {
    if (child.size && child.size > 0 && Number.isFinite(child.size)) bytes += child.size;
    if (child.state === 'downloading' || child.state === 'queued' || child.state === 'resolving' || child.state === 'verifying') active = true;
    if (child.state === 'downloading' && (child.downBps ?? 0) > 0) downBps += child.downBps ?? 0;
  }
  return { bytes, active, downBps };
}

/**
 * Group transfer rows into collapsible folder sections.
 * A leading `NotStartedHeader` and its `rows` stay ungrouped at the very top so "Start all" stays intact.
 * Named folders appear alphabetically (case-insensitive), with the default "Downloads" folder last.
 */
export function groupTransfersByFolder<T extends TransferRowLike>(
  items: readonly (T | NotStartedHeader)[],
  collapsed: ReadonlySet<string>,
  rootFolder?: string | null,
): (T | NotStartedHeader | TransferFolderHeader)[];
export function groupTransfersByFolder<I extends TransferRowLike | NotStartedHeader>(
  items: readonly I[],
  collapsed: ReadonlySet<string>,
  rootFolder?: string | null,
): (I | TransferFolderHeader)[];
export function groupTransfersByFolder<T extends TransferRowLike>(
  items: readonly (T | NotStartedHeader)[],
  collapsed: ReadonlySet<string>,
  rootFolder?: string | null,
): (T | NotStartedHeader | TransferFolderHeader)[] {
  if (items.length === 0) return [];

  const leading: (T | NotStartedHeader)[] = [];
  const toGroup: T[] = [];

  if (items[0]?.kind === 'notStarted') {
    const header = items[0] as NotStartedHeader;
    const queuedIds = new Set(header.rows.map((r) => `${r.kind}:${r.id}`));
    leading.push(header);
    for (let i = 1; i < items.length; i += 1) {
      const it = items[i] as T;
      const idKey = it.kind === 'torrent' ? `torrent:${it.torrent.id}` : it.kind === 'download' ? `download:${it.download.id}` : '';
      if (idKey && queuedIds.has(idKey)) leading.push(it);
      else toGroup.push(it);
    }
  } else {
    for (const it of items) {
      if (it.kind !== 'notStarted') toGroup.push(it as T);
    }
  }

  if (toGroup.length === 0) return leading;

  const buckets = new Map<string, { name: string; items: T[]; totalBytes: number; activeCount: number; downSpeedBytes: number }>();
  for (const item of toGroup) {
    const name = folderOfTransfer(item, rootFolder);
    const fKey = folderKeyOf(name);
    let bucket = buckets.get(fKey);
    if (!bucket) {
      bucket = { name, items: [], totalBytes: 0, activeCount: 0, downSpeedBytes: 0 };
      buckets.set(fKey, bucket);
    }
    const stats = itemStats(item);
    bucket.items.push(item);
    bucket.totalBytes += stats.bytes;
    if (stats.active) bucket.activeCount += 1;
    bucket.downSpeedBytes += stats.downBps;
  }

  const defaultKey = DEFAULT_FOLDER_NAME.toLowerCase();
  const sortedKeys = [...buckets.keys()].sort((a, b) => {
    if (a === defaultKey && b !== defaultKey) return 1;
    if (b === defaultKey && a !== defaultKey) return -1;
    return buckets.get(a)!.name.localeCompare(buckets.get(b)!.name, undefined, { sensitivity: 'base', numeric: true });
  });

  const out: (T | NotStartedHeader | TransferFolderHeader)[] = [...leading];
  for (const fKey of sortedKeys) {
    const b = buckets.get(fKey)!;
    const isCollapsed = collapsed.has(fKey);
    out.push({
      kind: 'folder',
      key: `f:${fKey}`,
      folderKey: fKey,
      name: b.name,
      count: b.items.length,
      totalBytes: b.totalBytes,
      activeCount: b.activeCount,
      downSpeedBytes: b.downSpeedBytes,
      collapsed: isCollapsed,
    });
    if (!isCollapsed) {
      for (const item of b.items) out.push(item);
    }
  }
  return out;
}
