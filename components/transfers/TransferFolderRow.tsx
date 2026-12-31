import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { formatBytes, formatSpeed } from '../../constants/format';
import { transfersFoldersCopy as copy } from '../../constants/copy';
import { PixelIcon } from '../PixelIcon';
import { PressableScale } from '../ui/PressableScale';
import type { TransferFolderHeader } from './folders';

export interface TransferFolderRowProps {
  folder: TransferFolderHeader;
  onToggle: (folderKey: string) => void;
}

/**
 * Collapsible folder section header in the Transfers list.
 * Tapping expands or folds the items inside this folder.
 */
export const TransferFolderRow = memo(function TransferFolderRow({ folder, onToggle }: TransferFolderRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const metaParts = [copy.itemCount(folder.count)];
  if (folder.totalBytes > 0) metaParts.push(formatBytes(folder.totalBytes));
  if (folder.activeCount > 0) metaParts.push(copy.activeCount(folder.activeCount));
  const meta = metaParts.join(' · ');
  const speed = folder.downSpeedBytes > 0 ? formatSpeed(folder.downSpeedBytes) : null;
  const label = [
    folder.name,
    copy.folderWord,
    meta,
    speed ? speed : null,
    folder.collapsed ? copy.collapsedHint : copy.expandedHint,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={styles.wrap}>
      <PressableScale
        style={styles.row}
        scaleTo={0.99}
        haptic="select"
        onPress={() => onToggle(folder.folderKey)}
        accessibilityRole="button"
        accessibilityState={{ expanded: !folder.collapsed }}
        accessibilityLabel={label}
      >
        <PixelIcon
          name="folder"
          size={20}
          color={folder.activeCount > 0 ? colors.download : colors.accentText}
        />
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={1}>
            {folder.name}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {meta}
            {speed ? <Text style={styles.speed}>{` · ${speed}`}</Text> : null}
          </Text>
        </View>
        <PixelIcon
          name={folder.collapsed ? 'chevron-right' : 'chevron-down'}
          size={20}
          color={colors.textMuted}
        />
      </PressableScale>
    </View>
  );
});

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xs,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: touch.min,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    body: {
      flex: 1,
      minWidth: 0,
    },
    name: {
      ...type.monoBold,
      fontSize: type.size.md,
      color: c.text,
    },
    meta: {
      ...type.mono,
      fontSize: type.size.xs,
      color: c.textMuted,
      marginTop: 2,
    },
    speed: {
      color: c.download,
    },
  }),
);
