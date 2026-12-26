import React, { useLayoutEffect, useRef } from 'react';
import { useWindowDimensions, type TextProps, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { motion } from '../../constants/theme';
import { swipeDismisses } from '../../utils/viewNotice';
import { useMotion } from './useMotion';

const keys = new WeakMap<object, number>();
let sequence = 0;

interface SwipeNoticeProps {
  identity: object;
  onDismiss: () => void;
  onAccept?: () => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/** A new occurrence gets its own native gesture, even if it has the same words and action. */
export function SwipeNotice({ identity, ...props }: SwipeNoticeProps) {
  let key = keys.get(identity);
  if (key === undefined) {
    key = ++sequence;
    keys.set(identity, key);
  }
  return <SwipeNoticeGesture key={key} {...props} />;
}

type NoticeTitleAccessibility = Pick<TextProps, 'accessible' | 'accessibilityActions' | 'onAccessibilityAction'>;

/** Put the dismiss action on the words so sibling buttons retain their own TalkBack focus. */
export function noticeDismissAccessibility(onDismiss?: () => void): NoticeTitleAccessibility {
  if (!onDismiss) return {};
  return {
    accessible: true,
    accessibilityActions: [{ name: 'dismiss', label: 'Dismiss' }],
    onAccessibilityAction: (e) => { if (e.nativeEvent.actionName === 'dismiss') onDismiss(); },
  };
}

function SwipeNoticeGesture({ onDismiss, onAccept, style, children }: Omit<SwipeNoticeProps, 'identity'>) {
  const { width } = useWindowDimensions();
  const { disabled, base, easing } = useMotion();
  const x = useSharedValue(0);
  const leaving = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      if (mounted.current && !disabled && !leaving.current && Math.abs(e.translationX) > Math.abs(e.translationY)) {
        x.value = e.translationX;
      }
    },
    onDeactivate: (e) => {
      if (!mounted.current || leaving.current) return;
      if (e.canceled || !swipeDismisses(e.translationX, e.velocityX) || Math.abs(e.translationX) <= Math.abs(e.translationY)) {
        x.value = disabled ? 0 : withTiming(0, { duration: base, easing });
        return;
      }
      leaving.current = true;
      onAccept?.();
      if (disabled) {
        onDismiss();
        return;
      }
      x.value = withTiming(Math.sign(e.translationX) * width, { duration: motion.duration.exit, easing });
      // A completed swipe still dismisses its own notice if its host closes during the exit.
      setTimeout(onDismiss, motion.duration.exit);
    },
  });
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
    </GestureDetector>
  );
}
