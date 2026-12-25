import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Card, Tag } from '../components/ui';
import { WorkspaceHeader } from '../components/WorkspaceLayout';
import { PageBody } from '../components/shared/panels';
import { callApi, clearApiCaches } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { putSignedFile } from '../lib/fileUpload';
import { useOffline } from '../lib/OfflineContext';

const regions = ['Central', 'Eastern', 'Northern', 'Western'];
const studyYears = ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5+', 'Other'];
const organisationTypes = ['Private company', 'NGO', 'Government agency', 'Social enterprise', 'Other'];
const institutionTypes = ['University', 'College', 'Technical institute', 'Other'];

type FormValues = Record<string, any>;
const visibilityFields = [['displayName', 'Name'], ['profilePicture', 'Profile picture'], ['biography', 'Biography'], ['institution', 'Institution'], ['course', 'Programme / course'], ['education', 'Education'], ['skillsAndInterests', 'Skills'], ['experience', 'Experience'], ['interests', 'Interests'], ['links', 'Professional links'], ['location', 'Town and region']] as const;

export function ProfilePage() {
  const { profile, loading, refreshProfile } = useAuth();
  const { online, saveDraft, loadDraft, removeDraft } = useOffline();
  const location = useLocation();
  const [values, setValues] = useState<FormValues>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [document, setDocument] = useState<File | null>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const [pictureFile, setPictureFile] = useState<File | null>(null);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [draftNotice, setDraftNotice] = useState('');
  const valuesRef = useRef<FormValues>({});
  const profileRef = useRef(profile);
  const saveDraftRef = useRef(saveDraft);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftLoadedFor = useRef('');

  valuesRef.current = values;
  profileRef.current = profile;
  saveDraftRef.current = saveDraft;

  function scheduleDraft(next: FormValues) {
    if (!profile) return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      draftTimer.current = null;
      void saveDraft('profile', profile.uid, { values: next, baseRevision: profile.profileRevision });
    }, 500);
  }

  useEffect(() => {
    if (!profile) return;
    setValues(Object.fromEntries(Object.keys(profile).map((key) => [key, profile[key as keyof typeof profile] ?? ''])));
    if (profile.role) void callApi<{ url: string }>('createProfileDownload', { kind: 'profilePicture' }).then((result) => setPicture(result.url)).catch(() => setPicture(null));
    const key = `${profile.uid}:${profile.profileRevision ?? 0}`;
    if (draftLoadedFor.current === key) return;
    draftLoadedFor.current = key;
    void loadDraft<{ values: FormValues; baseRevision?: number }>('profile', profile.uid).then((record) => {
      if (!record) return;
      if (record.data.baseRevision === profile.profileRevision) {
        setValues((current) => ({ ...current, ...record.data.values }));
        setDraftNotice('Unsaved profile edits were restored from this device.');
      } else {
        setDraftNotice('A profile draft from an earlier version is stored on this device but was not applied. Save your current edits to replace it.');
      }
    }).catch(() => undefined);
  }, [loadDraft, profile]);

  useEffect(() => () => {
    if (!draftTimer.current) return;
    clearTimeout(draftTimer.current);
    draftTimer.current = null;
    const currentProfile = profileRef.current;
    if (currentProfile) {
      void saveDraftRef.current('profile', currentProfile.uid, {
        values: valuesRef.current,
        baseRevision: currentProfile.profileRevision,
      });
    }
  }, []);

  if (loading) return <Card><p className="form-hint">Loading your profile…</p></Card>;
  if (!profile) return <Navigate to="/login?modal=1" replace state={{ backgroundLocation: { ...location, pathname: '/', search: '', hash: '', state: null }, from: `${location.pathname}${location.search}${location.hash}` }} />;
  const profileRevision = profile.profileRevision;
  const profileUid = profile.uid;
  const set = (key: string, value: any) => setValues((current) => {
    const next = { ...current, [key]: value };
    scheduleDraft(next);
    return next;
  });
  const role = profile.role;
  const completionKeys = profile.role === 'student'
    ? ['displayName', 'phone', 'town', 'region', 'contactEmail', 'course', 'studyYear', 'skillsAndInterests', 'preferredInternshipField', 'preferredInternshipLocation']
    : profile.role === 'hostSupervisor'
      ? ['displayName', 'phone', 'town', 'region', 'contactEmail', 'position', 'organizationType', 'organizationAddress']
      : profile.role === 'universityCoordinator'
        ? ['displayName', 'phone', 'town', 'region', 'contactEmail', 'position', 'institutionType', 'institutionAddress', 'department']
        : ['displayName', 'phone', 'town', 'region', 'contactEmail'];
  const completion = completionKeys.filter((key) => values[key]).length;
  const visibility = { displayName: true, profilePicture: true, biography: true, institution: true, course: true, education: false, skillsAndInterests: true, experience: false, interests: false, links: false, location: false, ...(values.directoryVisibility && typeof values.directoryVisibility === 'object' ? values.directoryVisibility : {}) };

  async function uploadPicture(file: File) { setPictureBusy(true); setError(''); try { const upload = await callApi<{ uploadUrl: string; path: string }>('createProfileUpload', { kind: 'profilePicture', fileName: file.name, contentType: file.type, size: file.size }); await putSignedFile(upload.uploadUrl, file); await callApi('completeProfileUpload', { kind: 'profilePicture', path: upload.path, fileName: file.name, contentType: file.type, size: file.size }); const result = await callApi<{ url: string }>('createProfileDownload', { kind: 'profilePicture' }); setPicture(`${result.url}&refresh=${Date.now()}`); setPictureFile(null); clearApiCaches(); await refreshProfile(); setMessage('Profile picture updated.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Profile picture could not be uploaded.'); } finally { setPictureBusy(false); } }
  async function removePicture() { setPictureBusy(true); setError(''); try { await callApi('removeProfilePicture'); setPicture(null); clearApiCaches(); await refreshProfile(); setMessage('Profile picture removed.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Profile picture could not be removed.'); } finally { setPictureBusy(false); } }
  async function reloadLatestProfile() { const uid = profile?.uid; if (!uid) return; setSaving(true); try { await refreshProfile(); await removeDraft('profile', uid); setDraftNotice(''); setStale(false); setError(''); setMessage('Latest profile loaded. Your previous unsaved edits were discarded.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'The latest profile could not be loaded.'); } finally { setSaving(false); } }

  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true); setMessage(''); setError('');
    try {
      const fields = role === 'student'
        ? ['displayName', 'phone', 'town', 'region', 'contactEmail', 'course', 'studyYear', 'graduationYear', 'skillsAndInterests', 'preferredInternshipField', 'preferredInternshipLocation', 'biography', 'education', 'experience', 'linkedinUrl', 'portfolioUrl', 'githubUrl', 'directoryVisible', 'directoryVisibility']
        : role === 'hostSupervisor'
          ? ['displayName', 'phone', 'town', 'region', 'contactEmail', 'position', 'organizationType', 'organizationAddress', 'organizationDescription', 'organizationWebsite', 'organizationOfficialPhone', 'organizationRegistrationNumber']
          : role === 'universityCoordinator'
            ? ['displayName', 'phone', 'town', 'region', 'contactEmail', 'position', 'institutionType', 'institutionAddress', 'department', 'institutionWebsite', 'officialInstitutionalEmail', 'accreditationDetails']
            : ['displayName', 'phone', 'town', 'region', 'contactEmail'];
      await callApi('updateMyProfile', { values: Object.fromEntries(fields.map((field) => [field, values[field] ?? ''])), expectedRevision: profileRevision });
      if (pictureFile) await uploadPicture(pictureFile);
      if (document) {
        const kind = role === 'student' ? 'cv' : 'verificationDocument';
        const upload = await callApi<{ uploadUrl: string; path: string }>('createProfileUpload', { kind, fileName: document.name, contentType: document.type, size: document.size });
        await putSignedFile(upload.uploadUrl, document);
        await callApi('completeProfileUpload', { kind, path: upload.path, fileName: document.name, contentType: document.type, size: document.size });
        setDocument(null);
      }
      if (draftTimer.current) { clearTimeout(draftTimer.current); draftTimer.current = null; }
      await removeDraft('profile', profileUid);
      setDraftNotice(''); clearApiCaches(); await refreshProfile(); setMessage('Your profile has been saved.');
    }
    catch (cause) { const conflict = cause && typeof cause === 'object' && 'status' in cause && Number(cause.status) === 409; setStale(Boolean(conflict)); setError(conflict ? 'This profile changed in another session. Your unsaved edits are still here until you choose to reload the latest profile.' : cause instanceof Error ? cause.message : 'Profile could not be saved.'); }
    finally { setSaving(false); }
  }

  return <>
    <WorkspaceHeader eyebrow="Account profile" title="Keep your profile up to date" description="Required information keeps your account accurate. Optional details help the programme match you with suitable opportunities."><Tag tone={completion === completionKeys.length ? 'success' : 'warning'}>{Math.round((completion / completionKeys.length) * 100)}% complete</Tag></WorkspaceHeader>
    <PageBody>
    <Card className="stack">
      {draftNotice && <p className="form-hint" role="status">{draftNotice}</p>}
      {message && <p className="form-success" role="status">{message}</p>}{error && <p className="form-alert" role="alert">{error} {stale && <button className="button button--quiet button--small" type="button" onClick={() => void reloadLatestProfile()} disabled={saving}>Reload latest profile</button>}</p>}
      <form className="stack" onSubmit={submit}>
        {(role === 'institutionAdmin' || role === 'platformAdmin') && <p className="form-hint">Edit your personal contact details here. Shared institution, organisation, and protected administrator settings are managed in separate workspaces.</p>}
        <div className="form-row"><label>Full name<input required value={values.displayName || ''} onChange={(e) => set('displayName', e.target.value)} /></label><label>Phone number<input required type="tel" value={values.phone || ''} onChange={(e) => set('phone', e.target.value)} /></label></div>
        <div className="form-row"><label>Town or city<input required value={values.town || ''} onChange={(e) => set('town', e.target.value)} /></label><label>Uganda region<select required value={values.region || ''} onChange={(e) => set('region', e.target.value)}><option value="">Choose region</option>{regions.map((item) => <option key={item}>{item}</option>)}</select></label></div>
        <label>Contact email <span className="muted">(optional · separate from your sign-in email)</span><input type="email" value={values.contactEmail || ''} onChange={(e) => set('contactEmail', e.target.value)} placeholder="name@example.com" /></label>
        <section className="profile-picture-editor" aria-labelledby="profile-picture-title"><div><p className="eyebrow">Professional identity</p><h2 id="profile-picture-title">Profile picture</h2><p className="muted small">Your picture is public only when you consent and keep this field enabled.</p></div><div className="profile-picture-editor__body"><div className="profile-picture-preview">{picture ? <img src={picture} alt={`Portrait of ${values.displayName || 'you'}`} /> : <span>{String(values.displayName || '?').slice(0, 1).toUpperCase()}</span>}</div><div className="stack"><input type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" aria-label="Choose a profile picture" onChange={(e) => setPictureFile(e.target.files?.[0] ?? null)} /><div className="cluster"><button className="button button--secondary button--small" type="button" disabled={pictureBusy || !pictureFile} onClick={() => pictureFile && void uploadPicture(pictureFile)}>{pictureBusy ? 'Working…' : 'Upload / replace'}</button>{picture && <button className="button button--quiet button--small" type="button" disabled={pictureBusy} onClick={() => void removePicture()}>Remove</button>}</div><p className="form-hint">JPEG, PNG, or WebP · maximum 8 MB.</p></div></div></section>
          {profile.role === 'student' && <>
          <div className="form-row"><label>University or college/institution name<input readOnly value={profile.institutionName || 'Not linked to a verified institution record'} /></label><label>Course or programme of study<input required value={values.course || ''} onChange={(e) => set('course', e.target.value)} /></label></div><div className="form-row"><label>Current year of study<select required value={values.studyYear || ''} onChange={(e) => set('studyYear', e.target.value)}><option value="">Choose year</option>{studyYears.map((item) => <option key={item}>{item}</option>)}</select></label><label>Expected graduation year <span className="muted">(optional)</span><input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={values.graduationYear || ''} onChange={(e) => set('graduationYear', e.target.value)} /></label></div>
          <label>Biography <span className="muted">(optional)</span><textarea rows={4} maxLength={3000} value={values.biography || ''} onChange={(e) => set('biography', e.target.value)} placeholder="A short introduction to your strengths and goals." /></label><label>Education <span className="muted">(optional)</span><textarea rows={3} maxLength={3000} value={values.education || ''} onChange={(e) => set('education', e.target.value)} placeholder="Qualifications, certificates, or relevant coursework." /></label><label>Experience <span className="muted">(optional)</span><textarea rows={4} maxLength={5000} value={values.experience || ''} onChange={(e) => set('experience', e.target.value)} placeholder="Projects, volunteering, work, or internship experience." /></label><label>Skills and areas of interest <span className="muted">(optional · separate skills with commas)</span><textarea rows={4} maxLength={2000} value={values.skillsAndInterests || ''} onChange={(e) => set('skillsAndInterests', e.target.value)} /></label>
          <div className="form-row"><label>Preferred internship field <span className="muted">(optional)</span><input value={values.preferredInternshipField || ''} onChange={(e) => set('preferredInternshipField', e.target.value)} /></label><label>Preferred internship location <span className="muted">(optional)</span><input value={values.preferredInternshipLocation || ''} onChange={(e) => set('preferredInternshipLocation', e.target.value)} /></label></div><div className="form-row"><label>LinkedIn URL <span className="muted">(optional)</span><input type="url" value={values.linkedinUrl || ''} onChange={(e) => set('linkedinUrl', e.target.value)} /></label><label>Portfolio URL <span className="muted">(optional)</span><input type="url" value={values.portfolioUrl || ''} onChange={(e) => set('portfolioUrl', e.target.value)} /></label></div><label>GitHub URL <span className="muted">(optional)</span><input type="url" value={values.githubUrl || ''} onChange={(e) => set('githubUrl', e.target.value)} /></label><label>CV upload <span className="muted">(optional · private · PDF or Word, max 8 MB)</span><input type="file" accept=".pdf,.doc,.docx,application/pdf" onChange={(e) => setDocument(e.target.files?.[0] || null)} /></label>
          <section className="privacy-controls stack" aria-labelledby="directory-privacy-title"><div><p className="eyebrow">Consent and privacy</p><h2 id="directory-privacy-title">Public student directory</h2><p className="muted small">Your profile is private until you explicitly enable this control. Only checked professional fields appear. Phone, email, CVs, verification documents, placements, logbooks, and administrative records never appear.</p></div><label className="checkbox-row"><input type="checkbox" checked={Boolean(values.directoryVisible)} onChange={(e) => set('directoryVisible', e.target.checked)} /><span><strong>Show my profile in the public student directory</strong><small>I understand that visitors may view the selected professional information.</small></span></label><div className="visibility-grid">{visibilityFields.map(([key, label]) => <label className="checkbox-row" key={key}><input type="checkbox" checked={Boolean(visibility[key])} disabled={key === 'displayName' && Boolean(values.directoryVisible)} onChange={(e) => set('directoryVisibility', { ...visibility, [key]: e.target.checked })} /><span>{label}<small>{key === 'location' ? 'Town and region' : key === 'links' ? 'LinkedIn, portfolio, and GitHub' : 'Visible when directory consent is enabled'}</small></span></label>)}</div></section>
          </>}
        {profile.role === 'hostSupervisor' && <><div className="form-row"><label>Position<input required value={values.position || ''} onChange={(e) => set('position', e.target.value)} /></label><label>Organisation type<select required value={values.organizationType || ''} onChange={(e) => set('organizationType', e.target.value)}><option value="">Choose type</option>{organisationTypes.map((item) => <option key={item}>{item}</option>)}</select></label></div><label>Organisation physical address<input required value={values.organizationAddress || ''} onChange={(e) => set('organizationAddress', e.target.value)} /></label><label>Organisation description <span className="muted">(optional)</span><textarea rows={3} value={values.organizationDescription || ''} onChange={(e) => set('organizationDescription', e.target.value)} /></label><div className="form-row"><label>Organisation website <span className="muted">(optional)</span><input type="url" value={values.organizationWebsite || ''} onChange={(e) => set('organizationWebsite', e.target.value)} /></label><label>Official organisation phone <span className="muted">(optional)</span><input type="tel" value={values.organizationOfficialPhone || ''} onChange={(e) => set('organizationOfficialPhone', e.target.value)} /></label></div><label>Organisation registration number <span className="muted">(optional / where applicable)</span><input value={values.organizationRegistrationNumber || ''} onChange={(e) => set('organizationRegistrationNumber', e.target.value)} /></label><label>Supporting verification document <span className="muted">(optional / where required · PDF, JPG or PNG, max 10 MB)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(e) => setDocument(e.target.files?.[0] || null)} /></label></>}
        {role === 'universityCoordinator' && <><div className="form-row"><label>Position<input required value={values.position || ''} onChange={(e) => set('position', e.target.value)} /></label><label>Institution type<select required value={values.institutionType || ''} onChange={(e) => set('institutionType', e.target.value)}><option value="">Choose type</option>{institutionTypes.map((item) => <option key={item}>{item}</option>)}</select></label></div><label>Institution physical address<input required value={values.institutionAddress || ''} onChange={(e) => set('institutionAddress', e.target.value)} /></label><label>Department or faculty<input required value={values.department || ''} onChange={(e) => set('department', e.target.value)} /></label><div className="form-row"><label>Institution website <span className="muted">(optional)</span><input type="url" value={values.institutionWebsite || ''} onChange={(e) => set('institutionWebsite', e.target.value)} /></label><label>Official institutional email <span className="muted">(optional)</span><input type="email" value={values.officialInstitutionalEmail || ''} onChange={(e) => set('officialInstitutionalEmail', e.target.value)} /></label></div><label>Institution registration/accreditation details <span className="muted">(optional / where applicable)</span><textarea rows={3} value={values.accreditationDetails || ''} onChange={(e) => set('accreditationDetails', e.target.value)} /></label></>}
        <div className="cluster cluster--between"><p className="muted small">Optional information can be completed later; it will not block normal platform access.{!online && ' You are offline: edits are saved as a draft on this device and profile changes will need internet to submit.'}</p><button className="button button--primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button></div>
      </form>
    </Card>
    </PageBody>
  </>;
}
