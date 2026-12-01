import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

export function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let needsInitialValue = true;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      needsInitialValue = false;
      setReduced(value);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (needsInitialValue) setReduced(value);
    }).catch(() => {});
    return () => {
      needsInitialValue = false;
      listener.remove();
    };
  }, []);
  return reduced;
}
