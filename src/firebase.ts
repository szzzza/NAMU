/// <reference types="vite/client" />
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore, initializeFirestore, doc, getDocFromServer } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

// Import the Firebase configuration
import firebaseConfig from '../firebase-applet-config.json';

const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env || {} : {};

// Initialize Firebase SDK
const finalConfig = {
  apiKey: metaEnv.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey,
  authDomain: metaEnv.VITE_FIREBASE_AUTH_DOMAIN || firebaseConfig.authDomain,
  projectId: metaEnv.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId,
  storageBucket: metaEnv.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket,
  messagingSenderId: metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfig.messagingSenderId,
  appId: metaEnv.VITE_FIREBASE_APP_ID || firebaseConfig.appId,
  measurementId: metaEnv.VITE_FIREBASE_MEASUREMENT_ID || firebaseConfig.measurementId || "",
  oAuthClientId: metaEnv.VITE_FIREBASE_OAUTH_CLIENT_ID || firebaseConfig.oAuthClientId || ""
};

const app = initializeApp(finalConfig);
const firestoreDatabaseId = metaEnv.VITE_FIREBASE_DATABASE_ID || (firebaseConfig as any).firestoreDatabaseId || "ai-studio-namu-bc5ab363-86fc-4648-84aa-9b64eb678387";

export const db = firestoreDatabaseId
  ? initializeFirestore(app, {
      experimentalAutoDetectLongPolling: false,
      experimentalForceLongPolling: false,
    }, firestoreDatabaseId)
  : initializeFirestore(app, {
      experimentalAutoDetectLongPolling: false,
      experimentalForceLongPolling: false,
    });
export const storage = getStorage(app, `gs://${finalConfig.storageBucket}`);
export const auth = getAuth(app);

export const getSecondaryAuth = () => {
  const existingSecondary = getApps().find(a => a.name === 'Secondary');
  const secondaryApp = existingSecondary || initializeApp(finalConfig, 'Secondary');
  return getAuth(secondaryApp);
};

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/drive');
googleProvider.setCustomParameters({ prompt: 'consent' });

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

type QuotaListener = (quotaExceeded: boolean) => void;
const quotaListeners = new Set<QuotaListener>();
let isGlobalQuotaExceeded = false;

try {
  if (typeof sessionStorage !== 'undefined') {
    isGlobalQuotaExceeded = sessionStorage.getItem('firestore_quota_exceeded') === 'true';
  }
} catch {}

export function getQuotaExceeded(): boolean {
  return isGlobalQuotaExceeded;
}

export function subscribeQuotaExceeded(listener: QuotaListener): () => void {
  quotaListeners.add(listener);
  listener(isGlobalQuotaExceeded);
  return () => {
    quotaListeners.delete(listener);
  };
}

export function notifyQuotaExceeded() {
  if (!isGlobalQuotaExceeded) {
    isGlobalQuotaExceeded = true;
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('firestore_quota_exceeded', 'true');
      }
    } catch {}
    quotaListeners.forEach(fn => {
      try { fn(true); } catch {}
    });
  }
}

export function resetQuotaExceeded() {
  isGlobalQuotaExceeded = false;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('firestore_quota_exceeded');
    }
  } catch {}
  quotaListeners.forEach(fn => {
    try { fn(false); } catch {}
  });
}

if (typeof window !== 'undefined') {
  const isQuotaError = (err: any) => {
    const msg = err?.message || String(err || '');
    return (
      msg.includes('Quota limit exceeded') ||
      msg.includes('resource-exhausted') ||
      msg.includes('RESOURCE_EXHAUSTED')
    );
  };

  const isFirestoreAssertion = (err: any) => {
    const msg = err?.message || String(err || '');
    return (
      msg.includes('INTERNAL ASSERTION FAILED') ||
      msg.includes('Unexpected state') ||
      msg.includes('ca9') ||
      msg.includes('b815')
    );
  };

  window.addEventListener('error', (event) => {
    if (isQuotaError(event.error) || isQuotaError(event.message)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      notifyQuotaExceeded();
      console.warn('[Firestore] Quota limit exceeded caught in window error listener');
      return;
    }
    if (isFirestoreAssertion(event.error) || isFirestoreAssertion(event.message)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      console.warn('[Firestore] Suppressed internal assertion in window error listener');
      return;
    }
  }, true);

  window.addEventListener('unhandledrejection', (event) => {
    if (isQuotaError(event.reason)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      notifyQuotaExceeded();
      console.warn('[Firestore] Quota limit exceeded caught in unhandledrejection listener');
      return;
    }
    if (isFirestoreAssertion(event.reason)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      console.warn('[Firestore] Suppressed internal assertion in unhandledrejection listener');
      return;
    }
  }, true);
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const isQuotaExceeded =
    errorMessage.includes('Quota limit exceeded') ||
    errorMessage.includes('RESOURCE_EXHAUSTED') ||
    errorMessage.includes('Quota exceeded');
  const isInternalAssertion =
    errorMessage.includes('INTERNAL ASSERTION FAILED') ||
    errorMessage.includes('Unexpected state');

  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };

  if (isQuotaExceeded) {
    notifyQuotaExceeded();
    console.warn(`[Firestore Free Quota Exceeded] ${operationType} on path '${path}': 일일 무료 읽기/쓰기 할당량 한도에 도달했습니다.`, errInfo);
    return;
  }

  if (isInternalAssertion) {
    console.warn(`[Firestore SDK Internal Assertion Handled] ${operationType} on path '${path}':`, errorMessage);
    return;
  }

  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

