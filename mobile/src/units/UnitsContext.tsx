import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setActiveUnits, type Units } from './units';

const KEY = 'belizemap:units';

type Value = { units: Units; toggleUnits: () => void };
const UnitsContext = createContext<Value>({ units: 'km', toggleUnits: () => {} });

export function UnitsProvider({ children }: { children: React.ReactNode }) {
  const [units, setUnits] = useState<Units>('km');

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then(v => {
        if (v === 'km' || v === 'mi') setUnits(v);
      })
      .catch(() => {});
  }, []);

  // Synchronously during render, so formatting helpers called by children in this pass see it.
  setActiveUnits(units);

  const toggleUnits = useCallback(() => {
    setUnits(prev => {
      const next: Units = prev === 'km' ? 'mi' : 'km';
      AsyncStorage.setItem(KEY, next).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo(() => ({ units, toggleUnits }), [units, toggleUnits]);
  return <UnitsContext.Provider value={value}>{children}</UnitsContext.Provider>;
}

export function useUnits(): Value {
  return useContext(UnitsContext);
}
