/**
 * Pure YouTube video search client and parser.
 * Uses YouTube's public InnerTube search endpoint with an HTML ytInitialData fallback.
 * No API key required, no fabricated values, and zero React imports so Node tests can import it directly.
 */
import { guardedFetch, readCapped, stoppable } from '../guardedFetch.ts';

const INNERTUBE_SEARCH_URL = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false';
const WEB_SEARCH_BASE = 'https://www.youtube.com/results';
const VIDEO_FILTER_PARAMS = 'EgIQAQ%3D%3D';
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface YoutubeVideoResult {
  id: string;
  url: string;
  title: string;
  channel: string;
  durationText: string | null;
  viewsText: string | null;
  publishedText: string | null;
  thumbnail: string | null;
  isLive: boolean;
}

export interface YoutubeSearchResponse {
  videos: YoutubeVideoResult[];
  continuation: string | null;
}

export interface SearchYoutubeOptions {
  signal?: AbortSignal;
  continuation?: string | null;
  fetchImpl?: typeof guardedFetch;
}

export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

export function youtubeSearchPageUrl(query: string): string {
  return `${WEB_SEARCH_BASE}?search_query=${encodeURIComponent(query.trim())}`;
}

/** Extract plain text from a YouTube InnerTube text node (`simpleText` or `runs[]`). */
function textOf(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as { simpleText?: unknown; runs?: unknown };
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string' ? (r as { text: string }).text : ''))
      .join('')
      .trim();
  }
  return '';
}

function pickThumbnail(node: unknown): string | null {
  if (!node || typeof node !== 'object') return null;
  const thumbs = (node as { thumbnails?: unknown }).thumbnails;
  if (!Array.isArray(thumbs) || thumbs.length === 0) return null;
  const valid = thumbs.filter(
    (t): t is { url: string; width?: number } =>
      !!t && typeof t === 'object' && typeof (t as { url?: unknown }).url === 'string' && /^https?:\/\//i.test((t as { url: string }).url),
  );
  if (valid.length === 0) return null;
  // Prefer a crisp medium thumbnail around 320-480px wide so cards stay sharp without wasting bandwidth.
  const medium = valid.find((t) => typeof t.width === 'number' && t.width >= 300 && t.width <= 640);
  return (medium ?? valid[valid.length - 1]).url;
}

function isLiveVideo(renderer: Record<string, unknown>): boolean {
  const badges = renderer.badges;
  if (Array.isArray(badges)) {
    for (const b of badges) {
      const style = (b as { metadataBadgeRenderer?: { style?: unknown; label?: unknown } })?.metadataBadgeRenderer;
      if (style?.style === 'BADGE_STYLE_TYPE_LIVE_NOW') return true;
      if (typeof style?.label === 'string' && /^live$/i.test(style.label.trim())) return true;
    }
  }
  const overlays = renderer.thumbnailOverlays;
  if (Array.isArray(overlays)) {
    for (const o of overlays) {
      const s = (o as { thumbnailOverlayTimeStatusRenderer?: { style?: unknown } })?.thumbnailOverlayTimeStatusRenderer?.style;
      if (s === 'LIVE') return true;
    }
  }
  return false;
}

function parseVideoRenderer(raw: unknown): YoutubeVideoResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.videoId === 'string' ? r.videoId.trim() : '';
  if (!VIDEO_ID_RE.test(id)) return null;
  const title = textOf(r.title);
  if (!title) return null;
  const channel = textOf(r.ownerText) || textOf(r.longBylineText) || textOf(r.shortBylineText);
  const live = isLiveVideo(r);
  const durationText = live ? null : textOf(r.lengthText) || null;
  const viewsText = textOf(r.shortViewCountText) || textOf(r.viewCountText) || null;
  const publishedText = textOf(r.publishedTimeText) || null;
  const thumbnail = pickThumbnail(r.thumbnail);
  return {
    id,
    url: youtubeWatchUrl(id),
    title,
    channel,
    durationText,
    viewsText,
    publishedText,
    thumbnail,
    isLive: live,
  };
}

function continuationFromItem(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const token = (raw as { continuationEndpoint?: { continuationCommand?: { token?: unknown } } })?.continuationEndpoint?.continuationCommand?.token;
  return typeof token === 'string' && token.length > 0 ? token : null;
}

function collectFromSections(sections: unknown[], videos: YoutubeVideoResult[], seen: Set<string>): string | null {
  let continuation: string | null = null;
  for (const section of sections) {
    if (!section || typeof section !== 'object') continue;
    const s = section as Record<string, unknown>;
    if (s.continuationItemRenderer && !continuation) {
      continuation = continuationFromItem(s.continuationItemRenderer);
      continue;
    }
    const items = (s.itemSectionRenderer as { contents?: unknown } | undefined)?.contents;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      if (entry.videoRenderer) {
        const parsed = parseVideoRenderer(entry.videoRenderer);
        if (parsed && !seen.has(parsed.id)) {
          seen.add(parsed.id);
          videos.push(parsed);
        }
      } else if (entry.continuationItemRenderer && !continuation) {
        continuation = continuationFromItem(entry.continuationItemRenderer);
      }
    }
  }
  return continuation;
}

