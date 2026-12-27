#!/usr/bin/env node
// Render both strips through the real pressables and site icons. Supply Android layout events for the scroll checks.
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const app = createApp({ realUi: true, fontScale: 2 });
  const { GroupStrip } = app.use('components/browser/GroupStrip');
  assert.equal(app.use('constants/copy').browserTabs.groups.stripSetting, 'Site icons');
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
  const fades = () => app.all('View').filter((v) => v.testID === 'group-strip-fade');
  assert.equal(fades().length, 0);
  assert.equal(app.all('Image').length, 0);
  assert.equal(button('Close News'), undefined);
  await app.show(strip({ showIcons: true }));
  assert.equal(fades().length, 2);
  for (const edge of fades()) {
    assert.equal(edge.pointerEvents, 'none');
    assert.equal(edge.importantForAccessibility, 'no-hide-descendants');
  }
  assert.equal(app.find('ScrollView').contentContainerStyle.paddingHorizontal, 16);
  assert.deepEqual(app.all('Image').map((i) => i.source.uri), ['file:///first.png', 'file:///first.png']);
  assert.equal(app.all('Pressable').length, tabs.length + 2, 'one button per tab plus overview and add');
  assert.equal(app.all('View').filter((v) => v.testID === 'group-strip-close').length, 1);
  const count = app.find('Text', (t) => t.children === tabs.length);
  const { groupColors } = app.use('constants/theme');
  assert.equal([count.style].flat().at(-1).color, groupColors.blue.dark, 'readable count matches the group arrow');
  for (const p of app.all('Pressable')) {
    assert.ok(style(p).width >= 44 && style(p).height >= 44, p.accessibilityLabel);
  }
  const first = 'News, first.example, 1 of 3';
  const next = 'News, first.example, 2 of 3';
  const close = (label) => 'Close ' + label;
  const bar = app.find('View', (v) => v.testID === 'group-strip');
  bar.ref.current = { measureInWindow: (report) => report(0, 600, 320, 56) };
  const obstacles = [];
  for (const read of noticeObstacleReads()) read((edges) => obstacles.push(edges));
  assert.deepEqual(obstacles, [{ top: 600, bottom: 656 }], 'Undo must not cover the remaining group tabs');
  assert.equal(style(button(close(first))).width, 48);
  assert.equal(button(close(first)).accessibilityState.selected, true);
  assert.equal(button(next).accessibilityState.selected, false);
  await app.run(() => button(next).onFocus({}));
  assert.ok(style(button(next)).outlineOffset <= -2);
  assert.deepEqual(actions, [], 'focus does not select');
  await app.run(() => button(next).onBlur({}));
  await press('Travel group, 3 tabs. Show group');
  await press('New tab in Travel');
  await press(next);
  assert.deepEqual(actions, ['overview', 'add', 'select:b']);
  await app.show(strip({ showIcons: true, activeId: 'b' }));
  assert.equal(button(close(next)).accessibilityState.selected, true);
  assert.equal(button(close(first)), undefined);
  assert.equal(button(first).accessibilityState.selected, false);
  button(close(next)).ref('active');
  button(first).ref('inactive');
  assert.equal(activeButtonRef.current, 'active', 'close returns focus through the new active tab');
  await press(close(next));
  await press('New tab, 3 of 3');
  assert.deepEqual(actions.slice(3), ['close:b', 'select:c']);

  const scrolls = [];
  const scroll = app.find('ScrollView');
  assert.ok(scroll.horizontal && scroll.scrollsChildToFocus);
  const nativeScroll = { scrollTo: (p) => scrolls.push(p) };
  scroll.ref(nativeScroll);
  const layout = (x, width) => ({ nativeEvent: { layout: { x, width } } });
  const slot = () => app.find('Pressable', (p) => p.accessibilityState?.selected);
  slot().onLayout(layout(480, 48));
  assert.equal(scrolls.length, 0);
  scroll.onLayout(layout(0, 220));
  function visible(x, width) {
    const pos = scrolls.at(-1);
    assert.equal(pos.animated, false);
    assert.ok(pos.x >= 0 && pos.x + 16 <= x && pos.x + width - 16 >= x + 48);
  }
  visible(480, 220);
  await app.run(() => button(first).onFocus({}));
  scroll.onLayout(layout(0, 190));
  assert.equal(scrolls.length, 1, 'do not override Android scrolling to an inactive keyboard target');
  await app.run(() => button(first).onBlur({}));
  scroll.onLayout(layout(0, 124));
  visible(480, 124);
  const beforeScroll = actions.slice();
  scroll.onScroll({ nativeEvent: { contentOffset: { x: 150 } } });
  assert.deepEqual(actions, beforeScroll, 'scroll without activating a tab');
  button('New tab, 3 of 3').onLayout(layout(180, 48));
  const prior = scrolls.length;
  await app.show(strip({ showIcons: true, activeId: 'c' }));
  assert.equal(scrolls.length, prior, 'a visible selection must not shift its neighbors');
  slot().onLayout(layout(16, 48));
  visible(16, 124);
  await press('Close New tab, 3 of 3');
  assert.equal(actions.at(-1), 'close:c');
  await app.show(strip({ showIcons: true, tabs: tabs.map((t) => ({ ...t, private: true })) }));
  assert.equal(app.all('Image').length, 0, 'private group ignores cached site icons');
  scroll.ref(null);
  await app.show(strip());
  assert.equal(button('Close News'), undefined);
  const rtlTabs = Array.from({ length: 10 }, (_, i) => ({ ...tabs[0], id: String(i) }));
  const showRtl = (activeId) => app.show(strip({ showIcons: true, tabs: rtlTabs, activeId }));
  await showRtl('0');
  const rtl = app.find('ScrollView');
  scrolls.length = 0;
  rtl.ref(nativeScroll);
  rtl.onLayout(layout(0, 224));
  assert.equal(scrolls.length, 0, 'a new strip must not use coordinates from the last scroll view');
  // Physical X values of first, middle and last icons in a right-to-left row.
  slot().onLayout(layout(448, 48));
  visible(448, 224);
  await showRtl('4');
  slot().onLayout(layout(256, 48));
  visible(256, 224);
  await showRtl('9');
  slot().onLayout(layout(16, 48));
  visible(16, 224);
  for (const reverse of [false, true]) {
    app.primitive('I18nManager').isRTL = reverse;
    const row = rtlTabs;
    const ordinal = (i, n) => reverse ? n - i : i + 1;
    const show = (list, index) => app.show(strip({ showIcons: true, tabs: reverse ? [...list].reverse() : list, activeId: list[index].id }));
    await show(row, 3);
    const tile = (index) => app.find('Pressable', (p) => p.accessibilityLabel?.endsWith(', ' + ordinal(index, 10) + ' of 10'));
    const place = (list) => list.forEach((_, i) =>
      app.find('Pressable', (p) => p.accessibilityLabel?.endsWith(', ' + ordinal(i, list.length) + ' of ' + list.length))
        .onLayout(layout(16 + i * 48, 48)));
    place(row);
    rtl.onScroll({ nativeEvent: { contentOffset: { x: 0 } } });
    scrolls.length = 0;
    const remaining = row.filter((_, i) => i !== 3);
    await show(remaining, 3);
    place(remaining);
    assert.equal(scrolls.length, 0, 'closing a tab must not reveal the successor at its old position');
    await show(remaining, 7);
    visible(352, 224);
    assert.equal(scrolls.at(-1).x, 192, 'the current tab and close badge must clear the fade');

    await show(row, 0);
    place(row);
    await app.run(() => tile(1).onFocus({}));
    scrolls.length = 0;
    await show(row, 7);
    assert.equal(scrolls.length, 0);
    await app.run(() => tile(1).onBlur({}));
    visible(352, 224);
    assert.equal(scrolls.at(-1).x, 192, 'the current tab and close badge must clear the fade');
    const touch = { nativeEvent: { identifier: 1 } };
    const before = actions.length;
    await app.run(() => tile(1).onTouchStart?.(touch));
    await app.run(() => tile(1).onPressIn(touch));
    await app.run(() => tile(1).onPressOut(touch));
    await show(row, 1);
    // The same finger moves back inside. Pressability fires onPressIn again.
    await app.run(() => tile(1).onPressIn(touch));
    await app.run(() => tile(1).onPress(touch));
    assert.equal(actions.length, before, 'an inactive touch cannot turn into Close during the press');
    await app.run(() => tile(1).onTouchStart(touch));
    await app.run(() => tile(1).onPressIn(touch));
    await app.run(() => tile(1).onPress(touch));
    assert.equal(actions.at(-1), 'close:' + row[1].id);
  }
  await app.show(strip({ showIcons: true, onClose: undefined }));
  assert.equal(button(first).accessibilityState.selected, true);
  assert.equal(app.all('View').some((v) => v.testID === 'group-strip-close'), false);
  const beforeDisabled = actions.slice();
  await press(first);
  await app.show(strip());
  await press('News, first.example');
  assert.deepEqual(actions, beforeDisabled, 'no close action for default chips or an absent handler');
  await app.unmount();
  console.log('Group strip defaults, icon navigation, close, keyboard focus, measured scroll and private fallback passed');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
