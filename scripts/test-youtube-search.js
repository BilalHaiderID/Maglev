#!/usr/bin/env node
// Tests pure YouTube search parser, ytInitialData extractor, fallback logic and recents store.
process.removeAllListeners('warning');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

async function main() {
  const yt = await import('../utils/youtube/search.ts');
  const recents = await import('../utils/prefs/youtubeSearch.ts');

  console.log('URL helpers');
  check('builds watch URL', yt.youtubeWatchUrl('dQw4w9WgXcQ') === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  check('builds search page URL', yt.youtubeSearchPageUrl('lofi beats') === 'https://www.youtube.com/results?search_query=lofi%20beats');

  console.log('parseYoutubeSearchData');
  const sample = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: 'abc123XYZ01',
                        title: { runs: [{ text: 'Demo ' }, { text: 'Video' }] },
                        ownerText: { runs: [{ text: 'Test Channel' }] },
                        lengthText: { simpleText: '12:34' },
                        shortViewCountText: { simpleText: '1.2M views' },
                        publishedTimeText: { simpleText: '2 days ago' },
                        thumbnail: {
                          thumbnails: [
                            { url: 'https://i.ytimg.com/vi/abc123XYZ01/default.jpg', width: 120 },
                            { url: 'https://i.ytimg.com/vi/abc123XYZ01/hqdefault.jpg', width: 480 },
                          ],
                        },
                      },
                    },
                    // Duplicate video ID should be ignored
                    {
                      videoRenderer: {
                        videoId: 'abc123XYZ01',
                        title: { simpleText: 'Duplicate' },
                      },
                    },
                    // Live stream
                    {
                      videoRenderer: {
                        videoId: 'liveStream99',
                        title: { simpleText: 'Live Radio' },
                        longBylineText: { simpleText: 'Radio Channel' },
                        badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW', label: 'LIVE' } }],
                      },
                    },
                    // Invalid video ID should be skipped
                    {
                      videoRenderer: {
                        videoId: 'bad',
                        title: { simpleText: 'Skip me' },
                      },
                    },
                  ],
                },
              },
              {
                continuationItemRenderer: {
                  continuationEndpoint: { continuationCommand: { token: 'NEXT_PAGE_TOKEN' } },
                },
              },
            ],
          },
        },
      },
    },
  };

  const parsed = yt.parseYoutubeSearchData(sample);
  check('parses valid unique videos only', parsed.videos.length === 2, `got ${parsed.videos.length}`);
  check('reads title, channel, duration, views, published and medium thumbnail',
    parsed.videos[0].title === 'Demo Video' &&
    parsed.videos[0].channel === 'Test Channel' &&
    parsed.videos[0].durationText === '12:34' &&
    parsed.videos[0].viewsText === '1.2M views' &&
    parsed.videos[0].publishedText === '2 days ago' &&
    parsed.videos[0].thumbnail === 'https://i.ytimg.com/vi/abc123XYZ01/hqdefault.jpg' &&
    parsed.videos[0].isLive === false,
    JSON.stringify(parsed.videos[0]));
  check('detects live streams with null duration', parsed.videos[1].isLive === true && parsed.videos[1].durationText === null);
  check('extracts continuation token', parsed.continuation === 'NEXT_PAGE_TOKEN', String(parsed.continuation));

  console.log('extractYtInitialData');
  const html = '<html><script>var ytInitialData = {"contents":{"nested":"brace } inside string"},"ok":true};</script></html>';
  const extracted = yt.extractYtInitialData(html);
  check('handles braces inside strings', extracted && extracted.ok === true && extracted.contents.nested === 'brace } inside string');
  check('returns null when marker missing', yt.extractYtInitialData('<html></html>') === null);

  console.log('searchYoutube fallback');
  let calls = 0;
  const mockHtml = `<html><script>var ytInitialData = ${JSON.stringify(sample)};</script></html>`;
  const fakeFetch = async (url) => {
    calls += 1;
    if (calls === 1) {
      check('tries InnerTube first', url.includes('/youtubei/v1/search'));
      return new Response('nope', { status: 500 });
    }
    check('falls back to HTML search page', url.includes('/results?search_query='));
    return new Response(mockHtml, { status: 200, headers: { 'Content-Type': 'text/html' } });
  };
  const fallbackRes = await yt.searchYoutube('demo', { fetchImpl: fakeFetch });
  check('fallback returns parsed videos', calls === 2 && fallbackRes.videos.length === 2, `calls=${calls}, len=${fallbackRes.videos.length}`);

  console.log('youtubeSearch recents');
  recents.clearYoutubeRecents();
  recents.addYoutubeRecent('rust tutorial');
  recents.addYoutubeRecent('expo router');
  recents.addYoutubeRecent('Rust Tutorial');
  const list = recents.loadYoutubeRecents();
  check('dedupes case-insensitively and puts newest first', list.length === 2 && list[0] === 'Rust Tutorial' && list[1] === 'expo router', JSON.stringify(list));
  recents.removeYoutubeRecent('expo router');
  check('removes entry', recents.loadYoutubeRecents().length === 1);
  recents.clearYoutubeRecents();
  check('clears all', recents.loadYoutubeRecents().length === 0);

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nyoutube search tests passed');
}

main();
