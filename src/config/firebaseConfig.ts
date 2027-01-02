/**
 * Firebase Web SDK configuration (Spark 0 € plan — NO billing account, NO Analytics).
 *
 * Values are read from Vite env vars (`VITE_FIREBASE_*`).
 * After creating your free Firebase Spark project in https://console.firebase.google.com/
 * you can either set these in `.env.local` / GitHub Actions Secrets OR paste the public
 * `firebaseConfig` object directly into `INLINE_FIREBASE_CONFIG` below.
 *
 * Note: Firebase Web API keys identify the project (not secrets); access control is
 * enforced strictly by `firestore.rules` and Authorized Domains (`blackforest123.github.io`).
 */
export interface ModumFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  /** Optional named database ID (defaults to `(default)` on Spark plan). */
  databaseId?: string;
  /** Anonymous Firebase Auth UID for admin catalog access (no personal email in public repo). */
  adminUid?: string;
}

const INLINE_FIREBASE_CONFIG: Partial<ModumFirebaseConfig> = {
  apiKey: 'AIzaSyCWeyKD9RP_c6DwE5XiPT13QjTDhb6jCEU',
  authDomain: 'modum-26.firebaseapp.com',
  projectId: 'modum-26',
  storageBucket: 'modum-26.firebasestorage.app',
  messagingSenderId: '454030442578',
  appId: '1:454030442578:web:bb76cb7acf5615c94b1f8b',
  databaseId: '',
  adminUid: 'Xr0PYWsf4tdtnZvf0O31QptZvd43',
};

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const FIREBASE_WEB_CONFIG: ModumFirebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY || INLINE_FIREBASE_CONFIG.apiKey || '').trim(),
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN || INLINE_FIREBASE_CONFIG.authDomain || '').trim(),
  projectId: (env.VITE_FIREBASE_PROJECT_ID || INLINE_FIREBASE_CONFIG.projectId || '').trim(),
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET || INLINE_FIREBASE_CONFIG.storageBucket || '').trim(),
  messagingSenderId: (
    env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    INLINE_FIREBASE_CONFIG.messagingSenderId ||
    ''
  ).trim(),
  appId: (env.VITE_FIREBASE_APP_ID || INLINE_FIREBASE_CONFIG.appId || '').trim(),
  databaseId:
    (env.VITE_FIREBASE_DATABASE_ID || INLINE_FIREBASE_CONFIG.databaseId || '').trim() || undefined,
  adminUid:
    (env.VITE_FIREBASE_ADMIN_UID || INLINE_FIREBASE_CONFIG.adminUid || '').trim() || undefined,
};

export function isFirebaseConfigured(cfg: ModumFirebaseConfig = FIREBASE_WEB_CONFIG): boolean {
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}
