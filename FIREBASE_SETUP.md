# Firebase setup and administration

Firebase project `aditermship` provides Cloud Functions, Firestore, and Hosting. **The application does not use Firebase Auth.** Supabase Auth is the only identity provider for all users, including administrators. Firebase remains the application-data platform: the browser calls a Firebase Cloud Functions HTTP API, which validates the Supabase session and accesses Firestore with the Firebase Admin SDK.

## Browser configuration

The app does not require Firebase web-app API key, app ID, auth domain, Firebase Auth, or Firebase client SDK initialization. Set these browser values in `.env.local`:

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable-or-anon-key>
VITE_FIREBASE_FUNCTIONS_REGION=africa-south1
VITE_USE_FIREBASE_EMULATORS=false
```

The Supabase URL and publishable/anon key are the only browser identity configuration. Do not put Firebase Admin credentials, service-account JSON, private keys, or the Supabase service-role key in the frontend, a `VITE_` variable, or a committed file.

## Firestore Rules and data operations

`firestore.rules` denies all direct browser reads and writes. Firebase Rules cannot validate the Supabase JWT, so all application data access—including profile, application, skills, logbook, admin operations, public content, and enquiries—must go through the `appApi` Cloud Function. The backend verifies the Supabase user and confirmed email, resolves the Firestore profile, applies role/status/affiliation checks, and uses the Admin SDK. Do not add a direct Firestore client or callable Firebase-auth path.

The public internship API only returns published listings linked to a currently verified host organization. Public events, FAQs, resources, and templates are returned through narrowly scoped actions. Enquiry submission intentionally does not use App Check or reCAPTCHA, per the prior authorization; this reduces abuse protection and should be considered before significant public traffic.

## Emulators and tests

Run the local Firestore and Functions emulators with a local Supabase project configured for Auth and a local-only server secret. For example:

```bash
pnpm exec firebase emulators:start --project demo-internshipnodes --only firestore,functions
```

Set `VITE_USE_FIREBASE_EMULATORS=true` while using the emulator endpoint. The UI origin (usually `http://localhost:5173`) must be included in the local `ADMIN_ALLOWED_ORIGINS` parameter. Follow [SUPABASE_SETUP.md](SUPABASE_SETUP.md) for local-only Functions parameters/secrets. Do not use production service credentials in a shared or untrusted environment.

Run checks from the repository root:

```bash
pnpm test:rules
pnpm build:backend
pnpm test:auth
pnpm build
```

The Rules test uses the isolated `demo-internshipnodes` emulator project and verifies that unauthenticated users, ordinary Firebase identities, and identities carrying the retained legacy `admin: true` claim cannot access Firestore directly.

## Server-side Firebase identity and billing

Cloud Functions use the Firebase Admin SDK only on the server. Deployed Functions must use the approved Google Cloud runtime/workload identity; do not package service-account JSON keys in the repository. Functions run in `africa-south1`.

**Production deployment is blocked:** Firebase project `aditermship` is on Spark, while second-generation Functions deployment requires billing to be enabled. Do not link billing or deploy Functions, Rules, or Hosting until the user separately resolves and approves that billing decision. Firebase Hosting site `aditernship` is also part of the coordinated release and must not be deployed independently of the API and restrictive Rules.

## Administrator role and legacy claim

An administrator is an email-confirmed Supabase user linked to an active Firestore profile with `role: platformAdmin`. Grants, revocations, and account/profile changes go through the trusted backend, which audits profile updates. The existing Firebase `admin: true` custom claim is intentionally left unchanged; it does not authorize the new app. Existing Firebase Auth accounts, Firestore profiles, document IDs, and data references are not deleted or disabled by this code migration. See [SUPABASE_SETUP.md](SUPABASE_SETUP.md) for profile linking and secret handling.
