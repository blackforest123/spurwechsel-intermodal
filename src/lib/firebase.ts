import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  deleteUser,
  getAuth,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { FIREBASE_WEB_CONFIG, isFirebaseConfigured } from '../config/firebaseConfig';
import type { StorageLike } from './catalogStore';

export const CLOUD_CONSENT_STORAGE_KEY = 'modum:cloud-consent:v1';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

export interface SignInResult {
  ok: boolean;
  user?: User;
  needsExternalBrowser?: boolean;
  standaloneUrl?: string;
  error?: string;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasCloudConsent(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(CLOUD_CONSENT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setCloudConsent(
  accepted: boolean,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    if (accepted) storage.setItem(CLOUD_CONSENT_STORAGE_KEY, '1');
    else storage.removeItem(CLOUD_CONSENT_STORAGE_KEY);
  } catch {
    // ignore storage errors in private mode
  }
}

export function clearCloudConsent(storage: StorageLike | null = getDefaultStorage()): void {
  setCloudConsent(false, storage);
}

/**
 * Checks whether a Firebase Auth user matches the configured anonymous admin UID.
 * Keeps personal email addresses completely out of the public repository and client bundle.
 */
export function isAdminUser(
  user: Pick<User, 'uid' | 'emailVerified'> | null | undefined,
  configuredAdminUid: string | undefined = FIREBASE_WEB_CONFIG.adminUid
): boolean {
  if (!user || !user.uid || user.emailVerified !== true) return false;
  const expected = (configuredAdminUid || '').trim();
  if (!expected) return false;
  return user.uid === expected;
}

let cachedServices: FirebaseServices | null = null;

/**
 * Lazily initializes Firebase App, Auth, and Firestore ONLY when configured
 * AND explicit user consent has been given (`hasCloudConsent()` or `allowInit = true`).
 * Never imports or initializes Firebase Analytics.
 */
export function getFirebaseServices(allowInit = false): FirebaseServices | null {
  if (!isFirebaseConfigured()) return null;
  if (!allowInit && !hasCloudConsent()) return null;
  if (cachedServices) return cachedServices;

  const app =
    getApps().length > 0
      ? getApp()
      : initializeApp({
          apiKey: FIREBASE_WEB_CONFIG.apiKey,
          authDomain: FIREBASE_WEB_CONFIG.authDomain,
          projectId: FIREBASE_WEB_CONFIG.projectId,
          storageBucket: FIREBASE_WEB_CONFIG.storageBucket,
          messagingSenderId: FIREBASE_WEB_CONFIG.messagingSenderId,
          appId: FIREBASE_WEB_CONFIG.appId,
        });

  const auth = getAuth(app);
  const db = FIREBASE_WEB_CONFIG.databaseId
    ? getFirestore(app, FIREBASE_WEB_CONFIG.databaseId)
    : getFirestore(app);

  cachedServices = { app, auth, db };
  return cachedServices;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = cachedServices?.auth.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function getStandaloneSignInUrl(): string {
  if (typeof window === 'undefined') return 'https://blackforest123.github.io/spurwechsel-intermodal/';
  const u = new URL(window.location.href);
  if (u.hostname === '127.0.0.1') {
    u.hostname = 'localhost';
  }
  return u.toString();
}

/**
 * Signs in with Google via `signInWithPopup` ONLY (never `signInWithRedirect`).
 * Includes the `127.0.0.1` -> `localhost` redirect guard and returns structured
 * fallback info for embedded webviews or blocked popups.
 */
export async function signInWithGoogle(): Promise<SignInResult> {
  if (typeof window !== 'undefined') {
    const currentUrl = new URL(window.location.href);
    if (currentUrl.hostname === '127.0.0.1') {
      currentUrl.hostname = 'localhost';
      window.location.replace(currentUrl.toString());
      return {
        ok: false,
        needsExternalBrowser: false,
        standaloneUrl: currentUrl.toString(),
        error: 'Weiterleitung zu localhost für Google Sign-In …',
      };
    }
  }

  const services = getFirebaseServices(true);
  if (!services) {
    return {
      ok: false,
      error:
        'Firebase ist noch nicht konfiguriert. Bitte trage deine kostenlose Spark-firebaseConfig in src/config/firebaseConfig.ts oder als VITE_FIREBASE_*-Variablen ein.',
    };
  }

  const standaloneUrl = getStandaloneSignInUrl();
  const isEmbedded = (() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  })();

  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(services.auth, provider);
    setCloudConsent(true);
    return { ok: true, user: cred.user };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    const fallbackCodes = new Set([
      'auth/popup-blocked',
      'auth/popup-closed-by-user',
      'auth/cancelled-popup-request',
      'auth/unauthorized-domain',
    ]);
    if (isEmbedded || fallbackCodes.has(code)) {
      return {
        ok: false,
        needsExternalBrowser: true,
        standaloneUrl,
        error:
          code === 'auth/unauthorized-domain'
            ? 'Diese Domain ist in Firebase Auth noch nicht freigeschaltet. Öffne MODUM im Browser oder füge die Domain in der Firebase Console hinzu.'
            : 'Die Google-Anmeldung wurde im eingebetteten Fenster oder Popup-Blocker unterbrochen. Öffne MODUM direkt im Browser zum Anmelden.',
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Google-Anmeldung fehlgeschlagen.',
    };
  }
}

export async function signOutUser(): Promise<void> {
  const services = getFirebaseServices(false);
  if (!services) return;
  await signOut(services.auth);
}

/**
 * Deletes the currently signed-in Firebase Auth account (DSGVO Art. 17).
 * Handles `auth/requires-recent-login` cleanly by prompting Google re-authentication once.
 */
export async function deleteCurrentAuthAccount(): Promise<{ ok: boolean; error?: string }> {
  const services = getFirebaseServices(false);
  const user = services?.auth.currentUser;
  if (!services || !user) {
    return { ok: true };
  }
  try {
    await deleteUser(user);
    return { ok: true };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
    if (code === 'auth/requires-recent-login') {
      try {
        await reauthenticateWithPopup(user, new GoogleAuthProvider());
        await deleteUser(user);
        return { ok: true };
      } catch (reauthErr) {
        return {
          ok: false,
          error:
            reauthErr instanceof Error
              ? reauthErr.message
              : 'Erneute Anmeldung zur Kontolöschung abgebrochen.',
        };
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Konto konnte nicht gelöscht werden.',
    };
  }
}
