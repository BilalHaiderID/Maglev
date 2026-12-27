import React, { useCallback, useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { browserTabs } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { hostOf } from '../../utils/browserUrl';
import { isBlank, type Tab, type TabGroup } from '../../utils/browser/tabs';
import type { SiteIconMap } from '../../utils/browser/siteIcons';
import { PixelIcon } from '../PixelIcon';
import { IconButton, PressableScale } from '../ui';
import { useNoticeObstacle } from '../ui/noticeObstacles';
import { GroupDot, groupTitle } from './groupParts';
import { TabIcon } from './TabIcon';
import { titleOf } from './TabSwitcher';

const G = browserTabs.groups;
/** A chip shows at most this many characters of the host. */
const CHIP_CHARS = 14;
const ICON_TARGET = 48;

export interface GroupStripProps {
  group: TabGroup;
  /** The group's tabs, in group order. */
  tabs: Tab[];
  activeId: string;
  icons: SiteIconMap;
  experimental?: boolean;
  activeButtonRef?: React.Ref<React.ComponentRef<typeof View>>;
  onClose?: (id: string) => void;
  onSelect: (id: string) => void;
  onOpenGroup: () => void;
  onNewTab: () => void;
}

const chipText = (t: Tab): string => {
  const host = isBlank(t) ? browserTabs.switcher.blankTitle : hostOf(t.url) || t.url;
  return host.length > CHIP_CHARS ? `${host.slice(0, CHIP_CHARS - 1)}…` : host;
};

/**
 * The screen derives the strip from the tab on screen after every change (`activeGroup`), never from one handler,
 * so it is gone the moment the tab on screen is not in a group.
 */
export function GroupStrip({
  group, tabs, activeId, icons, experimental, activeButtonRef, onClose, onSelect, onOpenGroup, onNewTab,
}: GroupStripProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const bar = useRef<React.ComponentRef<typeof View>>(null);
  useNoticeObstacle(bar, (y, h) => ({ top: y, bottom: y + h }), String(experimental));
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const viewport = useRef(0);
  const focused = useRef<string | null>(null);
  const pair = useRef<{ x: number; width: number } | null>(null);

  // Host chips and icons have different scroll views. Wait for the new view's own measurements.
  const attachScroll = useCallback((node: React.ComponentRef<typeof ScrollView> | null) => {
    scroll.current = node;
    viewport.current = 0;
    pair.current = null;
    focused.current = null;
  }, []);

  // Either layout can arrive first. Measure both targets together so the close button stays in view after rotation.
  function reveal() {
    if (!pair.current || !viewport.current) return;
    // Android scrolls to keyboard focus. Leave that position alone until the user activates the focused tab.
    if (focused.current && focused.current !== activeId && tabs.some((t) => t.id === focused.current)) return;
    const { x, width } = pair.current;
    scroll.current?.scrollTo({ x: Math.max(0, x - (viewport.current - width) / 2), animated: false });
  }
  function measureViewport(event: LayoutChangeEvent) {
    if (viewport.current === event.nativeEvent.layout.width) return;
    viewport.current = event.nativeEvent.layout.width;
    reveal();
  }
  function measurePair(event: LayoutChangeEvent) {
    pair.current = event.nativeEvent.layout;
    reveal();
  }

  return (
    <View ref={experimental ? bar : undefined} collapsable={false} style={[s.bar, experimental && s.iconBar]} testID="group-strip">
      <PressableScale
        onPress={() => {
          haptic('select');
          onOpenGroup();
        }}
        accessibilityRole="button"
        accessibilityLabel={G.stripGroupLabel(group.name, tabs.length)}
        focusRingOffset={experimental ? -2 : undefined}
        style={experimental ? s.overview : s.groupButton}
      >
        {experimental ? (
          <>
            <GroupDot group={group} size={spacing.sm} />
            <View style={s.up}>
              <PixelIcon name="chevron-down" size={20} color={colors.text} />
            </View>
          </>
        ) : (
          <>
            <GroupDot group={group} />
            <Text style={s.groupName} numberOfLines={1}>
              {groupTitle(group, tabs.length)}
            </Text>
          </>
        )}
      </PressableScale>
      <ScrollView
        key={experimental ? 'icons' : 'hosts'}
        ref={attachScroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollsChildToFocus
        keyboardShouldPersistTaps={experimental ? 'handled' : undefined}
        onLayout={experimental ? measureViewport : undefined}
        contentContainerStyle={experimental ? s.icons : s.chips}
        style={s.scroll}
      >
        {tabs.map((t, index) => {
          const active = t.id === activeId;
          const host = isBlank(t) ? '' : hostOf(t.url);
          const title = titleOf(t);
          const label = host && host !== title ? `${title}, ${host}` : title;
          const button = (
            <PressableScale
              key={t.id}
              onPress={() => {
                if (active) return;
                haptic('select');
                onSelect(t.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={experimental ? `${label}, ${index + 1} of ${tabs.length}` : label}
              pressableRef={experimental && active ? activeButtonRef : undefined}
              onFocus={experimental ? () => { focused.current = t.id; } : undefined}
              onBlur={experimental ? () => { if (focused.current === t.id) focused.current = null; } : undefined}
              focusRingOffset={experimental ? -2 : undefined}
              accessibilityState={{ selected: active }}
              style={experimental ? s.iconTarget : s.chipTarget}
            >
              {experimental ? (
                <TabIcon tab={t} icons={icons} />
              ) : (
                <View style={[s.chip, active && s.chipActive]}>
                  <Text style={[s.chipText, active && { color: colors.text }]} numberOfLines={1}>
                    {chipText(t)}
                  </Text>
                </View>
              )}
            </PressableScale>
          );
          if (!experimental) return button;
          return (
            <View key={t.id} style={s.pair} onLayout={active ? measurePair : undefined}>
              {active ? <View pointerEvents="none" style={s.outline} /> : null}
              {button}
              {active && onClose ? (
                <IconButton icon="close" accessibilityLabel={browserTabs.switcher.closeTabLabel(title)} onPress={() => onClose(t.id)} />
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      <IconButton icon="plus" accessibilityLabel={G.newTabInLabel(group.name)} onPress={onNewTab} />
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 48,
      backgroundColor: c.surface,
      borderTopWidth: 1,
      borderTopColor: c.border,
      paddingLeft: spacing.xs,
    },
    iconBar: { height: ICON_TARGET + spacing.sm, paddingLeft: 0, paddingEnd: spacing.xs },
    overview: { width: ICON_TARGET, height: ICON_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
    up: { transform: [{ rotate: '180deg' }] },
    icons: { alignItems: 'center' },
    pair: { flexDirection: 'row', alignItems: 'center' },
    outline: { position: 'absolute', top: spacing.xs, bottom: spacing.xs, left: spacing.xs, right: spacing.xs, borderWidth: 1, borderRadius: radius.lg, borderColor: c.accent, backgroundColor: c.bg },
    iconTarget: { width: ICON_TARGET, height: ICON_TARGET, alignItems: 'center', justifyContent: 'center' },
    groupButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min, maxWidth: 120, paddingHorizontal: spacing.sm },
    groupName: { ...type.bodyStrong, fontSize: type.size.sm, color: c.text, flexShrink: 1 },
    scroll: { flex: 1 },
    chips: { alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs },
    chipTarget: { minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
    chip: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, borderWidth: 1, borderColor: c.border },
    chipActive: { borderColor: c.accent },
    chipText: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
  });
