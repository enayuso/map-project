/** State for the Hurricanes & emergency panel: the static guidance needs no data; the NHC storm feed is fetched on open. */
import { useState } from 'react';
import { fetchActiveStorms, type Storm } from './storms';

export type UseEmergency = {
  visible: boolean;
  toggle: () => void;
  close: () => void;
  storms: Storm[];
  loading: boolean;
  /** True when the feed could not be reached (offline); distinct from "no storms". */
  unavailable: boolean;
};

export function useEmergency(closeUtilityPanels: () => void): UseEmergency {
  const [visible, setVisible] = useState(false);
  const [storms, setStorms] = useState<Storm[]>([]);
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const toggle = () => {
    if (visible) {
      setVisible(false);
      return;
    }
    closeUtilityPanels();
    setVisible(true);
    setLoading(true);
    setUnavailable(false);
    fetchActiveStorms()
      .then(setStorms)
      .catch(() => {
        setStorms([]);
        setUnavailable(true);
      })
      .finally(() => setLoading(false));
  };

  return { visible, toggle, close: () => setVisible(false), storms, loading, unavailable };
}
