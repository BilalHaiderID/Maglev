#!/usr/bin/env node
// Tests pure folder grouping/folding helpers for the Transfers tab and persisted prefs.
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
  const f = await import('../components/transfers/folders.ts');
  const prefs = await import('../utils/prefs/transfers.ts');

  console.log('folderNameOfPath');
  check('extracts subfolder under Download/Maglev', f.folderNameOfPath('/storage/emulated/0/Download/Maglev/Videos') === 'Videos');
  check('extracts top subfolder under custom root', f.folderNameOfPath('/mnt/sd/MyDownloads/Courses/Week1', '/mnt/sd/MyDownloads') === 'Courses');
  check('returns null for root Download/Maglev itself', f.folderNameOfPath('/storage/emulated/0/Download/Maglev') === null);
  check('returns null for exact custom root', f.folderNameOfPath('/mnt/sd/MyDownloads', '/mnt/sd/MyDownloads') === null);
  check('extracts custom directory name outside root', f.folderNameOfPath('/storage/emulated/0/Podcasts') === 'Podcasts');
  check('handles empty/null path', f.folderNameOfPath(null) === null && f.folderNameOfPath('') === null);

  console.log('folderOfTransfer');
  const t = (id, extra = {}) => ({
    kind: 'torrent',
    key: `t:${id}`,
    torrent: { id, state: 'DOWNLOADING', totalSizeBytes: 1000, downloadSpeedBytes: 0, ...extra },
  });
  const d = (id, extra = {}) => ({
    kind: 'download',
    key: `d:${id}`,
    download: { id, state: 'finished', size: 500, downBps: 0, ...extra },
  });

  check('prefers sortedInto for torrents', f.folderOfTransfer(t('1', { sortedInto: 'Videos', outputFolder: '/x/Other' })) === 'Videos');
  check('prefers sortedInto for downloads', f.folderOfTransfer(d('1', { sortedInto: 'Music', folder: '/x/Other' })) === 'Music');
  check('falls back to path segment', f.folderOfTransfer(d('2', { folder: '/storage/emulated/0/Download/Maglev/Documents' })) === 'Documents');
  check('falls back to default folder name', f.folderOfTransfer(t('2', { outputFolder: '/storage/emulated/0/Download/Maglev' })) === f.DEFAULT_FOLDER_NAME);
  check('handles debrid subfolder', f.folderOfTransfer({
    kind: 'debrid',
    key: 'b:1',
    row: { job: { id: '1', debridSubfolder: 'Series/S01' }, children: [] },
  }) === 'Series');

  console.log('groupTransfersByFolder');
  const rows = [
    t('a', { sortedInto: 'Videos', totalSizeBytes: 2000, downloadSpeedBytes: 512, state: 'DOWNLOADING' }),
    d('b', { sortedInto: 'Music', size: 300, state: 'finished' }),
    t('c', { sortedInto: 'Videos', totalSizeBytes: 1000, state: 'PAUSED' }),
    d('d', { folder: '/storage/emulated/0/Download/Maglev', size: 400, state: 'finished' }),
  ];

  const expanded = f.groupTransfersByFolder(rows, new Set());
  check('emits 3 folder headers and 4 rows', expanded.length === 7, `got ${expanded.length}`);
  const headerNames = expanded.filter((x) => x.kind === 'folder').map((x) => x.name);
  check('orders named folders alphabetically with Downloads last', headerNames.join(',') === 'Music,Videos,Downloads', headerNames.join(','));
  const videosHeader = expanded.find((x) => x.kind === 'folder' && x.name === 'Videos');
  check('computes count, totalBytes, activeCount and downSpeedBytes',
    videosHeader.count === 2 && videosHeader.totalBytes === 3000 && videosHeader.activeCount === 1 && videosHeader.downSpeedBytes === 512,
    JSON.stringify(videosHeader));

  const folded = f.groupTransfersByFolder(rows, new Set(['videos']));
  check('folds collapsed folder children while keeping header', folded.length === 5, `got ${folded.length}`);
  check('marks videos header collapsed', folded.find((x) => x.kind === 'folder' && x.name === 'Videos').collapsed === true);
  check('keeps other folders expanded', folded.find((x) => x.kind === 'folder' && x.name === 'Music').collapsed === false);

  const withNotStarted = [
    { kind: 'notStarted', key: 'g:not-started', rows: [{ kind: 'torrent', id: 'ns1' }] },
    t('ns1', { sortedInto: 'Videos', state: 'PAUSED' }),
    t('live1', { sortedInto: 'Apps', state: 'DOWNLOADING' }),
  ];
  const groupedNS = f.groupTransfersByFolder(withNotStarted, new Set());
  check('keeps Not started header and its items ahead of folders',
    groupedNS.map((x) => x.key).join(',') === 'g:not-started,t:ns1,f:apps,t:live1',
    groupedNS.map((x) => x.key).join(','));

  console.log('prefs');
  check('groupByFolder defaults to true', prefs.loadTransferGroupByFolder() === true);
  prefs.saveTransferGroupByFolder(false);
  check('groupByFolder toggles to false', prefs.loadTransferGroupByFolder() === false);
  prefs.saveTransferGroupByFolder(true);
  check('groupByFolder toggles back to true', prefs.loadTransferGroupByFolder() === true);

  prefs.saveCollapsedFolders(new Set());
  prefs.toggleCollapsedFolder('videos');
  check('toggleCollapsedFolder adds folder key', prefs.loadCollapsedFolders().has('videos'));
  prefs.toggleCollapsedFolder('videos');
  check('toggleCollapsedFolder removes folder key', !prefs.loadCollapsedFolders().has('videos'));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\ntransfers folders tests passed');
}

main();
