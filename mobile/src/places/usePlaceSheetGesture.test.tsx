import React, { useState } from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Animated, PanResponder, Text, type GestureResponderEvent } from 'react-native';
import { isPlaceSheetDrag, shouldSnapPlaceSheet, usePlaceSheetGesture } from './usePlaceSheetGesture';

const event = {} as GestureResponderEvent;
const motion = (dy: number) => ({
  stateID: 1, x0: 0, y0: 0, moveX: 0, moveY: dy, dx: 0, dy, vx: 0, vy: dy / 180,
  numberActiveTouches: 1, _accountsForMovesUpTo: 0,
});

describe('place sheet swipes', () => {
  it('recognizes an upward gesture on the compact card and a downward gesture on the full page', () => {
    expect(isPlaceSheetDrag(5, -30, false, 0)).toBe(true);
    expect(isPlaceSheetDrag(5, 30, true, 0)).toBe(true);
    expect(isPlaceSheetDrag(0, -30, true, 0)).toBe(false);
  });

  it('leaves horizontal and already-scrolled content alone', () => {
    expect(isPlaceSheetDrag(35, 18, true, 0)).toBe(false);
    expect(isPlaceSheetDrag(0, 60, true, 100)).toBe(false);
    expect(isPlaceSheetDrag(0, 5, true, 0)).toBe(false);
  });

  it('snaps on a deliberate drag or a short flick in the correct direction', () => {
    expect(shouldSnapPlaceSheet(-54, 0, false)).toBe(true);
    expect(shouldSnapPlaceSheet(23, 0.65, true)).toBe(true);
    expect(shouldSnapPlaceSheet(20, -0.65, true)).toBe(false);
  });
});

it('switches the rendered sheet in both directions through the responder callbacks', async () => {
  const createResponder = jest.spyOn(PanResponder, 'create');
  let setScrollOffset = (_offset: number) => {};
  function TestSheet() {
    const [expanded, setExpanded] = useState(false);
    const sheet = usePlaceSheetGesture(expanded, true, true, 844, 220, () => setExpanded(true), () => setExpanded(false));
    setScrollOffset = offset => { sheet.scrollOffset.current = offset; };
    return <Text>{expanded ? 'full' : 'compact'}</Text>;
  }
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => { renderer = ReactTestRenderer.create(<TestSheet />); });
  try {
    const callbacks = createResponder.mock.calls[0][0];
    const grip = createResponder.mock.calls[2][0];
    expect(callbacks.onStartShouldSetPanResponder?.(event, motion(0))).toBe(false);
    expect(grip.onStartShouldSetPanResponder?.(event, motion(0))).toBe(true);
    expect(grip.onPanResponderTerminationRequest?.(event, motion(-10))).toBe(false);
    expect(callbacks.onMoveShouldSetPanResponderCapture?.(event, motion(-15))).toBe(true);
    await ReactTestRenderer.act(() => {
      callbacks.onPanResponderRelease?.(event, { ...motion(-70), dx: 100 });
    });
    expect(renderer.root.findByType(Text).props.children).toBe('compact');
    await ReactTestRenderer.act(() => { grip.onPanResponderRelease?.(event, motion(-85)); });
    expect(renderer.root.findByType(Text).props.children).toBe('full');
    setScrollOffset(100);
    expect(callbacks.onMoveShouldSetPanResponderCapture?.(event, motion(85))).toBe(false);
    const header = createResponder.mock.calls[1][0];
    expect(header.onMoveShouldSetPanResponderCapture?.(event, motion(85))).toBe(true);
    await ReactTestRenderer.act(() => { header.onPanResponderRelease?.(event, motion(0)); });
    expect(renderer.root.findByType(Text).props.children).toBe('compact');
  } finally {
    await ReactTestRenderer.act(() => renderer.unmount());
    createResponder.mockRestore();
  }
});

it('continues from the dragged position in both directions and collapses immediately at the endpoint', async () => {
  const createResponder = jest.spyOn(PanResponder, 'create');
  const completions: Array<() => void> = [];
  const timing = jest.spyOn(Animated, 'timing').mockImplementation(() => ({
    start: callback => { completions.push(() => callback?.({ finished: true })); },
    stop: jest.fn(),
    reset: jest.fn(),
  }));
  let sheet!: ReturnType<typeof usePlaceSheetGesture>;
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  function TestSheet() {
    const [expanded, setExpanded] = useState(false);
    sheet = usePlaceSheetGesture(expanded, true, false, 844, 240, () => setExpanded(true), () => setExpanded(false));
    return <Text>{expanded ? 'full' : 'compact'}</Text>;
  }

  try {
    await ReactTestRenderer.act(() => { renderer = ReactTestRenderer.create(<TestSheet />); });
    const peekValue = sheet.translateY;
    const setPeekValue = jest.spyOn(peekValue, 'setValue');
    const grip = createResponder.mock.calls[2][0];
    grip.onPanResponderMove?.(event, motion(-185));
    expect(setPeekValue).toHaveBeenLastCalledWith(-185);
    await ReactTestRenderer.act(() => { grip.onPanResponderRelease?.(event, motion(-185)); });
    expect(sheet.translateY).not.toBe(peekValue);
    expect(setPeekValue).toHaveBeenLastCalledWith(0);
    const setPageValue = jest.spyOn(sheet.translateY, 'setValue');
    const initialPageOffset = jest.fn();
    sheet.translateY.stopAnimation(initialPageOffset);
    expect(initialPageOffset).toHaveBeenCalledWith(419);
    const expand = timing.mock.calls[0][1];
    expect(expand).toMatchObject({ toValue: 0, useNativeDriver: true });
    expect(expand.duration).toBeGreaterThan(250);
    await ReactTestRenderer.act(() => { completions[0](); });

    const header = createResponder.mock.calls[1][0];
    expect(header.onMoveShouldSetPanResponderCapture?.(event, motion(12))).toBe(true);
    header.onPanResponderGrant?.(event, motion(0));
    expect(setPageValue).toHaveBeenLastCalledWith(12);
    header.onPanResponderMove?.(event, motion(150));
    expect(setPageValue).toHaveBeenLastCalledWith(162);
    header.onPanResponderRelease?.(event, motion(150));
    const collapse = timing.mock.calls[1][1];
    expect(collapse).toMatchObject({ toValue: 604, easing: expand.easing });
    expect(collapse.easing?.(0.1)).toBeGreaterThan(0.1);
    await ReactTestRenderer.act(() => { completions[1](); });
    expect(renderer!.root.findByType(Text).props.children).toBe('compact');
    expect(sheet.translateY).toBe(peekValue);
    expect(setPeekValue).toHaveBeenLastCalledWith(0);

    await ReactTestRenderer.act(() => { grip.onPanResponderRelease?.(event, motion(-185)); });
    await ReactTestRenderer.act(() => { completions[2](); });
    grip.onPanResponderMove?.(event, motion(760));
    expect(setPageValue).toHaveBeenLastCalledWith(604);
    await ReactTestRenderer.act(() => { grip.onPanResponderRelease?.(event, motion(760)); });
    expect(timing).toHaveBeenCalledTimes(3);
    expect(renderer!.root.findByType(Text).props.children).toBe('compact');
  } finally {
    await ReactTestRenderer.act(() => renderer?.unmount());
    timing.mockRestore();
    createResponder.mockRestore();
  }
});
