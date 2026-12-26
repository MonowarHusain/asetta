import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOut, type User } from "firebase/auth";
import {
  runTransaction,
  setDoc,
  type DocumentData,
  type DocumentSnapshot,
  type Transaction,
} from "firebase/firestore";
import { OUT_OF_REACH_MS } from "./connection";
import { listenToUserDoc } from "./userDocListener";

const { mockOnSnapshot } = vi.hoisted(() => ({ mockOnSnapshot: vi.fn() }));

vi.mock("firebase/auth", () => ({
  signOut: vi.fn(),
}));

vi.mock("../lib/firebase", () => ({
  auth: { kind: "mock-auth" },
}));

vi.mock("../lib/firestore", () => ({
  db: { kind: "mock-db" },
  getUserDocRef: vi.fn((uid: string) => ({ path: `users/${uid}` })),
}));

vi.mock("firebase/firestore", () => ({
  onSnapshot: mockOnSnapshot,
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => "SERVER_TIMESTAMP"),
  setDoc: vi.fn(),
}));

const makeUser = (overrides: Partial<User> = {}): User =>
  ({
    uid: "u1",
    displayName: "Sam",
    email: "sam@example.test",
    getIdToken: vi.fn().mockResolvedValue("token-123"),
    ...overrides,
  }) as unknown as User;

const makeSnapshot = (data: DocumentData | undefined, fromCache: boolean): DocumentSnapshot =>
  ({
    ref: { path: "users/u1" },
    exists: () => data !== undefined,
    data: () => data,
    metadata: { fromCache },
  }) as unknown as DocumentSnapshot;

describe("listenToUserDoc", () => {
  const NOW = new Date(2026, 8, 1, 10, 0);
  let emitSnapshot: (snapshot: DocumentSnapshot) => void;
  let unsubscribeSpy: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();

    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    vi.mocked(signOut).mockResolvedValue(undefined);
    vi.mocked(setDoc).mockResolvedValue(undefined);
    unsubscribeSpy = vi.fn();
    mockOnSnapshot.mockImplementation(
      (_ref: unknown, _options: unknown, onNext: (snapshot: DocumentSnapshot) => void) => {
        emitSnapshot = onNext;
        return unsubscribeSpy;
      },
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("holds an unfinished cached doc until the server answers or is out of reach", async () => {
    const onUpdate = vi.fn();
    const stop = listenToUserDoc(makeUser(), onUpdate);

    emitSnapshot(makeSnapshot({ hasCompletedOnboarding: false }, true));
    expect(onUpdate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(OUT_OF_REACH_MS);
    expect(onUpdate).toHaveBeenCalledWith({ data: undefined, error: "offline" });

    const serverData = { hasCompletedOnboarding: true, displayName: "Sam" };
    emitSnapshot(makeSnapshot(serverData, false));
    expect(onUpdate).toHaveBeenLastCalledWith({ data: serverData, error: null });

    stop();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
  });

  it("reports a finished cached doc at once and writes nothing", () => {
    const onUpdate = vi.fn();
    const stop = listenToUserDoc(makeUser(), onUpdate);

    const cached = { hasCompletedOnboarding: true, displayName: "Sam" };
    emitSnapshot(makeSnapshot(cached, true));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({ data: cached, error: null });
    expect(runTransaction).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();

    stop();
  });

  it("signs out and creates nothing when the cache had a doc that the server no longer has", () => {
    const onUpdate = vi.fn();
    const stop = listenToUserDoc(makeUser(), onUpdate);

    emitSnapshot(makeSnapshot({ hasCompletedOnboarding: true }, true));
    emitSnapshot(makeSnapshot(undefined, false));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(runTransaction).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();

    stop();
  });

  it("does not treat a refused create as a deleted account", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(runTransaction).mockRejectedValueOnce({ code: "permission-denied" });
    const onUpdate = vi.fn();
    const stop = listenToUserDoc(makeUser(), onUpdate);

    emitSnapshot(makeSnapshot(undefined, false));
    await Promise.resolve();
    await Promise.resolve();

    expect(onUpdate).toHaveBeenLastCalledWith({ data: undefined, error: "failed" });
    emitSnapshot(makeSnapshot(undefined, false));
    expect(signOut).not.toHaveBeenCalled();

    stop();
  });

  it("keeps a doc created on another device and requests no welcome email", async () => {
    const txSet = vi.fn();
    vi.mocked(runTransaction).mockImplementationOnce(async (_db, updateFunction) => {
      const tx = {
        get: vi.fn().mockResolvedValue({ exists: () => true }),
        set: txSet,
      } as unknown as Transaction;
      return updateFunction(tx);
    });

    const onUpdate = vi.fn();
    const stop = listenToUserDoc(makeUser(), onUpdate);

    emitSnapshot(makeSnapshot(undefined, false));
    await Promise.resolve();
    await Promise.resolve();

    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(txSet).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    stop();
  });
});
