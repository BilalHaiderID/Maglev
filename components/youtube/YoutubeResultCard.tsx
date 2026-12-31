import React, { memo, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { youtubeSearchCopy as copy } from '../../constants/copy';
import type { YoutubeVideoResult } from '../../utils/youtube/search';
import { PixelIcon } from '../PixelIcon';
import { Button, IconButton, PressableScale } from '../ui';

export interface YoutubeResultCardProps {
  video: YoutubeVideoResult;
  onDownload: (video: YoutubeVideoResult) => void;
  onMore: (video: YoutubeVideoResult) => void;
}

export const YoutubeResultCard = memo(function YoutubeResultCard({ video, onDownload, onMore }: YoutubeResultCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [thumbFailed, setThumbFailed] = useState(false);

  const metaParts = [video.channel, video.viewsText, video.publishedText].filter((s): s is string => !!s && s.trim().length > 0);
  const metaLine = metaParts.join(' · ');
  const badge = video.isLive ? copy.live : video.durationText;

  return (
    <View style={styles.card}>
      <PressableScale
        style={styles.topRow}
        scaleTo={0.99}
        haptic="tap"
        onPress={() => onDownload(video)}
        accessibilityRole="button"
        accessibilityLabel={copy.downloadA11y(video.title)}
      >
        <View style={styles.thumbWrap}>
          {video.thumbnail && !thumbFailed ? (
            <Image
              source={{ uri: video.thumbnail }}
              style={styles.thumb}
              resizeMode="cover"
              onError={() => setThumbFailed(true)}
            />
          ) : (
            <View style={styles.thumbFallback}>
              <PixelIcon name="file-video" size={24} color={colors.textMuted} />
            </View>
          )}
          {badge ? (
            <View style={[styles.badge, video.isLive && styles.badgeLive]}>
              <Text style={[styles.badgeText, video.isLive && styles.badgeLiveText]} numberOfLines={1}>
                {badge}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.info}>
          <Text style={styles.title} numberOfLines={2}>
            {video.title}
          </Text>
          {metaLine ? (
            <Text style={styles.meta} numberOfLines={2}>
              {metaLine}
            </Text>
          ) : null}
        </View>
      </PressableScale>

      <View style={styles.actions}>
        <Button
          label={copy.download}
          icon="download"
          variant="secondary"
          onPress={() => onDownload(video)}
          accessibilityLabel={copy.downloadA11y(video.title)}
        />
        <IconButton
          icon="more"
          size={20}
          onPress={() => onMore(video)}
          accessibilityLabel={`More actions for ${video.title}`}
        />
      </View>
    </View>
  );
});

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    card: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      padding: spacing.md,
      gap: spacing.sm,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    thumbWrap: {
      width: 112,
      height: 63,
      borderRadius: radius.sm,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: c.outline,
      backgroundColor: c.surfaceRaised,
    },
    thumb: {
      width: '100%',
      height: '100%',
    },
    thumbFallback: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badge: {
      position: 'absolute',
      right: spacing.xs,
      bottom: spacing.xs,
      paddingHorizontal: spacing.xs,
      paddingVertical: 1,
      borderRadius: radius.sm,
      backgroundColor: c.overlay,
    },
    badgeLive: {
      backgroundColor: c.danger,
    },
    badgeText: {
      ...type.monoBold,
      fontSize: type.size.xs,
      color: c.text,
    },
    badgeLiveText: {
      color: c.onDanger,
    },
    info: {
      flex: 1,
      minWidth: 0,
      gap: spacing.xs,
    },
    title: {
      ...type.bodyStrong,
      fontSize: type.size.md,
      lineHeight: 18,
      color: c.text,
    },
    meta: {
      ...type.mono,
      fontSize: type.size.xs,
      lineHeight: 16,
      color: c.textMuted,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: touch.min,
      gap: spacing.sm,
    },
  }),
);
