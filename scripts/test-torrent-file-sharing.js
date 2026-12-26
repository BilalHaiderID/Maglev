#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const mod = { exports: {} };
const { outputText } = ts.transpileModule(read('components/detail/torrentFileSharing.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
new Function('module', 'exports', outputText)(mod, mod.exports);

const { prepareTorrentFileShare } = mod.exports;
const selected = new Set([0, 1]);
const files = new Map([
  [0, { index: 0, path: 'first/sample.txt', length: 8, progressBytes: 8, priority: 'normal', included: true }],
  [1, { index: 1, path: 'second/sample.txt', length: 9, progressBytes: 9, priority: 'first', included: true }],
  [2, { index: 2, path: 'other.bin', length: 16, progressBytes: 4, priority: 'normal', included: true }],
]);
const empty = new Set();
const ready = prepareTorrentFileShare(selected, files, empty, false);
assert.deepEqual(ready, { files: [
  { index: 0, path: 'first/sample.txt', length: 8 },
  { index: 1, path: 'second/sample.txt', length: 9 },
] });
assert.deepEqual(prepareTorrentFileShare(new Set([1]), files, empty, false), { files: [ready.files[1]] });
assert.match(prepareTorrentFileShare(new Set([0, 1, 2]), files, empty, false).reason, /unfinished/i);
assert.match(prepareTorrentFileShare(new Set([0, 3]), files, empty, false).reason, /missing/i);
assert.match(prepareTorrentFileShare(selected, files, new Set([1]), false).reason, /missing/i);
assert.match(prepareTorrentFileShare(selected, files, empty, true).reason, /mov/i);
assert.equal(prepareTorrentFileShare(empty, files, empty, false), null);
files.set(1, { ...files.get(1), priority: 'skip', included: false });
assert.match(prepareTorrentFileShare(selected, files, empty, false).reason, /skipped/i);
assert.deepEqual([...selected], [0, 1]);

const screen = read('app/torrent/[id].tsx');
const screenAst = ts.createSourceFile('torrent.tsx', screen, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
let handler;
function findHandler(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(screenAst) === 'handleShareFiles') {
    handler = node.initializer.getText(screenAst);
  }
  ts.forEachChild(node, findHandler);
}
findHandler(screenAst);
assert.ok(handler);

for (const label of [/label=\{allShown/, /label="Share"/]) {
  const button = screen.split('<Button').slice(1).find((source) => label.test(source.slice(0, source.indexOf('/>'))));
  assert.ok(button);
  assert.match(button, /onLabelWrap=\{stackSharePair \? undefined : onSharePairWrap\}\s+inPair\s+fullWidth/);
}
assert.match(screen, /label="Share"\s+icon="share"\s+variant="secondary"/);
assert.match(screen, /accessibilityLiveRegion="polite">\s*\{fileShareMessage\}/);

async function verifyHandoff() {
  const calls = [];
  const busy = [];
  const errors = [];
  let finishShare;
  const maglevEngine = {
    shareFiles(id, files) {
      calls.push({ id, files });
      return new Promise((resolve) => { finishShare = resolve; });
    },
  };
  const makeHandler = new Function(
    'id', 'fileShare', 'fileShareInFlight', 'setFileShareBusy', 'setFileShareError', 'maglevEngine', 'selection',
    `return ${handler}`,
  );
  const onShare = makeHandler('torrent-id', ready, { current: false },
    (value) => busy.push(value), (error) => errors.push(error), maglevEngine, selected);
  const first = onShare();
  await onShare();
  assert.deepEqual(calls, [{ id: 'torrent-id', files: ready.files }]);
  assert.deepEqual(busy, [true]);
  finishShare({ ok: false, code: 'PERMISSION' });
  await first;
  assert.equal(errors[1].selection, selected);
  assert.match(errors[1].text, /can't read/);
  assert.deepEqual(busy, [true, false]);
  const retry = onShare();
  assert.equal(calls.length, 2);
  finishShare({ ok: true });
  await retry;
  assert.equal(errors.at(-1), null);
  assert.deepEqual([...selected], [0, 1]);
  console.log('Torrent file sharing selection and screen wiring passed');
}

async function verifyAccessibleRow() {
  const { createApp } = require('./lib/render-screen');
  const file = { ...files.get(0), path: 'sample.txt' };
  const torrent = { id: 'torrent-id', name: 'Bundle', state: 'DOWNLOADING', totalBytes: 30, progressBytes: 17, outputFolder: '/storage/emulated/0/Download/Maglev' };
  const unfinished = { ...files.get(2), path: 'unfinished.bin' };
  const detail = { snapshot: torrent, files: [file, unfinished], peers: [], trackers: [] };
  const app = createApp({
    params: { id: torrent.id },
    realUi: true,
    engine: { shareFiles: async () => ({ ok: true }) },
    stubs: {
      'components/ui/useMotion': { useMotion: () => ({ disabled: true }) },
      'components/detail/useTorrentDetail': { useTorrentDetail: () => ({ detail, status: 'ready' }) },
    },
  });
  const Screen = app.use('app/torrent/[id].tsx').default;
  await app.mount(app.React.createElement(Screen));
  try {
    const row = () => app.find('Pressable', (props) => props.accessibilityLabel?.startsWith(file.path + ','));
    assert.match(row().accessibilityHint, /select/i);
    assert.ok(row().accessibilityActions.some((action) => action.name === 'selectFile'));
    await app.run(() => row().onAccessibilityAction({ nativeEvent: { actionName: 'selectFile' } }));
    assert.equal(row().accessibilityRole, 'checkbox');
    assert.equal(row().accessibilityState.checked, true);
    assert.equal(row().accessibilityActions, undefined);
    const share = () => app.find('Pressable', (props) => props.accessibilityLabel === 'Share selected files');
    const unfinishedRow = () => app.find('Pressable', (props) => props.accessibilityLabel?.startsWith(unfinished.path + ','));
    assert.equal(share().disabled, false);
    await app.run(() => unfinishedRow().onPress());
    assert.equal(share().disabled, true);
    assert.match(app.text, /Deselect unfinished files/);
    await app.run(() => unfinishedRow().onPress());
    await app.run(() => share().onPress());
    assert.deepEqual(app.calls.find(([method]) => method === 'shareFiles'),
      ['shareFiles', torrent.id, [{ index: file.index, path: file.path, length: file.length }]]);
    assert.equal(row().accessibilityState.checked, true);
    await app.run(() => row().onPress());
    assert.equal(row().accessibilityRole, 'button');
  } finally {
    await app.unmount();
  }
}
async function verifyCompletedTorrentShare() {
  const { createApp } = require('./lib/render-screen');
  const selectedFile = { ...files.get(0), path: 'selected.txt' };
  const mainFile = { ...selectedFile, index: 1, path: 'main.txt', length: 9, progressBytes: 9 };
  const torrent = { id: 'torrent-id', name: 'Bundle', state: 'SEEDING', totalBytes: 17, progressBytes: 17, outputFolder: '/storage/emulated/0/Download/Maglev' };
  const detail = { snapshot: torrent, files: [selectedFile, mainFile], peers: [], trackers: [] };
  const app = createApp({
    params: { id: torrent.id },
    realUi: true,
    engine: { shareFile: async () => ({ ok: true }), shareFiles: async () => ({ ok: true }) },
    stubs: {
      'components/ui/useMotion': { useMotion: () => ({ disabled: true }) },
      'components/detail/useTorrentDetail': { useTorrentDetail: () => ({ detail, status: 'ready' }) },
    },
  });
  const Screen = app.use('app/torrent/[id].tsx').default;
  await app.mount(app.React.createElement(Screen));
  try {
    const button = (label) => app.find('Pressable', (props) => props.accessibilityLabel === label);
    const shareButtons = () => app.all('Pressable').filter((props) => props.accessibilityLabel === 'Share');
    const shareCalls = () => app.calls.filter(([method]) => method === 'shareFile' || method === 'shareFiles');
    assert.equal(shareButtons().length, 1);
    const normalRowHeight = button('Open folder').style[0].minHeight;
    await app.run(() => button('Share').onPress());
    assert.deepEqual(shareCalls(), [['shareFile', torrent.id, mainFile.index]]);
    const row = app.find('Pressable', (props) => props.accessibilityLabel?.startsWith(selectedFile.path + ','));
    await app.run(() => row.onAccessibilityAction({ nativeEvent: { actionName: 'selectFile' } }));

    assert.equal(shareButtons().length, 0, 'The main-file Share is removed during selection');
    assert.equal(button('Open folder').style[0].minHeight, normalRowHeight);
    assert.equal(button('Open folder').style[0].alignSelf, 'stretch');
    assert.ok(button('Open folder').onPress, 'Open folder stays available');
    assert.ok(button('Open').onPress, 'Open stays available');
    await app.run(() => button('Share selected files').onPress());

    await app.run(() => button('Stop selecting').onPress());
    assert.equal(shareButtons().length, 1);
    await app.run(() => button('Share').onPress());
    assert.deepEqual(shareCalls(), [
      ['shareFile', torrent.id, mainFile.index],
      ['shareFiles', torrent.id, [{ index: selectedFile.index, path: selectedFile.path, length: selectedFile.length }]],
      ['shareFile', torrent.id, mainFile.index],
    ]);
  } finally {
    await app.unmount();
  }
}

async function verifyVideoChooser() {
  const { createApp } = require('./lib/render-screen');
  const app = createApp({
    realUi: true,
    sheets: ['Sheet'],
    stubs: { 'components/ui/useMotion': { useMotion: () => ({ disabled: true }) } },
  });
  const { DoneActions } = app.use('components/detail/DoneActions.tsx');
  const videos = [
    { index: 0, path: 'episode-one.mkv', length: 8, included: true },
    { index: 1, path: 'episode-two.mkv', length: 9, included: true },
  ];
  const actions = (selecting) => app.React.createElement(DoneActions, {
    id: 'torrent-id', files: videos, selecting, onNotice() {},
  });
  await app.mount(actions(false));
  try {
    const sheet = () => app.find('Sheet');
    const button = (label) => app.find('Pressable', (props) => props.accessibilityLabel === label);
    await app.run(() => button('Share').onPress());
    assert.equal(sheet().title, 'Share which file?');
    assert.equal(sheet().visible, true);
    await app.show(actions(true));
    assert.equal(sheet().visible, false, 'Starting selection dismisses the video Share chooser');
    await app.show(actions(false));
    assert.equal(sheet().visible, false, 'Stopping selection does not restore the old Share chooser');
    await app.show(actions(true));
    await app.run(() => button('Open').onPress());
    assert.equal(sheet().title, 'Open which file?');
    assert.equal(sheet().visible, true, 'Open stays available during selection');
    assert.equal(app.calls.some(([method]) => method === 'shareFile'), false);
  } finally {
    await app.unmount();
  }
}

verifyHandoff().then(verifyCompletedTorrentShare).then(verifyAccessibleRow).then(verifyVideoChooser).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
