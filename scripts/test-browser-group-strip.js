#!/usr/bin/env node
// Render both strips through the real pressables and site icons. Supply Android layout events for the scroll checks.
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const app = createApp({ realUi: true, fontScale: 2 });
  const { GroupStrip } = app.use('components/browser/GroupStrip');
  const tabs = [
    { id: 'a', url: 'https://first.example/news', title: 'News' },
    { id: 'b', url: 'https://first.example/map', title: 'News' },
    { id: 'c', url: '', title: '' },
  ];
  const actions = [];
  const activeButtonRef = app.React.createRef();
  const { noticeObstacleReads } = app.use('components/ui/noticeObstacles');
  const strip = (props = {}) => app.React.createElement(GroupStrip, {
    group: { name: 'Travel', color: 'blue' }, tabs, activeId: 'a', activeButtonRef, icons: { 'first.example': 'file:///first.png' },
    onOpenGroup: () => actions.push('overview'),
    onNewTab: () => actions.push('add'),
    onSelect: (id) => actions.push('select:' + id),
    onClose: (id) => actions.push('close:' + id),
    ...props,
  });
  const button = (label) => app.find('Pressable', (p) => p.accessibilityLabel === label);
  const press = (label) => app.run(() => button(label).onPress({}));
  const style = (p) => Object.assign({}, ...p.style);
  await app.mount(strip());
  assert.match(app.text, /Travel.*first.example.*New tab/);
  assert.equal(app.all('Image').length, 0);
  assert.equal(button('Close News'), undefined);
  await app.show(strip({ experimental: true }));
  assert.deepEqual(app.all('Image').map((i) => i.source.uri), ['file:///first.png', 'file:///first.png']);
  assert.equal(app.all('Pressable').length, 6);
  for (const p of app.all('Pressable')) {
    assert.ok(style(p).width >= 44 && style(p).height >= 44, p.accessibilityLabel);
  }
  const first = 'News, first.example, 1 of 3';
  const next = 'News, first.example, 2 of 3';
  const bar = app.find('View', (v) => v.testID === 'group-strip');
  bar.ref.current = { measureInWindow: (report) => report(0, 600, 320, 56) };
  const obstacles = [];
  for (const read of noticeObstacleReads()) read((edges) => obstacles.push(edges));
  assert.deepEqual(obstacles, [{ top: 600, bottom: 656 }], 'Undo must not cover the remaining group tabs');
  assert.equal(style(button(first)).width, 48);
  assert.equal(button(first).accessibilityState.selected, true);
  assert.equal(button(next).accessibilityState.selected, false);
  await app.run(() => button(next).onFocus({}));
  assert.ok(style(button(next)).outlineOffset <= -2);
  assert.deepEqual(actions, [], 'focus does not select');
  await app.run(() => button(next).onBlur({}));
  await press('Travel group, 3 tabs. Show group');
  await press('New tab in Travel');
  await press(first);
  await press(next);
  assert.deepEqual(actions, ['overview', 'add', 'select:b']);
  await app.show(strip({ experimental: true, activeId: 'b' }));
  assert.equal(button(next).accessibilityState.selected, true);
  assert.equal(button(first).accessibilityState.selected, false);
  button(next).ref('active');
  button(first).ref('inactive');
  assert.equal(activeButtonRef.current, 'active', 'close returns focus through the new active tab');
  await press('Close News');
  await press('New tab, 3 of 3');
  assert.deepEqual(actions.slice(3), ['close:b', 'select:c']);

  const scrolls = [];
  const scroll = app.find('ScrollView');
  assert.ok(scroll.horizontal && scroll.scrollsChildToFocus);
  const nativeScroll = { scrollTo: (p) => scrolls.push(p) };
  scroll.ref(nativeScroll);
  const layout = (x, width) => ({ nativeEvent: { layout: { x, width } } });
  const pair = () => app.find('View', (p) => p.onLayout);
  pair().onLayout(layout(480, 92));
  assert.equal(scrolls.length, 0);
  scroll.onLayout(layout(0, 220));
  function visible(x, width) {
    const pos = scrolls.at(-1);
    assert.equal(pos.animated, false);
    assert.ok(pos.x >= 0 && pos.x <= x && pos.x + width >= x + 92);
  }
  visible(480, 220);
  await app.run(() => button(first).onFocus({}));
  scroll.onLayout(layout(0, 190));
  assert.equal(scrolls.length, 1, 'do not override Android scrolling to an inactive keyboard target');
  await app.run(() => button(first).onBlur({}));
  scroll.onLayout(layout(0, 124));
  visible(480, 124);
  await app.show(strip({ experimental: true, activeId: 'c' }));
  pair().onLayout(layout(0, 92));
  visible(0, 124);
  await press('Close New tab');
  assert.equal(actions.at(-1), 'close:c');
  await app.show(strip({ experimental: true, tabs: tabs.map((t) => ({ ...t, private: true })) }));
  assert.equal(app.all('Image').length, 0, 'private group ignores cached site icons');
  scroll.ref(null);
  await app.show(strip());
  assert.equal(button('Close News'), undefined);
  const rtlTabs = Array.from({ length: 10 }, (_, i) => ({ ...tabs[0], id: String(i) }));
  const showRtl = (activeId) => app.show(strip({ experimental: true, tabs: rtlTabs, activeId }));
  await showRtl('0');
  const rtl = app.find('ScrollView');
  scrolls.length = 0;
  rtl.ref(nativeScroll);
  rtl.onLayout(layout(0, 192));
  assert.equal(scrolls.length, 0, 'a new strip must not use coordinates from the last scroll view');
  // Physical X values of first, middle and last pairs in a right-to-left row.
  pair().onLayout(layout(432, 92));
  visible(432, 192);
  await showRtl('4');
  pair().onLayout(layout(240, 92));
  visible(240, 192);
  await showRtl('9');
  pair().onLayout(layout(0, 92));
  visible(0, 192);
  await app.unmount();
  console.log('Group strip defaults, icon navigation, close, keyboard focus, measured scroll and private fallback passed');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
