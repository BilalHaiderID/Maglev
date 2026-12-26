#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

function mountHarness(reduced, options = {}) {
  const app = createApp({ realUi: true, ...options, stubs: {
    'react-native-gesture-handler': { GestureDetector: (props) => app.React.createElement(app.primitive('NoticeGesture'), props), usePanGesture: (options) => options },
    'components/motion/useReduceMotion': { useReduceMotion: () => reduced },
    ...options.stubs,
  } });
  return app;
}

const gesture = (app) => app.find('NoticeGesture', (p) => p.gesture?.activeOffsetX)?.gesture;
const event = (x, y = 0, canceled = false, velocityX = 0) => ({ translationX: x, translationY: y, velocityX, velocityY: 0, canceled });
const begin = (app, pan, e) => app.run(() => pan.onUpdate(e));
const end = (app, pan, e) => app.run(() => pan.onDeactivate(e));
const pause = (app, ms = 220) => app.run(() => new Promise((resolve) => setTimeout(resolve, ms)));

async function runRoot(reduced) {
  const app = mountHarness(reduced, { fontScale: reduced ? 2 : 1 });
  const { React } = app;
  const { NoticeHost } = app.use('components/ui/NoticeHost');
  const { useEngineActions } = app.use('context/EngineContext');
  let actions;
  let calls = 0;
  const Screen = () => {
    actions = useEngineActions();
    return React.createElement(NoticeHost, { stuckStart: { failed: false, onRestart: () => calls++ } });
  };
  const show = (message, extra) => actions.showNotice({ message, onAction: () => calls++, actionLabel: 'Undo', ...extra }, null);
  await app.mount(React.createElement(Screen));
  try {
    assert.equal(gesture(app), undefined, 'persistent restart has no swipe');
    await app.run(() => show('Same words'));
    const latest = gesture(app);
    assert.ok(latest, 'compact notice has a pan recognizer');
    assert.deepEqual(latest.activeOffsetX, [-12, 12]);
    assert.deepEqual(latest.failOffsetY, [-12, 12]);
    for (const e of [event(70, 100), event(30), event(100, 0, true), event(25, 0, false, -800)]) {
      await begin(app, latest, e);
      await end(app, latest, e);
      assert.match(app.text, /Same words/, 'non-horizontal, short, canceled or reversed drag stays');
    }
    const e = event(90);
    await begin(app, latest, e);
    await app.run(() => show('Same words'));
    await end(app, latest, e);
    if (!reduced) await pause(app);
    assert.match(app.text, /Same words/, 'stale release leaves the same-text replacement');
    if (!reduced) {
      await end(app, gesture(app), event(90));
      await app.run(() => show('Same words'));
      await pause(app);
      assert.match(app.text, /Same words/, 'accepted swipe cannot clear a replacement during its exit');
    }
    await app.run(() => actions.showNotice({ message: 'Waiting' }, 5000));
    const left = event(-90);
    await begin(app, gesture(app), left);
    await end(app, gesture(app), left);
    if (!reduced) await pause(app);
    assert.doesNotMatch(app.text, /Same words/);
    assert.match(app.text, /Waiting/, 'one dismissal advances the queue');
    assert.equal(calls, 0, 'swipe never invokes the notice action');

    await app.run(() => show('Accessible notice'));
    const message = app.find('Text', (p) => p.children === 'Accessible notice');
    assert.ok(message?.accessibilityActions?.some((a) => a.name === 'dismiss'), 'message exposes TalkBack dismiss');
    await app.run(() => message.onAccessibilityAction({ nativeEvent: { actionName: 'dismiss' } }));
    assert.doesNotMatch(app.text, /Accessible notice/);
    assert.equal(calls, 0, 'TalkBack dismiss never invokes Undo');

    await app.run(() => show('View this', { actionLabel: 'View', brief: true }));
    const view = app.find('Pressable', (p) => p.accessibilityLabel === 'View this View');
    assert.ok(view, 'the View pill stays tappable');
    await app.run(() => view.onPress());
    assert.doesNotMatch(app.text, /View this/);
    assert.equal(calls, 1, 'a deliberate tap still invokes the action');

    if (!reduced) {
      for (const kind of ['error', 'keep']) {
        await app.run(() => actions.showNotice({ message: 'Dismissed first', [kind]: true, actionLabel: 'Retry', onAction: () => calls++ }, 8000));
        await end(app, gesture(app), event(90));
        assert.match(app.text, /Dismissed first/, 'normal motion keeps the notice mounted for its exit');
        await app.run(() => actions.showNotice({ message: 'Second error', error: true }, 8000));
        await pause(app);
        assert.match(app.text, /Second error/, 'the overlapping error stays visible');
        const second = app.find('Text', (p) => p.children === 'Second error');
        await app.run(() => second.onAccessibilityAction({ nativeEvent: { actionName: 'dismiss' } }));
        assert.doesNotMatch(app.text, /Dismissed first/, 'an accepted swipe keeps the displaced notice out of the queue');
        assert.equal(calls, 1, 'neither dismissal invokes Retry');
      }
    }

    if (!reduced) {
      await app.run(() => actions.showNotice({ message: 'Displaced by removal', error: true }, 8000));
      await end(app, gesture(app), event(90));
      await app.run(() => actions.removeTransfers([], ['link-id']));
      await end(app, gesture(app), event(90));
      await pause(app);
      assert.doesNotMatch(app.text, /Displaced by removal/, 'a removal arriving during exit cannot revive the swiped error');
      assert.ok(!app.calls.some(([name]) => name === 'removeDownload'), 'swiping Undo never commits a removal early');
      await pause(app, 5050);
      assert.equal(app.calls.filter(([name, id]) => name === 'removeDownload' && id === 'link-id').length, 1, 'the original timer commits the removal once');
    }
  } finally {
    await app.unmount();
  }
}

