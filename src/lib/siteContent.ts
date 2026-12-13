import { useEffect, useState } from 'react';
import { callApi } from './api';
import { supabaseConfigured } from './supabase';
import { cvChecklist, reportChapters } from '../data/content';

export const sitePageKeys = ['home', 'about', 'contact', 'terms', 'privacy', 'cv', 'report'] as const;
export type SitePageKey = (typeof sitePageKeys)[number];
export type SitePageStatus = 'draft' | 'published' | 'archived';
export type SitePage = {
  eyebrow: string;
  title: string;
  description: string;
  body?: string;
  announcement?: string;
  checklist?: string;
  chapters?: string;
  chapterGuidance?: string;
  status?: SitePageStatus;
  updatedAt?: string | null;
};

export const sitePageLabels: Record<SitePageKey, string> = {
  home: 'Homepage', about: 'About', contact: 'Contact', terms: 'Terms of Service', privacy: 'Privacy Policy', cv: 'CV guidance', report: 'Report guidance',
};

export const sitePageDefaults: Record<SitePageKey, SitePage> = {
  home: {
    eyebrow: 'Practical experience, within reach',
    title: 'Attachment that builds careers across Uganda.',
    description: 'Explore field attachment opportunities, find useful student resources, and make each week of practical experience count—from Kampala to Gulu, Jinja to Mbarara.',
    announcement: '',
  },
  about: {
    eyebrow: 'About InternshipNodes',
    title: 'Practical experience, connected.',
    description: 'InternshipNodes supports the people and institutions involved in field attachment and internship coordination in Uganda.',
    body: '## What the platform does\nInternshipNodes connects students, host organisations, and university coordinators around opportunities, placement progress, and practical learning.\n\n## A shared workflow\nStudents can explore published opportunities and record their learning. Approved supervisors and coordinators use role-based workspaces to support placement activity.',
  },
  contact: {
    eyebrow: 'Get in touch',
    title: 'Connect with the programme',
    description: 'Contact the programme team about student support, a host organisation, or a potential partnership.',
    body: '## Partnership interest\nFor a university, college, or organisation exploring a partnership.\n\n## General enquiry\nSend a question to the programme team using the enquiry form.',
  },
  terms: {
    eyebrow: 'Legal', title: 'Terms of Service', description: 'The basic rules for using InternshipNodes Uganda.',
    body: '## Use of the platform\nInternshipNodes connects students, host organisations, and universities for field attachment and internship coordination. Provide accurate information and use only the account assigned to you.\n\n## Account responsibility\nKeep your password private, sign out on shared devices, and tell the platform team if you suspect unauthorized access. Staff and coordinator tools are subject to affiliation review and may be suspended when information is inaccurate or access is misused.\n\n## Acceptable use\nDo not impersonate another person, submit misleading placement information, interfere with the service, or use records for an unlawful purpose. Platform administrators may review and remove content that violates these terms.\n\n## Changes and contact\nWe may update these terms as the service changes. Questions about your account or access should be directed to the InternshipNodes platform team.',
  },
  privacy: {
    eyebrow: 'Legal', title: 'Privacy Policy', description: 'How InternshipNodes uses information needed to coordinate placements.',
    body: '## Information we collect\nWe store the registration details you provide, including your name, email, phone number, location, role, and verified organisation or institution information. We also store account status, placement activity, and security or audit events needed to operate the platform.\n\n## How information is used\nInformation is used to authenticate your account, match students with opportunities, support approved supervisors and coordinators, prevent duplicate or unauthorized access, and maintain reliable records of administrative decisions.\n\n## Sharing and retention\nProfile and placement information is shared only with the platform participants and trusted administrators who need it for the relevant workflow. We retain records while they are needed for account security, placement coordination, reporting, and legal or operational obligations.\n\n## Your choices\nYou may ask the platform team about the information linked to your account or request help correcting it. We may need to verify your identity before changing account records.',
  },
  cv: {
    eyebrow: 'CV guidance', title: 'Make your CV internship-ready',
    description: 'A practical checklist for applications in Uganda, plus a clear order for presenting your experience. Your checklist is saved only in this browser.',
    body: '## Before you apply\nKeep your CV concise, accurate, and focused on evidence you can discuss. Tailor it to the role and check that your contact details are current.',
    checklist: cvChecklist.join('\n'),
  },
  report: {
    eyebrow: 'Report writing', title: 'Build your attachment report',
    description: 'Work through the report one chapter at a time. Drafts autosave in this browser, with no account required.',
    body: '## Writing your report\nUse specific examples from your placement, connect practical tasks to what you learned, and follow your institution’s report requirements.',
    chapters: reportChapters.join('\n'),
    chapterGuidance: [
      'Use this opening section to confirm the report is your work and acknowledge the people and institutions that supported your attachment.',
      'Summarise the placement, objectives, major activities, key learning, and recommendations in a concise overview. Write this after the main chapters.',
      'Introduce the field attachment, its objectives, scope, duration, and the methods you used to learn and record your work.',
      'Describe the host organisation, its mandate, structure, services, and the department or team where you were attached.',
      'Organise your duties and experiences by task or week. Explain how classroom knowledge was applied and include specific examples.',
      'Reflect on difficulties and how you responded. Connect skills gained to evidence from your work rather than listing them without examples.',
      'Summarise what you learned and make practical recommendations for the host, your institution, and future interns.',
    ].join('\n'),
  },
};

export function useSitePage(key: SitePageKey) {
  const [page, setPage] = useState<SitePage>(sitePageDefaults[key]);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!supabaseConfigured) {
      setPage(sitePageDefaults[key]);
      setLoading(false);
      setError('');
      return;
    }
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    callApi<{ page: Partial<SitePage> | null }>('getPublicSitePage', { key }, undefined, { signal: controller.signal })
      .then(({ page: published }) => {
        if (active && published) setPage({ ...sitePageDefaults[key], ...published });
        else if (active) setPage(sitePageDefaults[key]);
      })
      .catch((cause: unknown) => {
        if (active) {
          setPage(sitePageDefaults[key]);
          setError(cause instanceof Error ? cause.message : 'Page content could not be loaded.');
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [key]);
  return { page, loading, error };
}
