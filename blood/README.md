# Maglev → Blood Port (`magliv-blood`)

Broad port of Maglev's pure, platform-independent TypeScript and Rust core logic into [Blood](https://github.com/anomalyco/blood) (`v0.0.28`), with zero `unsafe` and passing `blood check`, `blood test`, and `blood lint`.

## Ported & verified modules (18 ported modules in 20 `.blood` files)

### Core engine (ported from Rust `native/maglev-core/src/`)
| Blood file | Original source | What it covers |
|---|---|---|
| `scheduler.blood` | `native/maglev-core/src/scheduler.rs` | `TorrentState`, `RqState`, governance/health/exemptable tags, seed limits, `derive_state`, pure slot planner `plan()` |
| `http_dl_machine.blood` | `native/maglev-core/src/http_dl/machine.rs` | Full link download state machine (`State`, `Event`, `Effect`, `PauseReason`, `DlError`, `step()`) |
| `sort.blood` | `native/maglev-core/src/sort.rs` | Download folder-by-type classifier (`Videos`, `Music`, `Images`, `Documents`, `Archives`, `Apps`, `Other`) |
| `storage_guard.blood` | `native/maglev-core/src/storage_guard.rs` | Storage reserve floor/2%/cap, hysteresis, `next_blocked`, `resume_fits` |
| `readiness.blood` | `native/maglev-core/src/readiness.rs` | `Msb0` piece bitfield checks, contiguous streaming readiness, per-file `torrent_bytes` |

### App & feature logic (ported from TypeScript `utils/`, `components/`, `constants/`)
| Blood file | Original source | What it covers |
|---|---|---|
| `format.blood` | `constants/format.ts` | Binary/decimal byte sizes, size labels, speeds, ETAs, stream bitrates |
| `rates.blood` | `utils/rates.ts` | ETA seconds, coarse time-left bands, 10% hysteresis labels |
| `folders.blood` | `components/transfers/folders.ts` | Folder path extraction, transfer folder resolution, collapsible folder grouping & aggregation |
| `transfers_model.blood` | `components/transfers/model.ts` | Transfer filter matching, combined counts, progress percent math |
| `admission.blood` | `utils/admission.ts`, `speedLimits.ts`, `bulkSummary.ts`, `lowSpace.ts` | Space admission (`Fits`/`Tight`/`DoesntFit`), `usable_free`, speed limits, bulk action summaries |
| `magnet.blood` | `utils/search/magnet.ts` | Hex & base32 info-hash normalization, magnet extraction, BEP 9 `xs`, privacy flags, `build_magnet` |
| `own_network.blood` | `utils/ownNetwork.ts` | URL host extraction, decimal/hex/octal/short IPv4 parser, IPv6/LAN/loopback SSRF detection |
| `file_kind.blood` | `utils/fileKind.ts`, `utils/addableLink.ts` | Coarse file kinds, APK detection, glyph names, addable link validation |
| `file_tree.blood` | `utils/fileTree.ts` | Common root detection, `ShowKind`, `TickState`, totals, progress, `toggle_files` |
| `feed_rules.blood` | `utils/feedRules.ts` | `S01E02` / `1x02` / anime episode parsing, show normalization, rule matching & dedupe |
| `browser_url.blood` | `utils/browserUrl.ts` | Search engine templates, validation, URL encoding, address-bar resolution |
| `video_hosts.blood` | `utils/videoSites.ts` + `constants/videoHosts.json` | Host & music-site classification for YouTube, YouTube Music, Twitch, SoundCloud, etc. |
| `youtube_search.blood` | `utils/youtube/search.ts` | Video ID validation, URL builders, string-aware `ytInitialData` extractor, full streaming `std.json.Cursor` `videoRenderer` JSON parser |

## Verify locally

```sh
cd blood
blood check
blood test
blood lint
```

## What cannot be ported to Blood yet

These layers require mature Android/system runtimes or production-audited dependencies that Blood `0.0.28` / `blood-native` do not yet provide:
- BitTorrent networking & piece I/O (`librqbit` 9.x)
- Production HTTPS/TLS/crypto (Blood's crypto/TLS is explicitly marked unaudited in pre-alpha)
- `youtubedl-android` / yt-dlp + QuickJS extraction runtime
- Android foreground service, SAF storage, Live Updates, WebView, SQLite, SecureStore
- React Native UI screens, tabs, swipe gestures, variable-height virtualized lists (waiting on `blood-native` maturity)
