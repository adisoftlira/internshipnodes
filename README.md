# InternshipNodes Uganda

A frontend-only React recreation of the InternshipNodes Uganda prototype. This demo has no connected authentication, database, backend, or real payment processing. Non-account prototype interactions are stored in the browser.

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
