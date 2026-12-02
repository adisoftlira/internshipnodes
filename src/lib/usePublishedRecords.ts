import { useEffect, useState } from 'react';
import { callApi } from './api';
import { supabaseConfigured } from './supabase';

export type PublishedState<T> = {
  records: T[];
  loading: boolean;
  error: string;
  isPrototype: boolean;
  reload: () => void;
};

export function usePublishedRecords<T>(collectionName: string, prototypeRecords: T[]): PublishedState<T> {
  const [reloadToken, setReloadToken] = useState(0);
  const reload = () => setReloadToken((value) => value + 1);
  const [state, setState] = useState<PublishedState<T>>({
    records: supabaseConfigured ? [] : prototypeRecords,
    loading: supabaseConfigured,
    error: '',
    isPrototype: !supabaseConfigured,
    reload,
  });

  useEffect(() => {
    if (!supabaseConfigured) {
      setState({ records: prototypeRecords, loading: false, error: '', isPrototype: true, reload });
      return;
    }
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    const action = collectionName === 'internships' ? 'getPublicInternshipListings' : 'getPublicContent';
    callApi<{ records: T[] }>(action, collectionName === 'internships' ? {} : { collection: collectionName })
      .then(({ records }) => {
        if (active) setState({ records, loading: false, error: '', isPrototype: false, reload });
      })
      .catch((cause: unknown) => {
        if (active) setState({ records: [], loading: false, error: cause instanceof Error ? cause.message : 'Content could not be loaded.', isPrototype: false, reload });
      });
    return () => { active = false; };
  }, [collectionName, prototypeRecords, reloadToken]);

  return state;
}
