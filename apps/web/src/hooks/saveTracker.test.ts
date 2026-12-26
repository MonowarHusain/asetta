import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentData } from "firebase/firestore";
import { OUT_OF_REACH_MS } from "./connection";
import {
  createSaveTracker,
  type SaveState,
  type TrackerDeps,
  type WaitingDoc,
} from "./saveTracker";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeTracker(overrides: Partial<TrackerDeps> = {}) {
  let online = true;
  let pending = false;
  const states: SaveState[] = [];
  const hasPending = vi.fn(async () => pending);
  const readWaiting = vi.fn<() => Promise<WaitingDoc[]>>(async () => []);
  const readSaved = vi.fn<(path: string) => Promise<DocumentData | undefined>>(
    async () => undefined,
  );
  const whenOutOfReach = vi.fn((signal: AbortSignal) => {
    if (signal.aborted) return new Promise<void>(() => {});
    if (!online) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, OUT_OF_REACH_MS);
      const onAbort = () => {
        clearTimeout(timer);
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
  });

  const tracker = createSaveTracker({
    isOnline: () => online,
    whenOutOfReach,
    hasPending,
    readWaiting,
    readSaved,
    onChange: (state) => states.push(state),
    ...overrides,
  });

  return {
    tracker,
    states,
    hasPending,
    readWaiting,
    readSaved,
    whenOutOfReach,
    setOnline: (value: boolean) => {
      online = value;
    },
    setPending: (value: boolean) => {
      pending = value;
    },
    lastState: () => states[states.length - 1],
  };
}

