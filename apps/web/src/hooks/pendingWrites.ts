import { useEffect, useSyncExternalStore } from "react";
import {
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromCache,
  getDocFromServer,
  getDocsFromCache,
  waitForPendingWrites,
  type DocumentData,
  type DocumentReference,
} from "firebase/firestore";
import { getAssessmentsRef, getCoursePreferencesRef, getSemestersRef } from "../lib/firebaseUtils";
import { db, getUserDocRef } from "../lib/firestore";
import { changeLabel } from "../utils/refusedWrites";
import { whenOutOfReach } from "./connection";
import {
  createSaveTracker,
  type SaveState,
  type WaitingDoc,
  type WriteOutcome,
} from "./saveTracker";

const UNSAVED_WAIT_MS = 3000;
const NO_ANSWER_MS = 5000;
const INITIAL_STATE: SaveState = { isWaiting: false, refused: [] };

let currentUid: string | null = null;
let state: SaveState = INITIAL_STATE;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => state;
const getServerSnapshot = () => INITIAL_STATE;

async function hasPending(): Promise<boolean> {
  if (!currentUid) return false;
  let resolved = false;
  waitForPendingWrites(db).then(
    () => {
      resolved = true;
    },
    () => {},
  );
  // Both calls share Firestore's queue, so reaching this cache read proves whether
  // waitForPendingWrites had anything ahead of it
  try {
    await getDocFromCache(getUserDocRef(currentUid));
  } catch {
    // A miss still means the queue has reached this read
  }
  return !resolved;
}

async function readWaiting(): Promise<WaitingDoc[]> {
  const uid = currentUid;
  if (!uid) return [];
  const waiting: WaitingDoc[] = [];

  const pushIfPending = (snap: {
    exists: () => boolean;
    metadata: { hasPendingWrites: boolean };
    ref: DocumentReference;
    data: (options?: {
      serverTimestamps?: "estimate" | "previous" | "none";
    }) => DocumentData | undefined;
  }) => {
    if (!snap.exists() || !snap.metadata.hasPendingWrites) return;
    const expected = snap.data({ serverTimestamps: "estimate" });
    if (!expected) return;
    const path = snap.ref.path;
    waiting.push({ path, label: changeLabel(path, expected), expected });
  };

  try {
    const userSnap = await getDocFromCache(getUserDocRef(uid));
    pushIfPending(userSnap);
  } catch {
    // User doc may not be in the cache
  }

  let semesterIds: string[] = [];
  try {
    const semestersSnap = await getDocsFromCache(getSemestersRef(uid));
    semesterIds = semestersSnap.docs.map((docSnap) => docSnap.id);
    for (const docSnap of semestersSnap.docs) {
      pushIfPending(docSnap);
    }
  } catch {
    return waiting;
  }

  await Promise.all(
    semesterIds.map(async (semesterId) => {
      const [assessments, preferences] = await Promise.all([
        getDocsFromCache(getAssessmentsRef(uid, semesterId)).catch(() => null),
        getDocsFromCache(getCoursePreferencesRef(uid, semesterId)).catch(() => null),
      ]);
      if (assessments) {
        for (const docSnap of assessments.docs) pushIfPending(docSnap);
      }
      if (preferences) {
        for (const docSnap of preferences.docs) pushIfPending(docSnap);
      }
    }),
  );

  return waiting;
}

async function readSaved(path: string): Promise<DocumentData | undefined> {
  const snap = await getDocFromServer(doc(db, path));
  return snap.exists() ? snap.data() : undefined;
}

async function readDocLabel(ref: DocumentReference): Promise<string | null> {
  try {
    const snap = await getDocFromCache(ref);
    return changeLabel(ref.path, snap.exists() ? snap.data() : undefined);
  } catch {
    return changeLabel(ref.path, undefined);
  }
}

const tracker = createSaveTracker({
  isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine !== false),
  whenOutOfReach,
  hasPending,
  readWaiting,
  readSaved,
  onChange: (next) => {
    state = next;
    for (const listener of listeners) listener();
  },
});

/**
 * Notes the changes an earlier visit left on this device. Runs before anything else uses Firestore
 * in a session: it sends them as soon as it starts, and one refused before it was noted would be
 * undone without a word. The network waits only when there are some, for the time of a cache read.
 */
export async function noteLeftovers(uid: string): Promise<void> {
  currentUid = uid;
  try {
    if (!(await hasPending())) return;
    await disableNetwork(db);
    try {
      await tracker.check();
    } finally {
      await enableNetwork(db);
    }
  } catch (error) {
    console.error("Could not read the changes left on this device:", error);
  }
}

export function settle(
  write: Promise<void>,
  what: DocumentReference | string,
): Promise<WriteOutcome> {
  if (typeof what === "string") {
    const uid = currentUid;
    return tracker.settle(write, async () => {
      if (uid) {
        try {
          await getDocFromCache(getUserDocRef(uid));
        } catch {
          // A miss still means the queue has reached this read
        }
      }
      return what;
    });
  }
  return tracker.settle(write, () => readDocLabel(what));
}

export function track<T>(write: Promise<T>): Promise<T> {
  return tracker.track(write);
}

export async function reportRefusedChange(ref: DocumentReference): Promise<void> {
  const label = await readDocLabel(ref);
  tracker.reportRefused(label);
}

export function dismissRefused(): void {
  tracker.dismissRefused();
}

/** Counts no answer as unsaved: if Firestore's queue ever stops, logging out must still work. */
export function hasUnsavedChanges(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(true), NO_ANSWER_MS);
    tracker
      .hasUnsaved(UNSAVED_WAIT_MS)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

/** Watches for changes the server doesn't have yet, while mounted. */
export function useSaveState(uid: string | null): SaveState {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    currentUid = uid;
    if (!uid) return;
    void tracker.check();

    const onConnection = () => {
      void tracker.check();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void tracker.check();
    };

    window.addEventListener("online", onConnection);
    window.addEventListener("offline", onConnection);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", onConnection);
      window.removeEventListener("offline", onConnection);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [uid]);

  return uid ? snapshot : INITIAL_STATE;
}
