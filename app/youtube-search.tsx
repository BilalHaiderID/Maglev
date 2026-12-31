import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../context/ThemeContext';
import { useEngineActions } from '../context/EngineContext';
import { ThemeColors, radius, spacing, touch, type } from '../constants/theme';
import { youtubeSearchCopy as copy } from '../constants/copy';
import { openBrowser } from '../utils/browser/openBrowser';
import { searchYoutube, youtubeSearchPageUrl, type YoutubeVideoResult } from '../utils/youtube/search';
import { addYoutubeRecent, clearYoutubeRecents, loadYoutubeRecents, removeYoutubeRecent } from '../utils/prefs/youtubeSearch';
import { YoutubeResultCard } from '../components/youtube/YoutubeResultCard';
import { PixelIcon } from '../components/PixelIcon';
import { Button, EmptyBlock, IconButton, ListRow, LoadingDots, PressableScale, Screen, Sheet, TextField } from '../components/ui';

const MIN_QUERY = 2;
const Separator = () => <View style={{ height: spacing.sm }} />;
const keyOfVideo = (item: YoutubeVideoResult) => item.id;

export default function YoutubeSearchScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { showNotice } = useEngineActions();
  const { q: qParam } = useLocalSearchParams<{ q?: string }>();

  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [recents, setRecents] = useState<string[]>(() => loadYoutubeRecents());
  const [videos, setVideos] = useState<YoutubeVideoResult[]>([]);
  const [continuation, setContinuation] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuVideo, setMenuVideo] = useState<YoutubeVideoResult | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const appliedParamRef = useRef(false);

  const runSearch = useCallback(async (rawQuery: string) => {
    const clean = rawQuery.trim();
    if (clean.length < MIN_QUERY) return;
    reqIdRef.current += 1;
    const mine = reqIdRef.current;
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;

    setSubmittedQuery(clean);
    setRecents(addYoutubeRecent(clean));
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setVideos([]);
    setContinuation(null);

    try {
      const res = await searchYoutube(clean, { signal: ctl.signal });
      if (reqIdRef.current !== mine || ctl.signal.aborted) return;
      setVideos(res.videos);
      setContinuation(res.continuation);
    } catch (err) {
      if (reqIdRef.current !== mine || ctl.signal.aborted) return;
      setError(err instanceof Error && err.message ? err.message : copy.errorBody);
    } finally {
      if (reqIdRef.current === mine) setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!continuation || loading || loadingMore) return;
    const mine = reqIdRef.current;
    const ctl = new AbortController();
    abortRef.current = ctl;
    setLoadingMore(true);
    try {
      const res = await searchYoutube(submittedQuery, { signal: ctl.signal, continuation });
      if (reqIdRef.current !== mine || ctl.signal.aborted) return;
      setVideos((prev) => {
        const seen = new Set(prev.map((v) => v.id));
        const extra = res.videos.filter((v) => !seen.has(v.id));
        return extra.length ? [...prev, ...extra] : prev;
      });
      setContinuation(res.continuation);
    } catch {
      if (reqIdRef.current !== mine || ctl.signal.aborted) return;
      showNotice({ message: copy.errorTitle, error: true });
    } finally {
      if (reqIdRef.current === mine) setLoadingMore(false);
    }
  }, [continuation, loading, loadingMore, submittedQuery, showNotice]);

  useEffect(() => {
    if (appliedParamRef.current) return;
    if (typeof qParam === 'string' && qParam.trim().length >= MIN_QUERY) {
      appliedParamRef.current = true;
      setQuery(qParam.trim());
      void runSearch(qParam.trim());
    }
  }, [qParam, runSearch]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const openDownload = useCallback(
    (video: YoutubeVideoResult) => {
      router.push({ pathname: '/download-options', params: { url: video.url, from: 'add-link' } });
    },
    [router],
  );

  const openSearchOnWeb = useCallback(() => {
    const q = (query.trim() || submittedQuery).trim();
    const url = q ? youtubeSearchPageUrl(q) : 'https://www.youtube.com';
    openBrowser(router, { url });
  }, [query, submittedQuery, router]);

  const copyVideoLink = useCallback(
    async (video: YoutubeVideoResult) => {
      await Clipboard.setStringAsync(video.url).catch(() => {});
      showNotice({ message: copy.copiedLink });
    },
    [showNotice],
  );

  const renderItem = useCallback(
    ({ item }: { item: YoutubeVideoResult }) => (
      <YoutubeResultCard video={item} onDownload={openDownload} onMore={setMenuVideo} />
    ),
    [openDownload],
  );

  const hasSearched = submittedQuery.length >= MIN_QUERY;

  return (
    <Screen
      title={copy.title}
      actions={
        <IconButton
          icon="network"
          accessibilityLabel={copy.openOnYoutube}
          onPress={openSearchOnWeb}
        />
      }
    >
      <View style={styles.searchRow}>
        <View style={styles.fieldWrap}>
          <TextField
            leadingIcon="search"
            clearable
            clearLabel={copy.clearLabel}
            size="lg"
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void runSearch(query)}
            placeholder={copy.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={copy.inputLabel}
          />
        </View>
        <Button
          label={copy.searchBtn}
          variant="primary"
          disabled={query.trim().length < MIN_QUERY || loading}
          onPress={() => void runSearch(query)}
          accessibilityLabel={copy.inputLabel}
        />
      </View>

      {!hasSearched ? (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.idle}>
          {recents.length > 0 ? (
            <View style={styles.recentsCard}>
              <View style={styles.recentsHead}>
                <Text style={styles.sectionLabel} accessibilityRole="header">
                  {copy.recent}
                </Text>
                <Button
                  label={copy.clearRecent}
                  variant="ghost"
                  onPress={() => setRecents(clearYoutubeRecents())}
                  accessibilityLabel={copy.clearRecentLabel}
                />
              </View>
              {recents.map((item) => (
                <View key={item} style={styles.recentRow}>
                  <PressableScale
                    containerStyle={styles.recentMain}
                    style={styles.recentMainInner}
                    onPress={() => {
                      setQuery(item);
                      void runSearch(item);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Search ${item}`}
                  >
                    <PixelIcon name="clock" size={16} color={colors.textMuted} />
                    <Text style={styles.recentText} numberOfLines={1}>
                      {item}
                    </Text>
                  </PressableScale>
                  <IconButton
                    icon="close"
                    size={16}
                    onPress={() => setRecents(removeYoutubeRecent(item))}
                    accessibilityLabel={`Remove ${item}`}
                  />
                </View>
              ))}
            </View>
          ) : null}
          <EmptyBlock
            icon="play"
            title={copy.idleTitle}
            body={copy.idleBody}
          />
        </ScrollView>
      ) : loading ? (
        <View style={styles.center}>
          <LoadingDots color={colors.accentText} />
          <Text style={styles.statusText}>{copy.searching}</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <EmptyBlock
            icon="warning"
            error
            title={copy.errorTitle}
            body={copy.errorBody}
            primary={{ label: copy.retry, icon: 'retry', onPress: () => void runSearch(submittedQuery) }}
            secondary={{ label: copy.openOnYoutube, icon: 'network', onPress: openSearchOnWeb }}
          />
        </View>
      ) : videos.length === 0 ? (
        <View style={styles.center}>
          <EmptyBlock
            icon="search"
            title={copy.noResultsTitle(submittedQuery)}
            body={copy.noResultsBody}
            primary={{ label: copy.openOnYoutube, icon: 'network', onPress: openSearchOnWeb }}
          />
        </View>
      ) : (
        <View style={styles.listWrap}>
          <View style={styles.summaryRow}>
            <Text style={styles.countText}>{copy.resultCount(videos.length)}</Text>
            <Button
              label={copy.openOnYoutube}
              icon="network"
              variant="ghost"
              onPress={openSearchOnWeb}
              accessibilityLabel={copy.openOnYoutube}
            />
          </View>
          <FlashList
            data={videos}
            keyExtractor={keyOfVideo}
            renderItem={renderItem}
            ItemSeparatorComponent={Separator}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={
              continuation ? (
                <View style={styles.footer}>
                  <Button
                    label={loadingMore ? copy.loadingMore : copy.loadMore}
                    variant="secondary"
                    loading={loadingMore}
                    disabled={loadingMore}
                    fullWidth
                    onPress={() => void loadMore()}
                  />
                </View>
              ) : null
            }
          />
        </View>
      )}

      <Sheet
        visible={!!menuVideo}
        onClose={() => setMenuVideo(null)}
        title={menuVideo?.title ?? ''}
        subtitle={menuVideo?.channel || undefined}
      >
        {menuVideo ? (
          <>
            <ListRow
              icon="download"
              title={copy.download}
              onPress={() => {
                const target = menuVideo;
                setMenuVideo(null);
                openDownload(target);
              }}
            />
            <ListRow
              icon="network"
              title={copy.openInBrowser}
              onPress={() => {
                const target = menuVideo;
                setMenuVideo(null);
                openBrowser(router, { url: target.url });
              }}
            />
            <ListRow
              icon="copy"
              title={copy.copyLink}
              onPress={() => {
                const target = menuVideo;
                setMenuVideo(null);
                void copyVideoLink(target);
              }}
            />
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    fieldWrap: {
      flex: 1,
      minWidth: 0,
    },
    idle: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xxxl,
      gap: spacing.xl,
    },
    recentsCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      paddingBottom: spacing.xs,
    },
    recentsHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingLeft: spacing.lg,
      paddingRight: spacing.xs,
    },
    sectionLabel: {
      ...type.bodyStrong,
      fontSize: type.size.sm,
      color: c.textMuted,
    },
    recentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: spacing.lg,
      paddingRight: spacing.xs,
    },
    recentMain: {
      flex: 1,
      minHeight: touch.min,
    },
    recentMainInner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: touch.min,
    },
    recentText: {
      ...type.body,
      flex: 1,
      fontSize: type.size.base,
      color: c.text,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    statusText: {
      ...type.body,
      fontSize: type.size.md,
      color: c.textMuted,
    },
    listWrap: {
      flex: 1,
    },
    summaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xs,
    },
    countText: {
      ...type.mono,
      fontSize: type.size.sm,
      color: c.textMuted,
    },
    list: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xs,
      paddingBottom: spacing.xxxl,
    },
    footer: {
      paddingTop: spacing.md,
    },
  });

export { ErrorBoundary } from '../components/ErrorScreen';
