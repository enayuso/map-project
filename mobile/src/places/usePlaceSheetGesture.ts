import { useLayoutEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder } from 'react-native';

export function isPlaceSheetDrag(dx: number, dy: number, expanded: boolean, scrollOffset: number) {
  return Math.abs(dy) > Math.abs(dx) * 1.4 &&
    (expanded ? dy > 8 && scrollOffset <= 1 : dy < -8);
}

export function shouldSnapPlaceSheet(dy: number, vy: number, expanded: boolean) {
  const direction = expanded ? 1 : -1;
  return direction * dy >= 53 || (direction * dy >= 20 && direction * vy >= 0.55);
}

export function usePlaceSheetGesture(
  expanded: boolean,
  visible: boolean,
  reducedMotion: boolean,
  height: number,
  peekHeight: number,
  onExpand: () => void,
  onCollapse: () => void,
) {
  const translateY = useRef(new Animated.Value(0)).current;
  const scrollOffset = useRef(0);
  const transitioning = useRef(false);
  const collapseOffset = Math.max(0, height - peekHeight);
  const latest = useRef({ expanded, visible, reducedMotion, collapseOffset, onExpand, onCollapse });
  latest.current = { expanded, visible, reducedMotion, collapseOffset, onExpand, onCollapse };

  useLayoutEffect(() => {
    scrollOffset.current = 0;
    transitioning.current = false;
    if (!visible || !expanded || reducedMotion) {
      translateY.setValue(0);
      return;
    }
    translateY.setValue(Math.min(100, height * 0.2));
    const entry = Animated.timing(translateY, {
      toValue: 0, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    entry.start();
    return () => entry.stop();
  }, [expanded, height, reducedMotion, translateY, visible]);

  return useMemo(() => {
    const reset = () => {
      Animated.timing(translateY, {
        toValue: 0, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }).start();
    };
    const collapse = () => {
      if (transitioning.current) return;
      if (latest.current.reducedMotion) {
        latest.current.onCollapse();
        return;
      }
      transitioning.current = true;
      Animated.timing(translateY, {
        toValue: latest.current.collapseOffset, duration: 225, easing: Easing.in(Easing.quad), useNativeDriver: true,
      }).start(({ finished }) => {
        transitioning.current = false;
        if (finished && latest.current.visible && latest.current.expanded) latest.current.onCollapse();
      });
    };
    const responder = (header: boolean, grip = false) => PanResponder.create({
      // The visible grip owns the touch immediately. On Android this keeps
      // the map and scroll view from taking a swipe that starts on the card.
      onStartShouldSetPanResponder: () => grip && !transitioning.current,
      onPanResponderTerminationRequest: () => !grip,
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
        !transitioning.current && isPlaceSheetDrag(dx, dy, latest.current.expanded, header ? 0 : scrollOffset.current),
      onPanResponderGrant: () => { translateY.stopAnimation(); },
      onPanResponderMove: (_, { dy }) => {
        if (latest.current.expanded && !latest.current.reducedMotion) {
          translateY.setValue(Math.min(latest.current.collapseOffset, Math.max(0, dy)));
        }
      },
      onPanResponderRelease: (_, { dx, dy, vy }) => {
        const { expanded: isExpanded } = latest.current;
        if (!isPlaceSheetDrag(dx, dy, isExpanded, 0) || !shouldSnapPlaceSheet(dy, vy, isExpanded)) {
          reset();
        } else if (isExpanded) {
          collapse();
        } else {
          latest.current.onExpand();
        }
      },
      onPanResponderTerminate: reset,
    });
    return {
      panHandlers: responder(false).panHandlers,
      headerPanHandlers: responder(true).panHandlers,
      gripPanHandlers: responder(true, true).panHandlers,
      translateY,
      scrollOffset,
      collapse,
    };
  }, [translateY]);
}
