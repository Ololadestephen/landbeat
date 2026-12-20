import { useEffect, useState } from 'react';
import { browserClock } from './clock';

export function useNow(active: boolean, intervalMs = 100): number {
  const [now, setNow] = useState(() => browserClock.now());

  useEffect(() => {
    if (!active) {
      return;
    }
    setNow(browserClock.now());
    const interval = window.setInterval(() => {
      setNow(browserClock.now());
    }, intervalMs);
    return () => window.clearInterval(interval);
  }, [active, intervalMs]);

  return now;
}