describe("createSaveTracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 10, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("never sets isWaiting for a save that is answered in time", async () => {
    const { tracker, states, setPending } = makeTracker();
    const write = deferred();
    setPending(true);

    const tracked = tracker.track(write.promise);
    await vi.advanceTimersByTimeAsync(OUT_OF_REACH_MS - 1000);
    expect(states).toEqual([]);

    setPending(false);
    write.resolve();
    await tracked;
    await Promise.resolve();

    expect(states).toEqual([]);
    tracker.stop();
  });

  it("sets isWaiting at once offline, and only after 10 seconds online", async () => {
    const offlineCtx = makeTracker();
    offlineCtx.setOnline(false);
    offlineCtx.setPending(true);

    await offlineCtx.tracker.check();
    expect(offlineCtx.lastState()).toEqual({ isWaiting: true, refused: [] });
    offlineCtx.tracker.stop();

    const onlineCtx = makeTracker();
    onlineCtx.setOnline(true);
    onlineCtx.setPending(true);

    await onlineCtx.tracker.check();
    expect(onlineCtx.states).toEqual([]);

    await vi.advanceTimersByTimeAsync(OUT_OF_REACH_MS - 1000);
    expect(onlineCtx.states).toEqual([]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(onlineCtx.lastState()).toEqual({ isWaiting: true, refused: [] });
    onlineCtx.tracker.stop();
  });

  it("keeps isWaiting set on reconnect until nothing is pending", async () => {
    const { tracker, states, setOnline, setPending, lastState } = makeTracker();
    setOnline(false);
    setPending(true);

    await tracker.check();
    expect(lastState()).toEqual({ isWaiting: true, refused: [] });

    setOnline(true);
    await tracker.check();
    expect(lastState()).toEqual({ isWaiting: true, refused: [] });

    setPending(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(lastState()).toEqual({ isWaiting: false, refused: [] });
    expect(states).toEqual([
      { isWaiting: true, refused: [] },
      { isWaiting: false, refused: [] },
    ]);
    tracker.stop();
  });

  it("settle resolves saved online, waiting offline only after the label read, and rejects when the write can't be stored", async () => {
    const onlineCtx = makeTracker();
    const readLabelOnline = vi.fn(async () => "Midterm");
    await expect(onlineCtx.tracker.settle(Promise.resolve(), readLabelOnline)).resolves.toBe(
      "saved",
    );
    expect(readLabelOnline).not.toHaveBeenCalled();
    onlineCtx.tracker.stop();

    const offlineCtx = makeTracker();
    offlineCtx.setOnline(false);
    offlineCtx.setPending(true);
    const pendingWrite = deferred();
    const labelRead = deferred<string | null>();
    let outcome: string | null = null;

    const settled = offlineCtx.tracker
      .settle(pendingWrite.promise, () => labelRead.promise)
      .then((value) => {
        outcome = value;
      });

    await Promise.resolve();
    await Promise.resolve();
    expect(outcome).toBeNull();

    labelRead.resolve("Midterm");
    await settled;
    expect(outcome).toBe("waiting");
    offlineCtx.tracker.stop();

    const failCtx = makeTracker();
    failCtx.setOnline(false);
    const storageError = new Error("Failed to persist write");
    const slowLabel = deferred<string | null>();
    await expect(
      failCtx.tracker.settle(Promise.reject(storageError), () => slowLabel.promise),
    ).rejects.toBe(storageError);
    expect(failCtx.states).toEqual([]);
    failCtx.tracker.stop();
  });

  it("settle rejects a refusal that comes before it resolved, and reports nothing", async () => {
    const { tracker, states } = makeTracker();
    const refusal = new Error("permission-denied");
    const write = deferred();

    const settled = tracker.settle(write.promise, async () => "Midterm");
    write.reject(refusal);

    await expect(settled).rejects.toBe(refusal);
    await Promise.resolve();
    expect(states).toEqual([]);
    tracker.stop();
  });

  it("reports a refusal after waiting with its label, once", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { tracker, states, setOnline, setPending, readWaiting } = makeTracker();
    setOnline(false);
    setPending(true);
    const write = deferred();

    await expect(tracker.settle(write.promise, async () => "Midterm")).resolves.toBe("waiting");

    setPending(false);
    write.reject(new Error("permission-denied"));
    await Promise.resolve();
    await Promise.resolve();

    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(readWaiting).not.toHaveBeenCalled();
    expect(states[states.length - 1]).toEqual({ isWaiting: false, refused: ["Midterm"] });

    tracker.dismissRefused();
    expect(states[states.length - 1]).toEqual({ isWaiting: false, refused: [] });
    tracker.stop();
  });

  it("compares docs left from an earlier visit once nothing is pending, and reports only refused ones", async () => {
    const { tracker, setPending, readWaiting, readSaved, lastState } = makeTracker();
    const t1 = new Date(2026, 9, 10, 11, 0, 0);
    const t2 = new Date(2026, 9, 10, 11, 5, 0);

    readWaiting.mockResolvedValueOnce([
      {
        path: "users/u1/semesters/s1/assessments/a1",
        label: "Midterm",
        expected: { status: "Submitted", updatedAt: t2 },
      },
      {
        path: "users/u1/semesters/s1/assessments/a2",
        label: "Lab 1",
        expected: { status: "Submitted", updatedAt: t2 },
      },
    ]);
    readSaved.mockImplementation(async (path) => {
      if (path.endsWith("/a1")) return { status: "Not started", updatedAt: t1 };
      return { status: "Submitted", updatedAt: t2 };
    });

    setPending(true);
    await tracker.check();
    expect(readWaiting).toHaveBeenCalledTimes(1);

    setPending(false);
    await tracker.check();
    expect(lastState()).toEqual({ isWaiting: false, refused: ["Midterm"] });
    tracker.stop();
  });

  it("tries a failed comparison again on the next check", async () => {
    const { tracker, setPending, readWaiting, readSaved, lastState } = makeTracker();
    const t1 = new Date(2026, 9, 10, 11, 0, 0);
    const t2 = new Date(2026, 9, 10, 11, 5, 0);

    readWaiting.mockResolvedValueOnce([
      {
        path: "users/u1/semesters/s1/assessments/a1",
        label: "Midterm",
        expected: { status: "Submitted", updatedAt: t2 },
      },
    ]);
    readSaved
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({ status: "Not started", updatedAt: t1 });

    setPending(true);
    await tracker.check();

    setPending(false);
    await tracker.check();
    expect(lastState()).toBeUndefined();

    await tracker.check();
    expect(lastState()).toEqual({ isWaiting: false, refused: ["Midterm"] });
    tracker.stop();
  });

  it("compares the last value a leftover had, not the first one read", async () => {
    const { tracker, states, setOnline, setPending, readWaiting, readSaved } = makeTracker();
    const path = "users/u1/semesters/s1/coursePreferences/CIS%202750";
    const leftover = (color: string) => [{ path, label: "CIS 2750", expected: { color } }];
    readWaiting.mockResolvedValueOnce(leftover("#111111")).mockResolvedValue(leftover("#222222"));
    readSaved.mockResolvedValue({ color: "#222222" });

    setOnline(false);
    setPending(true);
    await tracker.check();
    // Changed again here, so this page has a write of its own by then
    const write = deferred();
    const tracked = tracker.track(write.promise);
    await tracker.check();

    setOnline(true);
    setPending(false);
    write.resolve();
    await tracked;
    await tracker.check();
    expect(readSaved).toHaveBeenCalled();
    expect(states).toEqual([
      { isWaiting: true, refused: [] },
      { isWaiting: false, refused: [] },
    ]);
    tracker.stop();
  });

  it("reports a refused leftover before the waiting ends", async () => {
    const { tracker, states, setOnline, setPending, readWaiting } = makeTracker();
    readWaiting.mockResolvedValue([
      { path: "users/u1/semesters/s1", label: "Fall 2026", expected: { name: "Fall 2026" } },
    ]);
    setOnline(false);
    setPending(true);
    await tracker.check();

    setOnline(true);
    setPending(false);
    await tracker.check();
    expect(states).toEqual([
      { isWaiting: true, refused: [] },
      { isWaiting: true, refused: ["Fall 2026"] },
      { isWaiting: false, refused: ["Fall 2026"] },
    ]);
    tracker.stop();
  });

  it("does not read leftovers while this page has an unanswered write of its own", async () => {
    const { tracker, setPending, readWaiting } = makeTracker();
    const write = deferred();
    setPending(true);

    const tracked = tracker.track(write.promise);
    await tracker.check();
    expect(readWaiting).not.toHaveBeenCalled();

    setPending(false);
    write.resolve();
    await tracked;
    tracker.stop();
  });

  it("hasUnsaved is false with nothing pending, true at once offline, and true after its limit online", async () => {
    const { tracker, setOnline, setPending } = makeTracker();

    setPending(false);
    await expect(tracker.hasUnsaved(3000)).resolves.toBe(false);

    setPending(true);
    setOnline(false);
    await expect(tracker.hasUnsaved(3000)).resolves.toBe(true);

    setOnline(true);
    let result: boolean | null = null;
    const waiting = tracker.hasUnsaved(600).then((value) => {
      result = value;
    });

    await vi.advanceTimersByTimeAsync(400);
    expect(result).toBeNull();

    await vi.advanceTimersByTimeAsync(200);
    await waiting;
    expect(result).toBe(true);

    tracker.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves no timers running after stop", async () => {
    const { tracker, setPending } = makeTracker();
    setPending(true);
    await tracker.check();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    tracker.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
