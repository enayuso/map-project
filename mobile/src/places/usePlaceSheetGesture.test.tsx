import React, { useState } from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Animated, PanResponder, Text, type GestureResponderEvent } from 'react-native';
import { isPlaceSheetDrag, shouldSnapPlaceSheet, usePlaceSheetGesture } from './usePlaceSheetGesture';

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
    const event = {} as GestureResponderEvent;
    const motion = (dy: number) => ({ stateID: 1, x0: 0, y0: 0, moveX: 0, moveY: dy, dx: 0, dy, vx: 0, vy: dy / 180, numberActiveTouches: 1, _accountsForMovesUpTo: 0 });
    const grip = createResponder.mock.calls[2][0];
    expect(callbacks.onStartShouldSetPanResponder?.(event, motion(0))).toBe(false);
    expect(grip.onStartShouldSetPanResponder?.(event, motion(0))).toBe(true);
    expect(grip.onPanResponderTerminationRequest?.(event, motion(-10))).toBe(false);
    expect(callbacks.onMoveShouldSetPanResponderCapture?.(event, motion(-85))).toBe(true);
    await ReactTestRenderer.act(() => {
      callbacks.onPanResponderRelease?.(event, { ...motion(-85), dx: 100 });
    });
    expect(renderer.root.findByType(Text).props.children).toBe('compact');
    await ReactTestRenderer.act(() => { callbacks.onPanResponderRelease?.(event, motion(-85)); });
    expect(renderer.root.findByType(Text).props.children).toBe('full');
    setScrollOffset(100);
    expect(callbacks.onMoveShouldSetPanResponderCapture?.(event, motion(85))).toBe(false);
    const header = createResponder.mock.calls[1][0];
    expect(header.onMoveShouldSetPanResponderCapture?.(event, motion(85))).toBe(true);
    await ReactTestRenderer.act(() => { header.onPanResponderRelease?.(event, motion(85)); });
    expect(renderer.root.findByType(Text).props.children).toBe('compact');
  } finally {
    await ReactTestRenderer.act(() => renderer.unmount());
    createResponder.mockRestore();
  }
});

it('settles the full page at the measured compact card without overshooting', async () => {
  const createResponder = jest.spyOn(PanResponder, 'create');
  const timing = jest.spyOn(Animated, 'timing');
  const onCollapse = jest.fn();
  let sheet!: ReturnType<typeof usePlaceSheetGesture>;
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;

  function TestSheet() {
    sheet = usePlaceSheetGesture(true, true, false, 844, 240, () => {}, onCollapse);
    return null;
  }

  try {
    await ReactTestRenderer.act(() => { renderer = ReactTestRenderer.create(<TestSheet />); });
    const setValue = jest.spyOn(sheet.translateY, 'setValue');
    const header = createResponder.mock.calls[1][0];
    const event = {} as GestureResponderEvent;
    const gesture = {
      stateID: 1, x0: 0, y0: 0, moveX: 0, moveY: 760, dx: 0, dy: 760, vx: 0, vy: 1,
      numberActiveTouches: 1, _accountsForMovesUpTo: 0,
    };
    header.onPanResponderMove?.(event, gesture);
    expect(setValue).toHaveBeenLastCalledWith(604);
    header.onPanResponderRelease?.(event, gesture);
    expect(timing).toHaveBeenLastCalledWith(sheet.translateY, expect.objectContaining({ toValue: 604 }));
  } finally {
    await ReactTestRenderer.act(() => renderer?.unmount());
    timing.mockRestore();
    createResponder.mockRestore();
  }
});
