#!/usr/bin/env node
// Exercise the hook and its real bridge with deferred native answers.
const assert = require('node:assert/strict');
const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
const ts = require('typescript');
function load(file, imports) {
  const js = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports = {};
  require('node:vm').runInNewContext(js, { exports, require: (id) => imports[id] }, { filename: file });
  return exports;
}

async function test() {
  const calls = [];
  let changed, state, deps, cleanup;
  const native = {
    addListener(name, fn) {
      if (name === 'onSiteIconsChanged') changed = fn;
      return { remove: () => { changed = undefined; } };
    },
    getPageIcons: (hosts) => new Promise((resolve) => calls.push({ hosts: [...hosts], resolve })),
  };
  const react = {
    forwardRef: (fn) => fn,
    useMemo: (fn) => fn(),
    useState: (initial) => [state ??= initial, (value) => { state = value; }],
    useEffect(fn, next) {
      if (deps && next.every((v, i) => deps[i] === v)) return;
      cleanup?.();
      deps = next;
      cleanup = fn();
    },
  };
  const bridge = load('modules/maglev-engine/src/MaglevBrowser.tsx', {
    react,
    'react-native': { StyleSheet: { create: (s) => s } },
    'expo-modules-core': { Platform: { OS: 'android' }, requireOptionalNativeModule: () => native, requireNativeViewManager: () => null },
  });
  const { usePageIcons, useSiteIcons, forgetSiteIcons } = load('utils/browser/siteIcons.ts', {
    react, 'maglev-engine': bridge, './tabs': { MAX_TABS: 50 }, './bookmarks': { useBookmarks: () => [] },
  });
  const answer = async (index, icons) => {
    calls[index].resolve(icons);
    await new Promise(setImmediate);
  };
  assert.equal(typeof usePageIcons, 'function');
  usePageIcons([]);
  assert.equal(calls.length, 0);
  assert.equal(changed, undefined);
  const visible = ['a.test', 'a.test', '', 'b.test'];
  usePageIcons(visible);
  usePageIcons([...visible]);
  assert.deepEqual(calls.map((c) => c.hosts), [['a.test', 'b.test']]);
  for (let i = 0; i < 100; i++) changed({ cleared: false });
  assert.equal(calls.length, 1, 'at most one lookup runs during an icon burst');
  await answer(0, { 'b.test': 'current' });
  assert.equal(calls.length, 2, 'one trailing lookup refreshes the batch');
  assert.equal(usePageIcons(visible)['b.test'], 'current', 'an ongoing burst cannot starve visible icons');
  await answer(1, { 'a.test': 'data:image/png;base64,AA==?tone=0-0' });
  assert.match(usePageIcons(visible)['a.test'], /tone=0-0$/);
  changed({ cleared: false });
  changed({ cleared: false });
  changed({ cleared: true });
  await answer(2, { 'b.test': 'late' });
  assert.equal(calls.length, 3, 'clear cancels the queued refresh');
  assert.deepEqual(Object.keys(usePageIcons(visible)), [], 'clear wins over outstanding answers');
  usePageIcons(['c.test']);
  const queued = changed;
  usePageIcons(['d.test']);
  queued({ cleared: false });
  assert.equal(calls.length, 5, 'queued events from a previous subscription have no effect');
  await answer(4, { 'd.test': 'file:///icon.png?v=1&tone=0-0' });
  await answer(3, { 'c.test': 'stale' });
  assert.deepEqual(Object.keys(usePageIcons(['d.test'])), ['d.test']);
  usePageIcons(Array.from({ length: 100 }, (_, i) => i + '.test'));
  assert.equal(calls[5].hosts.length, 50);
  usePageIcons([]);
  assert.equal(changed, undefined);
  await answer(5, { '0.test': 'late' });
  assert.deepEqual(Object.keys(usePageIcons([])), []);
  delete native.getPageIcons;
  assert.deepEqual(Object.keys(await bridge.getPageIcons(['a.test'])), []);
  native.getPageIcons = () => Promise.reject(new Error('unavailable'));
  assert.deepEqual(Object.keys(await bridge.getPageIcons(['a.test'])), []);

  state = deps = undefined;
  native.syncSiteIcons = () => new Promise((resolve) => calls.push({ resolve }));
  useSiteIcons(null);
  await answer(6, { 'e.test': 'file:///saved.png' });
  assert.equal(useSiteIcons(null)['e.test'], 'file:///saved.png');
  useSiteIcons(['e.test']);
  forgetSiteIcons();
  assert.deepEqual(Object.keys(useSiteIcons(['e.test'])), [], 'clear resets a mounted bookmark list');
  await answer(7, { 'e.test': 'file:///late.png' });
  state = deps = undefined;
  assert.deepEqual(Object.keys(useSiteIcons(null)), [], 'bookmarks cannot resurrect cleared icons');

  const dir = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  const store = read(dir + 'browser/SiteIcons.kt');
  const lookup = store.split('fun pageIcons(')[1].split('@Synchronized')[0];
  assert.match(lookup, /pending/);
  assert.match(lookup, /wanted\(context\)/);
  assert.doesNotMatch(lookup, /\.edit\(|\b(?:sync|prune|write|delete|keep|measure)\(/, 'page lookup cannot change saved icons');
  assert.match(store, /data:image\/png;base64,/);
  assert.match(store, /generation !=/);
  const offer = read(dir + 'browser/MaglevBrowserView.kt').split('override fun onReceivedIcon')[1].split('SiteIcons.offer')[0];
  for (const guard of ['privateDocument', 'privateMode', '!mediaInspection', 'pageForgotten', 'view !== webView', 'pageHost']) assert.ok(offer.includes(guard), guard);
  assert.match(read(dir + 'MaglevEngineModule.kt'), /AsyncFunction\("getPageIcons"\)/);
  console.log('Tab icon lookup, native wiring, clear, refresh, privacy guards and stale answers passed');
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
