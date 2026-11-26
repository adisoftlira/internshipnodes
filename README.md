# InternshipNodes Uganda

React application for InternshipNodes Uganda. **Supabase Auth is the single identity system for every user, including administrators.** Firestore remains the system of record for user profiles and application data. The browser sends Supabase access tokens to one Firebase Cloud Functions HTTP API; that API validates the user with Supabase Auth, authorizes the Firestore profile, and uses the Firebase Admin SDK for data operations. Firestore Rules deny all direct browser access. Firebase Auth is not used by the application, and the existing Firebase `admin: true` custom claim is intentionally unchanged and is not an authorization source.

Public Supabase sign-ups remain disabled. Accounts are provisioned by an authorized operator. A confirmed Supabase account is linked to an existing Firestore profile by its stored Supabase UID or a unique, matching email; the existing Firestore document ID and application references are preserved. A new student profile is created only when a confirmed account has no existing profile match.

## Local development

Requirements: Node.js 22+ and pnpm 11.25.0.

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Configure the browser-safe Supabase URL and publishable/anon key in `.env.local`. The app uses Firebase only for its Cloud Functions API and server-side Firestore. For local app-data requests, run the Firestore and Functions emulators and use a local Supabase project; see [FIREBASE_SETUP.md](FIREBASE_SETUP.md) and [SUPABASE_SETUP.md](SUPABASE_SETUP.md). Never place a Supabase secret/service-role key, Firebase Admin credential, or private key in a `VITE_` variable or committed file.

## Checks

```bash
pnpm typecheck
pnpm build
pnpm build:backend
pnpm test:rules
pnpm test:auth
```

`pnpm test:rules` uses the isolated Firestore emulator project `demo-internshipnodes`; `pnpm test:auth` builds the Functions code and tests identity/profile-linking rules. The frontend build is written to `dist/`.

## Firebase Hosting and deployment

The project targets Firebase project `aditermship`, Functions region `africa-south1`, and Hosting site `aditernship`. **Production deployment is blocked pending the user's separate Firebase Spark-to-Blaze billing decision.** Do not link billing, deploy Functions, Firestore Rules, or Hosting, create a production profile mapping, or push to `main` as part of local development. No service credential or production secret should be added to the repository.

## Authorization and rollback boundary

Administrator access is granted only by an active Firestore profile with role `platformAdmin`, after the server verifies the confirmed Supabase identity. Profile role changes are validated and audited by the backend. The former Firebase custom claim is left untouched, but does not grant access to the new app. Existing Firebase Auth accounts and Firestore profiles are not deleted or disabled by the code migration. Public published content and contact/partnership enquiry submission use narrowly scoped API actions; enquiry submission does not use App Check or reCAPTCHA, so abuse protection is reduced.