async function runFound() {
  const app = mountHarness(false, { realUi: false, fontScale: 2, extraSlots: ['headerActions', 'titleSlot'], stubs: {
    'components/ui/useScreenReader': { useScreenReader: () => true },
  } });
  const { React } = app;
  const { FoundTray } = app.use('components/browser/FoundTray');
  const { useTrayNotes } = app.use('components/browser/useTrayNotes');
  app.use('utils/browser/tabData').getTabData('t');
  const { useEngineNotice } = app.use('context/EngineContext');
  const noop = () => {};
  let say;
  let rootNotice;
  let actions = 0;
  const undo = { message: 'Removed from list', ids: ['id'] };
  const sameUndo = { ...undo };
  const item = { id: 'id', url: 'https://example.org/a.pdf', name: 'A.pdf', ext: 'pdf', kind: 'document', size: 100, source: 'page' };
  const Screen = ({ open, offer }) => {
    const [current, setCurrent] = React.useState(offer);
    const tray = useTrayNotes(open);
    say = tray.say;
    rootNotice = useEngineNotice().notice;
    React.useEffect(() => setCurrent(offer), [offer]);
    return React.createElement(FoundTray, {
      tab: 't', visible: open, items: [item, { ...item, id: 'second', url: 'https://example.org/b.pdf', name: 'B.pdf' }], onClose: noop, onPick: noop, onPickStream: noop, onRemove: noop,
      onRemoveMany: noop, onClear: noop, onScanAgain: noop, onAllImages: noop, onDownloadSelected: noop,
      onQueueSelected: noop, note: tray.note, onNoteEnd: tray.end, onNoteDismiss: tray.dismiss, onNoteSeen: tray.noteSeen,
      undo: current, onUndo: () => { actions++; setCurrent(null); },
      onUndoDismiss: (expected) => setCurrent((prev) => prev === expected ? null : prev),
    });
  };
  const draw = (open, offer) => React.createElement(Screen, { open, offer });
  const right = event(90);
  await app.mount(draw(true, undo));
  try {
    const previous = gesture(app);
    assert.ok(previous, 'Files Undo is swipeable');
    await begin(app, previous, right);
    await app.show(draw(true, sameUndo));
    await end(app, previous, right);
    await pause(app);
    assert.match(app.text, /Removed from list/, 'the replacement Undo still shows');
    await end(app, gesture(app), right);
    await pause(app);
    assert.doesNotMatch(app.text, /Removed from list/);
    assert.equal(actions, 0);

    const busy = { message: 'Reading page', busy: true };
    const first = { message: 'Retry download', actionLabel: 'Retry', onAction: () => actions++, keep: true };
    await app.run(() => { say(busy, 0); say(first, 8000); });
    assert.match(app.text, /Retry download/, 'a completed note takes priority over a busy note');
    assert.ok(gesture(app));
    await end(app, gesture(app), event(-100));
    await app.show(draw(false, sameUndo));
    await pause(app, 550);
    assert.equal(rootNotice, null, 'closing during the exit does not replay the dismissed note');
    assert.equal(actions, 0);

    await app.show(draw(true, null));
    await app.run(() => say(busy, 0));
    assert.match(app.text, /Reading page/);
    assert.equal(gesture(app), undefined, 'work in progress has no swipe');

    const { foundTray } = app.use('constants/copy');
    const close = app.find('IconButton', (props) => props.accessibilityLabel === foundTray.close);
    assert.ok(close?.pressableRef, 'Files Close is a stable focus target');
    close.pressableRef.current = { nativeHandle: 42 };
    const dismissByTalkBack = async () => {
      await app.run(() => say({ message: 'Accessible Files notice' }, 4000));
      const message = app.find('Text', (p) => p.children === 'Accessible Files notice');
      await app.run(() => message.onAccessibilityAction({ nativeEvent: { actionName: 'dismiss' } }));
    };
    const focused = () => app.asides.filter(([name]) => name === 'focus');
    await dismissByTalkBack();
    await pause(app);
    assert.deepEqual(focused(), [['focus', 42]], 'accessible dismissal hands focus to the sheet header');
    const search = app.find('IconButton', (props) => props.accessibilityLabel === foundTray.searchButton);
    await app.run(() => search.onPress());
    assert.equal(app.find('IconButton', (props) => props.accessibilityLabel === foundTray.close), undefined, 'the search header replaces the normal header');
    const closeSearch = app.find('IconButton', (props) => props.accessibilityLabel === foundTray.closeSearch);
    assert.ok(closeSearch?.pressableRef, 'Close search is a stable focus target');
    closeSearch.pressableRef.current = { nativeHandle: 43 };
    await dismissByTalkBack();
    await pause(app);
    assert.deepEqual(focused(), [['focus', 42], ['focus', 43]], 'accessible dismissal hands focus to Close search while searching');
    await dismissByTalkBack();
    await app.show(draw(false, null));
    await pause(app);
    assert.deepEqual(focused(), [['focus', 42], ['focus', 43]], 'a closing sheet does not reclaim focus');
  } finally {
    await app.unmount();
  }
}

