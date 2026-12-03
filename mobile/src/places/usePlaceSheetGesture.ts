import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder } from 'react-native';

const settleEasing = Easing.bezier(0.3, 0.45, 0.3, 1);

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
  const peekTranslateY = useRef(new Animated.Value(0)).current;
  const pageTranslateY = useRef(new Animated.Value(0)).current;
  const translateY = expanded ? pageTranslateY : peekTranslateY;
  const scrollOffset = useRef(0);
  const dragOffset = useRef(0);
  const transitioning = useRef(false);
  const wasExpanded = useRef(false);
  const collapseOffset = Math.max(0, height - peekHeight);
  const latest = useRef({ expanded, visible, reducedMotion, collapseOffset, onExpand, onCollapse, translateY });
  latest.current = { expanded, visible, reducedMotion, collapseOffset, onExpand, onCollapse, translateY };

  const setOffset = useCallback((value: number) => {
    dragOffset.current = value;
    latest.current.translateY.setValue(value);
  }, []);

  const settleTo = useCallback((value: number, onFinish?: () => void) => {
    const distance = Math.abs(value - dragOffset.current);
    if (!distance || latest.current.reducedMotion) {
      setOffset(value);
      onFinish?.();
      return;
    }
    const fraction = Math.min(1, distance / Math.max(1, latest.current.collapseOffset));
    transitioning.current = true;
    Animated.timing(latest.current.translateY, {
      toValue: value, duration: Math.round(150 + 235 * fraction), easing: settleEasing, useNativeDriver: true,
    }).start(({ finished }) => {
      transitioning.current = false;
      if (!finished) return;
      dragOffset.current = value;
      onFinish?.();
    });
  }, [setOffset]);

  useLayoutEffect(() => {
    const entering = visible && expanded && !wasExpanded.current;
    wasExpanded.current = visible && expanded;
    scrollOffset.current = 0;
    // Switch the full page in at the top edge of the dragged compact card.
    setOffset(entering && !reducedMotion ? Math.max(0, latest.current.collapseOffset + dragOffset.current) : 0);
    if (entering) peekTranslateY.setValue(0);
    settleTo(0);
    return () => {
      translateY.stopAnimation();
      transitioning.current = false;
    };
  }, [expanded, peekTranslateY, reducedMotion, setOffset, settleTo, translateY, visible]);

  const handlers = useMemo(() => {
    const collapse = () => {
      if (transitioning.current) return;
      if (latest.current.reducedMotion) {
        latest.current.onCollapse();
        return;
      }
      settleTo(latest.current.collapseOffset, () => {
        if (latest.current.visible && latest.current.expanded) latest.current.onCollapse();
      });
    };
    const followDrag = (dy: number) => {
      const { expanded: isExpanded, reducedMotion: reduced, collapseOffset: travel } = latest.current;
      if (reduced) return;
      setOffset(isExpanded ? Math.min(travel, Math.max(0, dy)) : Math.max(-travel, Math.min(0, dy)));
    };
    const responder = (header: boolean, grip = false) => {
      let startDx = 0;
      let startDy = 0;
      return PanResponder.create({
        // The grip takes the touch immediately, independently of the scroll body.
        onStartShouldSetPanResponder: () => {
          startDx = 0;
          startDy = 0;
          return grip && !transitioning.current;
        },
        onPanResponderTerminationRequest: () => !grip,
        onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => {
          if (transitioning.current || !isPlaceSheetDrag(dx, dy, latest.current.expanded, header ? 0 : scrollOffset.current)) return false;
          // PanResponder zeroes the displacement when it grants the gesture.
          startDx = dx;
          startDy = dy;
          return true;
        },
        onPanResponderGrant: () => followDrag(startDy),
        onPanResponderMove: (_, { dy }) => followDrag(startDy + dy),
        onPanResponderRelease: (_, { dx, dy, vy }) => {
          const { expanded: isExpanded } = latest.current;
          const totalDx = startDx + dx;
          const totalDy = startDy + dy;
          startDx = 0;
          startDy = 0;
          if (!isPlaceSheetDrag(totalDx, totalDy, isExpanded, 0) || !shouldSnapPlaceSheet(totalDy, vy, isExpanded)) {
            settleTo(0);
            return;
          }
          followDrag(totalDy);
          if (isExpanded) collapse();
          else latest.current.onExpand();
        },
        onPanResponderTerminate: () => {
          startDx = 0;
          startDy = 0;
          settleTo(0);
        },
      });
    };
    return {
      panHandlers: responder(false).panHandlers,
      headerPanHandlers: responder(true).panHandlers,
      gripPanHandlers: responder(true, true).panHandlers,
      scrollOffset,
      collapse,
    };
  }, [setOffset, settleTo]);
  return { ...handlers, translateY };
}
