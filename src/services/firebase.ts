import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, OAuthProvider } from 'firebase/auth';
import {
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';
import { getStorage } from 'firebase/storage';

// Firebase configuration - add your config in .env.local
// import.meta.env is undefined outside Vite (e.g. scripts/check-wod.ts via tsx) — fall back
// to process.env there, same pattern as openai.ts.
const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const firebaseConfig = {
  apiKey: env?.VITE_FIREBASE_API_KEY ?? process.env.VITE_FIREBASE_API_KEY,
  authDomain: env?.VITE_FIREBASE_AUTH_DOMAIN ?? process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env?.VITE_FIREBASE_PROJECT_ID ?? process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env?.VITE_FIREBASE_STORAGE_BUCKET ?? process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env?.VITE_FIREBASE_MESSAGING_SENDER_ID ?? process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env?.VITE_FIREBASE_APP_ID ?? process.env.VITE_FIREBASE_APP_ID,
  // Google Analytics — optional; see services/analytics.ts.
  measurementId: env?.VITE_FIREBASE_MEASUREMENT_ID ?? process.env.VITE_FIREBASE_MEASUREMENT_ID,
};

// Initialize Firebase
export const app = initializeApp(firebaseConfig);

// Services
export const auth = getAuth(app);
// A copy of what the app has read is kept on the phone, so an open can draw straight from it
// while the server brings the latest. Capped: past the cap Firestore drops the documents read
// longest ago, and fetches them again when a screen asks. Scripts run outside a browser, where
// there is nowhere to keep it.
const PHONE_COPY_BYTES = 20 * 1024 * 1024;
export const db = initializeFirestore(app, {
  localCache: typeof indexedDB === 'undefined'
    ? memoryLocalCache()
    : persistentLocalCache({ cacheSizeBytes: PHONE_COPY_BYTES, tabManager: persistentMultipleTabManager() }),
});
export const storage = getStorage(app);
export const functions = getFunctions(app);

// Auth providers
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

export const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');

export default app;
