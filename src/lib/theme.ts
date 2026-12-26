import { useCallback, useEffect, useState } from 'react';

export type ColorScheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

function getSystemScheme(): ColorScheme {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredScheme(): ColorScheme | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function syncMeta(stored: ColorScheme | null): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = stored ?? 'light dark';
  }
}

function getInitialScheme(): ColorScheme | null {
  try {
    const param = new URLSearchParams(window.location.search).get('theme');
    if (param === 'light' || param === 'dark') return param;
  } catch {
    // Ignore URL errors
  }
  return getStoredScheme();
}

export function useColorScheme() {
  const [stored, setStored] = useState<ColorScheme | null>(() => getInitialScheme());
  const [system, setSystem] = useState<ColorScheme>(() => getSystemScheme());

  const resolved: ColorScheme = stored ?? system;

  useEffect(() => {
    syncMeta(stored);
  }, [stored]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setSystem(e.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const next = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null;
        setStored(next);
        syncMeta(next);
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setScheme = useCallback((target: ColorScheme) => {
    const currentSystem = getSystemScheme();
    if (target === currentSystem) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      setStored(null);
      syncMeta(null);
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, target);
      } catch {
        // Ignore storage errors
      }
      setStored(target);
      syncMeta(target);
    }
  }, []);

  const toggle = useCallback(() => {
    const currentResolved = stored ?? getSystemScheme();
    setScheme(currentResolved === 'dark' ? 'light' : 'dark');
  }, [stored, setScheme]);

  return {
    resolved,
    stored,
    toggle,
    setScheme,
  };
}
