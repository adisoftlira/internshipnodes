# InternshipNodes Uganda

React and Firebase application for InternshipNodes Uganda. The application uses Firebase Authentication, Firestore, callable Cloud Functions, App Check for protected public enquiries, and Firebase Hosting. Non-account prototype interactions remain stored in the browser where the feature is intentionally local.

## Local development

Requirements: Node.js 22+ and pnpm 11.25.0.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

## Build

```bash
pnpm build
pnpm preview
```

The production bundle is written to `dist/`.

## Firebase Hosting

The project targets Firebase Hosting site `aditernship` in Firebase project `aditermship`. The `web` Hosting target is configured in `.firebaserc`. Pull requests deploy preview channels; pushes to `main` build the frontend and deploy the live channel through GitHub Actions.

## Administrator authorization

Administrative access uses one server-managed Firebase Authentication custom claim, `admin: true`, together with an active `platformAdmin` profile. Registration never grants this claim. Follow [FIREBASE_SETUP.md](FIREBASE_SETUP.md) to bootstrap the first administrator with trusted Firebase Admin SDK credentials, then use the protected Users section to grant or revoke access for other verified accounts. Do not place service-account credentials in the frontend or repository.
