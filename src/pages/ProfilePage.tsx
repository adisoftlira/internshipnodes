import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Card, PageHeading, Tag } from '../components/ui';
import { callApi } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';

const regions = ['Central', 'Eastern', 'Northern', 'Western'];
const studyYears = ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5+', 'Other'];
const organisationTypes = ['Private company', 'NGO', 'Government agency', 'Social enterprise', 'Other'];
const institutionTypes = ['University', 'College', 'Technical institute', 'Other'];

type FormValues = Record<string, string>;

export function ProfilePage() {
  const { profile, loading, refreshProfile } = useAuth();
  const location = useLocation();
  const [values, setValues] = useState<FormValues>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [document, setDocument] = useState<File | null>(null);

  useEffect(() => {
    if (profile) setValues(Object.fromEntries(Object.keys(profile).map((key) => [key, typeof profile[key as keyof typeof profile] === 'string' ? String(profile[key as keyof typeof profile]) : ''])));
  }, [profile]);

  if (loading) return <Card><p className="form-hint">Loading your profile…</p></Card>;
  if (!profile) return <Navigate to="/login?modal=1" replace state={{ backgroundLocation: location, from: `${location.pathname}${location.search}${location.hash}` }} />;
  if (profile.role === 'platformAdmin') return <Navigate to="/admin" replace />;

  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const role = profile.role;
  const completionKeys = profile.role === 'student'
    ? ['displayName', 'phone', 'town', 'region', 'course', 'studyYear', 'skillsAndInterests', 'preferredInternshipField', 'preferredInternshipLocation']
    : ['displayName', 'phone', 'town', 'region', 'position', profile.role === 'hostSupervisor' ? 'organizationType' : 'institutionType', profile.role === 'hostSupervisor' ? 'organizationAddress' : 'institutionAddress', ...(profile.role === 'universityCoordinator' ? ['department'] : [])];
  const completion = completionKeys.filter((key) => values[key]).length;

  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setMessage(''); setError('');
    try {
      const fields = role === 'student'
        ? ['displayName', 'phone', 'town', 'region', 'course', 'studyYear', 'graduationYear', 'skillsAndInterests', 'preferredInternshipField', 'preferredInternshipLocation']
        : role === 'hostSupervisor'
          ? ['displayName', 'phone', 'town', 'region', 'position', 'organizationType', 'organizationAddress', 'organizationDescription', 'organizationWebsite', 'organizationOfficialPhone', 'organizationRegistrationNumber']
          : ['displayName', 'phone', 'town', 'region', 'position', 'institutionType', 'institutionAddress', 'department', 'institutionWebsite', 'officialInstitutionalEmail', 'accreditationDetails'];
      await callApi('updateMyProfile', Object.fromEntries(fields.map((field) => [field, values[field] ?? ''])));
      if (document) {
        if (!supabase) throw new Error('Secure document storage is not configured.');
        const kind = role === 'student' ? 'cv' : 'verificationDocument';
        const upload = await callApi<{ bucket: string; path: string; token: string }>('createProfileUpload', { kind, fileName: document.name, contentType: document.type, size: document.size });
        const result = await supabase.storage.from(upload.bucket).uploadToSignedUrl(upload.path, upload.token, document);
        if (result.error) throw new Error('The document could not be uploaded.');
        await callApi('completeProfileUpload', { kind, path: upload.path });
        setDocument(null);
      }
      await refreshProfile(); setMessage('Your profile has been saved.');
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Profile could not be saved.'); }
    finally { setSaving(false); }
  }

  return <>
    <PageHeading eyebrow="Account profile" title="Keep your profile up to date" description="Required information keeps your account accurate. Optional details help the programme match you with suitable opportunities." action={<Tag tone={completion === completionKeys.length ? 'success' : 'warning'}>{Math.round((completion / completionKeys.length) * 100)}% complete</Tag>} />
    <Card className="stack">
      {message && <p className="form-success" role="status">{message}</p>}{error && <p className="form-alert" role="alert">{error}</p>}
      <form className="stack" onSubmit={submit}>
        <div className="form-row"><label>Full name<input required value={values.displayName || ''} onChange={(e) => set('displayName', e.target.value)} /></label><label>Phone number<input required type="tel" value={values.phone || ''} onChange={(e) => set('phone', e.target.value)} /></label></div>
        <div className="form-row"><label>Town or city<input required value={values.town || ''} onChange={(e) => set('town', e.target.value)} /></label><label>Uganda region<select required value={values.region || ''} onChange={(e) => set('region', e.target.value)}><option value="">Choose region</option>{regions.map((item) => <option key={item}>{item}</option>)}</select></label></div>
        {profile.role === 'student' && <><div className="form-row"><label>University or college/institution name<input readOnly value={profile.institutionName || 'Not linked to a verified institution record'} /></label><label>Course or programme of study<input required value={values.course || ''} onChange={(e) => set('course', e.target.value)} /></label></div><div className="form-row"><label>Current year of study<select required value={values.studyYear || ''} onChange={(e) => set('studyYear', e.target.value)}><option value="">Choose year</option>{studyYears.map((item) => <option key={item}>{item}</option>)}</select></label><label>Expected graduation year <span className="muted">(optional)</span><input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={values.graduationYear || ''} onChange={(e) => set('graduationYear', e.target.value)} /></label></div><label>Skills and areas of interest <span className="muted">(optional)</span><textarea rows={4} value={values.skillsAndInterests || ''} onChange={(e) => set('skillsAndInterests', e.target.value)} /></label><div className="form-row"><label>Preferred internship field <span className="muted">(optional)</span><input value={values.preferredInternshipField || ''} onChange={(e) => set('preferredInternshipField', e.target.value)} /></label><label>Preferred internship location <span className="muted">(optional)</span><input value={values.preferredInternshipLocation || ''} onChange={(e) => set('preferredInternshipLocation', e.target.value)} /></label></div><label>CV upload <span className="muted">(optional · PDF or Word, max 8 MB)</span><input type="file" accept=".pdf,.doc,.docx,application/pdf" onChange={(e) => setDocument(e.target.files?.[0] || null)} /></label></>}
        {profile.role === 'hostSupervisor' && <><div className="form-row"><label>Position<input required value={values.position || ''} onChange={(e) => set('position', e.target.value)} /></label><label>Organisation type<select required value={values.organizationType || ''} onChange={(e) => set('organizationType', e.target.value)}><option value="">Choose type</option>{organisationTypes.map((item) => <option key={item}>{item}</option>)}</select></label></div><label>Organisation physical address<input required value={values.organizationAddress || ''} onChange={(e) => set('organizationAddress', e.target.value)} /></label><label>Organisation description <span className="muted">(optional)</span><textarea rows={3} value={values.organizationDescription || ''} onChange={(e) => set('organizationDescription', e.target.value)} /></label><div className="form-row"><label>Organisation website <span className="muted">(optional)</span><input type="url" value={values.organizationWebsite || ''} onChange={(e) => set('organizationWebsite', e.target.value)} /></label><label>Official organisation phone <span className="muted">(optional)</span><input type="tel" value={values.organizationOfficialPhone || ''} onChange={(e) => set('organizationOfficialPhone', e.target.value)} /></label></div><label>Organisation registration number <span className="muted">(optional / where applicable)</span><input value={values.organizationRegistrationNumber || ''} onChange={(e) => set('organizationRegistrationNumber', e.target.value)} /></label><label>Supporting verification document <span className="muted">(optional / where required · PDF, JPG or PNG, max 10 MB)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(e) => setDocument(e.target.files?.[0] || null)} /></label></>}
        {profile.role === 'universityCoordinator' && <><div className="form-row"><label>Position<input required value={values.position || ''} onChange={(e) => set('position', e.target.value)} /></label><label>Institution type<select required value={values.institutionType || ''} onChange={(e) => set('institutionType', e.target.value)}><option value="">Choose type</option>{institutionTypes.map((item) => <option key={item}>{item}</option>)}</select></label></div><label>Institution physical address<input required value={values.institutionAddress || ''} onChange={(e) => set('institutionAddress', e.target.value)} /></label><label>Department or faculty<input required value={values.department || ''} onChange={(e) => set('department', e.target.value)} /></label><div className="form-row"><label>Institution website <span className="muted">(optional)</span><input type="url" value={values.institutionWebsite || ''} onChange={(e) => set('institutionWebsite', e.target.value)} /></label><label>Official institutional email <span className="muted">(optional)</span><input type="email" value={values.officialInstitutionalEmail || ''} onChange={(e) => set('officialInstitutionalEmail', e.target.value)} /></label></div><label>Institution registration/accreditation details <span className="muted">(optional / where applicable)</span><textarea rows={3} value={values.accreditationDetails || ''} onChange={(e) => set('accreditationDetails', e.target.value)} /></label></>}
        <div className="cluster cluster--between"><p className="muted small">Optional information can be completed later; it will not block normal platform access.</p><button className="button button--primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button></div>
      </form>
    </Card>
  </>;
}
