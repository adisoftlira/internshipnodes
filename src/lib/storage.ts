import { useEffect, useState } from 'react';

type InitialValue<T> = T | (() => T);

function resolveInitial<T>(value: InitialValue<T>): T {
  return typeof value === 'function' ? (value as () => T)() : value;
}

export function readStored<T>(key: string, fallback: InitialValue<T>): T {
  const initial = resolveInitial(fallback);
  if (typeof window === 'undefined') return initial;

  try {
    const raw = window.localStorage.getItem(`internshipnodes:${key}`);
    return raw === null ? initial : (JSON.parse(raw) as T);
  } catch {
    return initial;
  }
}

export function writeStored<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`internshipnodes:${key}`, JSON.stringify(value));
  } catch {
    // The interface remains usable when browser storage is unavailable.
  }
}

export function useLocalStorage<T>(key: string, initialValue: InitialValue<T>) {
  const [value, setValue] = useState<T>(() => readStored(key, initialValue));

  useEffect(() => {
    writeStored(key, value);
  }, [key, value]);

  return [value, setValue] as const;
}
