# Internship Node administrator authorization outcomes

- [x] Firebase Auth uses one custom claim, `admin: true`; ordinary registration never grants administrative access and no role hierarchy is introduced.
- [x] The existing one-time trusted bootstrap appoints the first verified Firebase account as an administrator and writes the claim without exposing service-account credentials.
- [x] A protected `/admin/*` route verifies Firebase authentication, email verification, the current admin claim, and active profile state; it shows loading while verification is pending, redirects unauthenticated visitors to the existing login page, and redirects ordinary users to `/unauthorized`.
- [x] Active administrators can identify registered Firebase accounts, view which accounts have the admin claim, grant administrator access, and revoke administrator access from another account; self-revocation is blocked.
- [x] Existing admin dashboard components, layouts, navigation, student registration, student dashboard, domain roles, and callable workflows continue working.
- [x] Backend callables independently verify authentication and the admin claim; admin claims and privileged profile fields cannot be changed by ordinary client requests.
- [x] Firestore rules use the admin claim for administrator-only access and deny ordinary-user reads/writes to administrator records and audit data.
- [x] Frontend and backend builds pass; Firestore emulator tests cover unauthenticated, ordinary-user, admin, revocation/self-grant, and privileged-write scenarios.
- [x] Deployment instructions explain first-admin bootstrap, later admin assignment, required Functions/rules deployment, and the fact that production deployment remains unperformed until separately approved.
