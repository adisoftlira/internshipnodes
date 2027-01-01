import { useEffect, useState } from 'react';
import { callCmsApi } from './cmsApi';
import { supabaseConfigured } from './supabase';

export type PublishedSection = {
  id: string;
  pageKey: string;
  sectionKey: string;
  label: string;
  heading: string | null;
  body: string | null;
  imageSlot: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  sortOrder: number;
};

export type PublishedFeature = {
  id: string;
  name: string;
  category: string;
  description: string;
  icon: string | null;
  imageSlot: string | null;
  linkLabel: string | null;
  linkHref: string | null;
  sortOrder: number;
};

export type PublishedAnnouncement = {
  id: string;
  title: string;
  body: string;
  tone: 'info' | 'success' | 'warning';
  linkLabel: string | null;
  linkHref: string | null;
};

/** Published CMS sections for one page. Returns an empty list when nothing is published. */
export function usePublishedSections(pageKey: string) {
  const [sections, setSections] = useState<PublishedSection[]>([]);
  const [loading, setLoading] = useState(supabaseConfigured);
  useEffect(() => {
    if (!supabaseConfigured) { setLoading(false); return; }
    let active = true;
    callCmsApi<{ sections: PublishedSection[] }>('getPublicSiteSections', { pageKey })
      .then((result) => { if (active) setSections(result.sections ?? []); })
      .catch(() => { if (active) setSections([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [pageKey]);
  return { sections, loading };
}

export function usePublishedFeatures() {
  const [features, setFeatures] = useState<PublishedFeature[]>([]);
  const [loading, setLoading] = useState(supabaseConfigured);
  useEffect(() => {
    if (!supabaseConfigured) { setLoading(false); return; }
    let active = true;
    callCmsApi<{ features: PublishedFeature[] }>('getPublicSiteFeatures')
      .then((result) => { if (active) setFeatures(result.features ?? []); })
      .catch(() => { if (active) setFeatures([]); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  return { features, loading };
}

export function usePublishedAnnouncements() {
  const [announcements, setAnnouncements] = useState<PublishedAnnouncement[]>([]);
  useEffect(() => {
    if (!supabaseConfigured) return;
    let active = true;
    callCmsApi<{ announcements: PublishedAnnouncement[] }>('getPublicSiteAnnouncements')
      .then((result) => { if (active) setAnnouncements(result.announcements ?? []); })
      .catch(() => { if (active) setAnnouncements([]); });
    return () => { active = false; };
  }, []);
  return announcements;
}
