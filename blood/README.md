# Maglev → Blood Port (`magliv-blood`)

Experimental port of Maglev's pure, platform-independent logic into [Blood](https://github.com/anomalyco/blood) (`v0.0.28`).

## Ported & verified in Blood

| Blood file | TypeScript source | What it covers |
|---|---|---|
| `format.blood` | `constants/format.ts` | Binary bytes, decimal bytes, size labels, speed formatting, ETA formatting, stream bitrates |
| `folders.blood` | `components/transfers/folders.ts` | Folder extraction from paths, transfer folder resolution, collapsible folder grouping & aggregation |
| `youtube_search.blood` | `utils/youtube/search.ts` | Video ID validation, URL encoding/builders, string-aware `ytInitialData` JSON extractor |

## Verify locally

```sh
cd blood
blood check
blood test
blood lint
```

## Not yet ported (stays on React Native + Kotlin + Rust)

- BitTorrent engine (`native/maglev-core`, `librqbit` 9.x)
- Android foreground service, SAF storage, Live Updates, WebView, SQLite, SecureStore
- `youtubedl-android` / yt-dlp + QuickJS extraction pipeline
- Navigation, tabs, swipe gestures, variable-height virtualized lists, and screens (waiting on `blood-native` maturity)
- Production HTTPS/TLS/crypto (Blood's crypto/TLS is explicitly marked unaudited in pre-alpha)
