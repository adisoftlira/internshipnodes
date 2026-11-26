import { useEffect, useState } from 'react';
import { callApi } from './api';
import { supabaseConfigured } from './supabase';

export type PublishedState<T> = {
  records: T[];
  loading: boolean;
  error: string;
  isPrototype: boolean;
};

export function usePublishedRecords<T>(collectionName: string, prototypeRecords: T[]): PublishedState<T> {
  const [state, setState] = useState<PublishedState<T>>({
    records: supabaseConfigured ? [] : prototypeRecords,
    loading: supabaseConfigured,
    error: '',
    isPrototype: !supabaseConfigured,
  });

  useEffect(() => {
    if (!supabaseConfigured) {
      setState({ records: prototypeRecords, loading: false, error: '', isPrototype: true });
      return;
    }
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    const action = collectionName === 'internships' ? 'getPublicInternshipListings' : 'getPublicContent';
    callApi<{ records: T[] }>(action, collectionName === 'internships' ? {} : { collection: collectionName })
      .then(({ records }) => {
        if (active) setState({ records, loading: false, error: '', isPrototype: false });
      })
      .catch((cause: unknown) => {
        if (active) setState({ records: [], loading: false, error: cause instanceof Error ? cause.message : 'Content could not be loaded.', isPrototype: false });
      });
    return () => { active = false; };
  }, [collectionName, prototypeRecords]);

  return state;
}
