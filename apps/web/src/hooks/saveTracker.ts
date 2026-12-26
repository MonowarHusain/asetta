import type { DocumentData } from "firebase/firestore";
import { wasRefused } from "../utils/refusedWrites";
import { OUT_OF_REACH_MS } from "./connection";

const RECHECK_MS = 1000;
const UNSAVED_POLL_MS = 200;

export type WriteOutcome = "saved" | "waiting";

export interface SaveState {
  isWaiting: boolean;
  /** One entry per refused change nobody has been told about; null when it has no name. */
  refused: readonly (string | null)[];
}

export interface WaitingDoc {
  path: string;
  label: string | null;
  expected: DocumentData;
}

export interface TrackerDeps {
  isOnline: () => boolean;
  whenOutOfReach: (signal: AbortSignal) => Promise<void>;
  hasPending: () => Promise<boolean>;
  readWaiting: () => Promise<WaitingDoc[]>;
  readSaved: (path: string) => Promise<DocumentData | undefined>;
  onChange: (state: SaveState) => void;
}

export function createSaveTracker(deps: TrackerDeps): {
  check: () => Promise<void>;
  track: <T>(write: Promise<T>) => Promise<T>;
  settle: (write: Promise<void>, readLabel: () => Promise<string | null>) => Promise<WriteOutcome>;
  reportRefused: (label: string | null) => void;
  dismissRefused: () => void;
  hasUnsaved: (waitMs: number) => Promise<boolean>;
  stop: () => void;
} {
  let stopped = false;
  let isWaiting = false;
  let refused: (string | null)[] = [];
  let pendingSince: number | null = null;
  let activeWrites = 0;
  /** Changes from an earlier visit or another tab, by path, each with the last value it had. */
  const leftovers = new Map<string, WaitingDoc>();
  let currentCheck: Promise<void> | null = null;
  let checkAgain = false;
  let recheckTimer: ReturnType<typeof setTimeout> | null = null;
  const activeControllers = new Set<AbortController>();
  const unsavedWaits = new Set<{ timer: ReturnType<typeof setTimeout>; resolve: () => void }>();

  const publish = () => {
    if (stopped) return;
    deps.onChange({ isWaiting, refused: [...refused] });
  };

  const clearRecheckTimer = () => {
    if (recheckTimer !== null) {
      clearTimeout(recheckTimer);
      recheckTimer = null;
    }
  };

  const scheduleRecheck = () => {
    if (stopped || recheckTimer !== null) return;
    recheckTimer = setTimeout(() => {
      recheckTimer = null;
      if (!stopped) void check();
    }, RECHECK_MS);
  };

  const reportRefused = (label: string | null) => {
    if (stopped) return;
    refused = [...refused, label];
    publish();
  };

  const dismissRefused = () => {
    if (stopped || refused.length === 0) return;
    refused = [];
    publish();
  };

  const runCheck = async (): Promise<void> => {
    if (stopped) return;
    clearRecheckTimer();

    let pending: boolean;
    try {
      pending = await deps.hasPending();
    } catch {
      return;
    }
    if (stopped) return;

    if (pending) {
      const now = Date.now();
      if (pendingSince === null) pendingSince = now;
      const online = deps.isOnline();
      if (!isWaiting && (!online || now - pendingSince >= OUT_OF_REACH_MS)) {
        isWaiting = true;
        publish();
      }
      if (activeWrites === 0 || leftovers.size > 0) {
        try {
          for (const waitingDoc of await deps.readWaiting()) {
            // A doc already kept can change again before it is sent; comparing the older value
            // would call that a refusal. This page's own writes report their own.
            if (activeWrites === 0 || leftovers.has(waitingDoc.path)) {
              leftovers.set(waitingDoc.path, waitingDoc);
            }
          }
        } catch {
          // Try again on a later check if reading the cache failed
        }
        if (stopped) return;
      }
      if (deps.isOnline()) {
        scheduleRecheck();
      }
      return;
    }

    pendingSince = null;
    // Before the waiting ends, or a screen reader hears that everything is saved and then that
    // something isn't
    for (const waitingDoc of [...leftovers.values()]) {
      try {
        const saved = await deps.readSaved(waitingDoc.path);
        if (stopped) return;
        leftovers.delete(waitingDoc.path);
        if (wasRefused(waitingDoc.expected, saved)) reportRefused(waitingDoc.label);
      } catch {
        // Kept, and compared on the next check
      }
      if (stopped) return;
    }
    if (isWaiting) {
      isWaiting = false;
      publish();
    }
  };

  const check = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (currentCheck) {
      checkAgain = true;
      return currentCheck;
    }
    currentCheck = (async () => {
      try {
        do {
          checkAgain = false;
          await runCheck();
        } while (checkAgain && !stopped);
      } finally {
        currentCheck = null;
      }
    })();
    return currentCheck;
  };

  const track = <T>(write: Promise<T>): Promise<T> => {
    activeWrites += 1;
    void check();
    const done = () => {
      activeWrites = Math.max(0, activeWrites - 1);
      void check();
    };
    write.then(done, done);
    return write;
  };

  const settle = async (
    write: Promise<void>,
    readLabel: () => Promise<string | null>,
  ): Promise<WriteOutcome> => {
    const tracked = track(write);
    const controller = new AbortController();
    activeControllers.add(controller);

    const outOfReach = isWaiting ? Promise.resolve() : deps.whenOutOfReach(controller.signal);
    const safeReadLabel = (): Promise<string | null> =>
      Promise.resolve()
        .then(readLabel)
        .catch(() => null);

    type RaceResult = { kind: "saved" } | { kind: "waiting"; label: string | null };
    const writeResult: Promise<RaceResult> = tracked.then(() => ({ kind: "saved" }));
    // Race the write itself against outOfReach.then(readLabel), so a write that can't be stored
    // rejects first, and "waiting" is returned only once the cache read proves it is on the device
    const waitingResult: Promise<RaceResult> = outOfReach
      .then(safeReadLabel)
      .then((label) => ({ kind: "waiting", label }));

    try {
      const result = await Promise.race([writeResult, waitingResult]);
      if (result.kind === "waiting") {
        tracked.catch((error) => {
          console.error("Saved change was refused:", error);
          reportRefused(result.label);
        });
        void check();
        return "waiting";
      }
      return "saved";
    } finally {
      controller.abort();
      activeControllers.delete(controller);
    }
  };

  const hasUnsaved = async (waitMs: number): Promise<boolean> => {
    if (stopped) return false;
    if (!(await deps.hasPending())) return false;
    if (stopped) return false;
    if (!deps.isOnline() || isWaiting) return true;
    if (waitMs <= 0) return true;

    const deadline = Date.now() + waitMs;
    while (!stopped) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return true;
      const delay = Math.min(UNSAVED_POLL_MS, remaining);
      await new Promise<void>((resolve) => {
        const entry = {
          timer: setTimeout(() => {
            unsavedWaits.delete(entry);
            resolve();
          }, delay),
          resolve,
        };
        unsavedWaits.add(entry);
      });
      if (stopped) return false;
      if (!(await deps.hasPending())) return false;
      if (!deps.isOnline() || isWaiting) return true;
    }
    return false;
  };

  const stop = () => {
    stopped = true;
    clearRecheckTimer();
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
    for (const entry of unsavedWaits) {
      clearTimeout(entry.timer);
      entry.resolve();
    }
    unsavedWaits.clear();
  };

  return {
    check,
    track,
    settle,
    reportRefused,
    dismissRefused,
    hasUnsaved,
    stop,
  };
}
