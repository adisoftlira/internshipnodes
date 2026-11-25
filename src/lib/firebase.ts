import { initializeApp, getApps } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';

const projectId = 'aditermship';
const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
const appId = import.meta.env.VITE_FIREBASE_APP_ID;

export const firebaseConfigured = Boolean(apiKey && appId);
export const appCheckConfigured = Boolean(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY);
export const firebaseConfigHelp = 'Set VITE_FIREBASE_API_KEY and VITE_FIREBASE_APP_ID in the deployment environment. These are Firebase web-app configuration values, not service-account credentials.';

const app = firebaseConfigured
  ? (getApps()[0] ?? initializeApp({
      apiKey,
      appId,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
      projectId,
    }))
  : null;

export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
export const functions = app ? getFunctions(app, import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || 'africa-south1') : null;

if (app && appCheckConfigured && import.meta.env.VITE_USE_FIREBASE_EMULATORS !== 'true') {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
}

if (app && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true') {
  if (auth) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  if (db) connectFirestoreEmulator(db, '127.0.0.1', 8080);
  if (functions) connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
