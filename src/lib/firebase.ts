import { initializeApp, getApps, getApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'placeholder-api-key',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'placeholder-auth-domain',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'placeholder-project-id',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'placeholder-storage-bucket',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || 'placeholder-sender-id',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || 'placeholder-app-id',
};

// Next.js のビルド・サーバーレンダリング時に多重初期化されるのを防ぎます
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
const auth = getAuth(app);

// E2E テスト用: NEXT_PUBLIC_FIREBASE_EMULATOR_HOST が設定されている場合のみローカルのエミュレータへ接続
const emulatorHost = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_HOST;

/**
 * ブラウザでは IndexedDB の永続キャッシュを有効化し、2回目以降の表示を高速化します
 * （予約一覧がキャッシュから即座に表示され、差分だけをサーバーから受け取ります）。
 * サーバー側・エミュレータ接続時・非対応ブラウザでは通常のメモリキャッシュを使います。
 */
function createDb(): Firestore {
  if (typeof window === 'undefined' || emulatorHost) return getFirestore(app);
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    // すでに初期化済み（ホットリロード時など）
    return getFirestore(app);
  }
}
const db = createDb();
const globalForEmulator = globalThis as { __fcsEmulatorConnected?: boolean };
if (emulatorHost && typeof window !== 'undefined' && !globalForEmulator.__fcsEmulatorConnected) {
  globalForEmulator.__fcsEmulatorConnected = true;
  connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, emulatorHost, 8080);
}

export { app, auth, db };