/**
 * Parse a YouTube search JSON payload (either initial InnerTube/ytInitialData or a continuation page).
 */
export function parseYoutubeSearchData(data: unknown): YoutubeSearchResponse {
  const videos: YoutubeVideoResult[] = [];
  const seen = new Set<string>();
  let continuation: string | null = null;
  if (!data || typeof data !== 'object') return { videos, continuation };

  const root = data as Record<string, unknown>;
  const primarySections = (
    root.contents as {
      twoColumnSearchResultsRenderer?: {
        primaryContents?: { sectionListRenderer?: { contents?: unknown } };
      };
    } | undefined
  )?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;

  if (Array.isArray(primarySections)) {
    continuation = collectFromSections(primarySections, videos, seen);
  }

  const commands = root.onResponseReceivedCommands;
  if (Array.isArray(commands)) {
    for (const cmd of commands) {
      const items = (cmd as { appendContinuationItemsAction?: { continuationItems?: unknown } })?.appendContinuationItemsAction?.continuationItems;
      if (Array.isArray(items)) {
        const next = collectFromSections(items, videos, seen);
        if (next && !continuation) continuation = next;
      }
    }
  }

  return { videos, continuation };
}

/**
 * Extract the JSON object assigned to `ytInitialData` in a YouTube HTML page using string-aware brace matching.
 */
export function extractYtInitialData(html: string): unknown | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
  let start = -1;
  for (const m of markers) {
    const idx = html.indexOf(m);
    if (idx !== -1) {
      start = html.indexOf('{', idx + m.length);
      break;
    }
  }
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

async function readText(res: Response, stop: () => void): Promise<string> {
  const bytes = await readCapped(res, MAX_RESPONSE_BYTES, stop);
  if (!bytes) throw new Error('Unexpected response from YouTube');
  return new TextDecoder().decode(bytes);
}

async function searchViaInnerTube(
  query: string,
  continuation: string | null | undefined,
  signal: AbortSignal | undefined,
  fetchFn: typeof guardedFetch,
): Promise<YoutubeSearchResponse> {
  const body = continuation
    ? {
        context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: 'US' } },
        continuation,
      }
    : {
        context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: 'US' } },
        query,
        params: VIDEO_FILTER_PARAMS,
      };
  const request = stoppable(signal ?? new AbortController().signal);
  const res = await fetchFn(INNERTUBE_SEARCH_URL, {
    method: 'POST',
    signal: request.signal,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': DESKTOP_UA,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`YouTube returned HTTP ${res.status}`);
  const text = await readText(res, request.stop);
  const parsed = JSON.parse(text);
  return parseYoutubeSearchData(parsed);
}

async function searchViaHtml(
  query: string,
  signal: AbortSignal | undefined,
  fetchFn: typeof guardedFetch,
): Promise<YoutubeSearchResponse> {
  const url = `${WEB_SEARCH_BASE}?search_query=${encodeURIComponent(query)}&sp=${encodeURIComponent(VIDEO_FILTER_PARAMS)}`;
  const request = stoppable(signal ?? new AbortController().signal);
  const res = await fetchFn(url, {
    method: 'GET',
    signal: request.signal,
    headers: {
      Accept: 'text/html',
      'Accept-Language': 'en-US,en;q=0.9',
      'User-Agent': BROWSER_UA,
    },
  });
  if (!res.ok) throw new Error(`YouTube returned HTTP ${res.status}`);
  const html = await readText(res, request.stop);
  const data = extractYtInitialData(html);
  if (!data) throw new Error("Couldn't read YouTube search results");
  return parseYoutubeSearchData(data);
}

/**
 * Search YouTube videos. Tries InnerTube JSON first; for page 1, falls back to the HTML results page if needed.
 */
export async function searchYoutube(query: string, opts: SearchYoutubeOptions = {}): Promise<YoutubeSearchResponse> {
  const clean = query.trim();
  if (!clean && !opts.continuation) return { videos: [], continuation: null };
  const fetchFn = opts.fetchImpl ?? guardedFetch;

  try {
    const res = await searchViaInnerTube(clean, opts.continuation, opts.signal, fetchFn);
    if (res.videos.length > 0 || opts.continuation) return res;
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    if (opts.continuation) throw err;
  }

  if (opts.signal?.aborted) throw new Error('Search cancelled');
  return searchViaHtml(clean, opts.signal, fetchFn);
}
