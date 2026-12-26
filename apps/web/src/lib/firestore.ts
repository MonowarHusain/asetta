import {
  doc,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type DocumentReference,
  type FirestoreSettings,
} from "firebase/firestore";
import { app } from "./firebase";

// Kept apart from lib/firebase.ts so Firestore loads only with the pages and chunks that read
// account data; nothing in _app's import graph may import it.
//
// Only `npm run dev:local` sets the emulator host, and the NODE_ENV check drops it from every build.
const emulatorHost =
  process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST;

const isBrowser = typeof window !== "undefined";

// Firestore checks localStorage with no guard: where the browser blocks it, the persistent cache
// would break every read instead of falling back to memory
function canKeepData(): boolean {
  try {
    return window.localStorage !== null;
  } catch {
    return false;
  }
}

const settings: FirestoreSettings = {
  ...(emulatorHost ? { host: emulatorHost, ssl: false } : {}),
  ...(isBrowser && canKeepData()
    ? { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }
    : {}),
};

try {
  initializeFirestore(app, settings);
} catch {
  // A hot reload runs this again with a new cache object, which Firestore refuses; the first
  // instance is still open, and getFirestore returns it
}

// Not the value above: getFirestore also connects a production build to the emulators (docs/ops.md)
export const db = getFirestore(app);

export const getUserDocRef = (userId: string): DocumentReference => doc(db, "users", userId);
