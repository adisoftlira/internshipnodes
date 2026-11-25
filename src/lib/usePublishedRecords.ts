import { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, firebaseConfigured, functions } from './firebase';

export type PublishedState<T> = {
  records: T[];
  loading: boolean;
  error: string;
  isPrototype: boolean;
};

export function usePublishedRecords<T>(collectionName: string, prototypeRecords: T[]): PublishedState<T> {
  const [state, setState] = useState<PublishedState<T>>({
    records: firebaseConfigured ? [] : prototypeRecords,
    loading: firebaseConfigured,
    error: '',
    isPrototype: !firebaseConfigured,
  });

  useEffect(() => {
    if (!firebaseConfigured || !db) {
      setState({ records: prototypeRecords, loading: false, error: '', isPrototype: true });
      return;
    }
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    const recordsPromise = collectionName === 'internships'
      ? functions
        ? httpsCallable<undefined, { records: T[] }>(functions, 'getPublicInternshipListings')(undefined).then((result) => result.data.records)
        : Promise.reject(new Error('Firebase Functions are not configured.'))
      : getDocs(query(collection(db, collectionName), where('status', '==', 'published'))).then((snapshot) =>
        snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as T));
    recordsPromise
      .then((records) => {
        if (!active) return;
        setState({
          records,
          loading: false,
          error: '',
          isPrototype: false,
        });
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setState({ records: [], loading: false, error: cause instanceof Error ? cause.message : 'Content could not be loaded.', isPrototype: false });
      });
    return () => { active = false; };
  }, [collectionName, prototypeRecords]);

  return state;
}