async function runDetail() {
  const id = 'a'.repeat(40);
  const folder = '/storage/emulated/0/Download/Maglev';
  const snap = { id, infoHash: id, name: 'Film', state: 'DOWNLOADING', progress: 0.4, totalBytes: 1000, includedBytes: 1000, downloadedBytes: 400, progressBytes: 400, uploadedBytes: 0, downloadSpeedBytes: 100, uploadSpeedBytes: 0, peersConnected: 4, peersTotal: 9, seedsConnected: 2, eta: 900, error: null, outputFolder: folder, savePath: folder, addedAt: 0, fileCount: 1, trackers: [] };
  const files = [{ index: 0, path: 'Film.mp4', name: 'Film.mp4', length: 1000, progressBytes: 0, priority: 'normal' }];
  const app = mountHarness(false, { params: { id }, engine: {
    getDetail: async () => ({ ok: true, snapshot: snap, files, peers: [], trackers: [], pieceCount: 1, pieceLength: 1000 }),
  }, stubs: {
    'components/detail/sheets': {
      FileActionsSheet: (props) => app.React.createElement(app.primitive('FileActionsSheet'), props),
      RemoveFilesSheet: () => null,
      SavedTorrentSheet: () => null,
    },
  } });
  const { React } = app;
  const Detail = app.use('app/torrent/[id]').default;
  await app.mount(React.createElement(Detail));
  try {
    const fileActions = app.find('FileActionsSheet');
    assert.ok(fileActions?.onNotice, 'detail mounted with its file action sheet');
    const show = () => fileActions.onNotice('Local notice');
    await app.run(show);
    const old = gesture(app);
    assert.ok(old, 'detail notice has a pan recognizer');
    await end(app, old, event(-90));
    await app.run(show);
    await pause(app);
    assert.match(app.text, /Local notice/, 'old detail exit leaves the same-text replacement');
    await end(app, gesture(app), event(90));
    await pause(app);
    assert.doesNotMatch(app.text, /Local notice/);
  } finally {
    await app.unmount();
  }
}

(async () => {
  await runRoot(false);
  await runRoot(true);
  await runFound();
  await runDetail();
  console.log('PASS mounted root, detail and Files notice dismissal');
})().catch((error) => { console.error(error); process.exitCode = 1; });
