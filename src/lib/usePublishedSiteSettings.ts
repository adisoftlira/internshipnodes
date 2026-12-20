import { useEffect, useState } from 'react';
import { callApi } from './api';
import { supabaseConfigured } from './supabase';
import { defaultSiteSettings, mergeSiteSettings, type SiteSettings } from './siteSettings';

type PublishedSiteState = { settings: SiteSettings; loading: boolean; error: string; isPrototype: boolean };
export type PublicInstitution = { id: string; name: string; verified?: boolean; town: string; region: string; website?: string };
type InstitutionsState = { records: PublicInstitution[]; loading: boolean; error: string; isPrototype: boolean };

export function usePublishedSiteSettings(): PublishedSiteState {
  const [state, setState] = useState<PublishedSiteState>({ settings: defaultSiteSettings, loading: supabaseConfigured, error: '', isPrototype: !supabaseConfigured });
  useEffect(() => {
    if (!supabaseConfigured) {
      setState({ settings: defaultSiteSettings, loading: false, error: '', isPrototype: true });
      return;
    }
    let active = true;
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    callApi<{ settings: unknown | null }>('getPublicSiteSettings', {}, undefined, { signal: controller.signal })
      .then((result) => { if (active) setState({ settings: mergeSiteSettings(result.settings), loading: false, error: '', isPrototype: false }); })
      .catch((cause: unknown) => { if (active) setState({ settings: defaultSiteSettings, loading: false, error: cause instanceof Error ? cause.message : 'Site settings could not be loaded.', isPrototype: false }); });
    return () => { active = false; controller.abort(); };
  }, []);
  return state;
}

export function usePublishedInstitutions(): InstitutionsState {
  const [state, setState] = useState<InstitutionsState>({ records: [], loading: supabaseConfigured, error: '', isPrototype: !supabaseConfigured });
  useEffect(() => {
    if (!supabaseConfigured) {
      setState({ records: [], loading: false, error: '', isPrototype: true });
      return;
    }
    let active = true;
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    callApi<{ records: PublicInstitution[] }>('getPublicInstitutions', {}, undefined, { signal: controller.signal })
      .then((result) => { if (active) setState({ records: result.records, loading: false, error: '', isPrototype: false }); })
      .catch((cause: unknown) => { if (active) setState({ records: [], loading: false, error: cause instanceof Error ? cause.message : 'Verified institutions could not be loaded.', isPrototype: false }); });
    return () => { active = false; controller.abort(); };
  }, []);
  return state;
}
