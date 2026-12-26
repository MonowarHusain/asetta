import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDeviceData, leavePage, setPathAfterSignOut } from "./deviceData";

interface FakeDeleteRequest {
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
  onblocked: (() => void) | null;
}

const makeStorage = (entries: Record<string, string> = {}) => {
  const store = new Map<string, string>(Object.entries(entries));
  const localStorage = {
    get length() {
      return store.size;
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  return { store, localStorage };
};

const makeIndexedDb = (
  names: string[] | null,
  onDelete?: (name: string, request: FakeDeleteRequest) => void,
) => {
  const deleted: string[] = [];
  const deleteDatabase = vi.fn((name: string) => {
    deleted.push(name);
    const request: FakeDeleteRequest = { onsuccess: null, onerror: null, onblocked: null };
    if (onDelete) {
      onDelete(name, request);
    } else {
      queueMicrotask(() => request.onsuccess?.());
    }
    return request;
  });
  const indexedDB =
    names === null
      ? { deleteDatabase }
      : {
          databases: vi.fn().mockResolvedValue(names.map((name) => ({ name }))),
          deleteDatabase,
        };
  return { indexedDB, deleted, deleteDatabase };
};

afterEach(() => {
  setPathAfterSignOut("/login");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("clearDeviceData", () => {
  it("deletes every firestore/ database and leaves the others", async () => {
    const { indexedDB, deleted } = makeIndexedDb([
      "firestore/[DEFAULT]/asetta-prod/main",
      "firestore/[DEFAULT]/asetta-dev/main",
      "firebaseLocalStorageDb",
      "firebase-heartbeat-database",
    ]);
    const { localStorage } = makeStorage();
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("localStorage", localStorage);

    await clearDeviceData();

    expect(deleted).toEqual([
      "firestore/[DEFAULT]/asetta-prod/main",
      "firestore/[DEFAULT]/asetta-dev/main",
    ]);
  });

  it("falls back to the project's name when databases is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "asetta-test");
    const { indexedDB, deleted } = makeIndexedDb(null);
    const { localStorage } = makeStorage();
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("localStorage", localStorage);

    await clearDeviceData();

    expect(deleted).toEqual(["firestore/[DEFAULT]/asetta-test/main"]);
  });

  it("removes firestore_ and lastSemester: keys and keeps browser settings", async () => {
    const { indexedDB } = makeIndexedDb([]);
    const { store, localStorage } = makeStorage({
      firestore_clients_u1: "1",
      firestore_sequence_number: "2",
      "lastSemester:u1": '"fall"',
      "lastSemester:u2": '"winter"',
      theme: "dark",
      accent: "teal",
      sidebarCollapsed: "true",
      sidebarCoursesOpen: "false",
      assessmentFilter: '"not_submitted"',
      assessmentSort: '"dueDate"',
    });
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("localStorage", localStorage);

    await clearDeviceData();

    expect(Object.fromEntries(store)).toEqual({
      theme: "dark",
      accent: "teal",
      sidebarCollapsed: "true",
      sidebarCoursesOpen: "false",
      assessmentFilter: '"not_submitted"',
      assessmentSort: '"dueDate"',
    });
  });

  it("removes localStorage keys only after the databases are gone", async () => {
    const events: string[] = [];
    let finishDelete = () => {};
    const { indexedDB } = makeIndexedDb(["firestore/[DEFAULT]/asetta/main"], (_name, request) => {
      events.push("delete-start");
      finishDelete = () => {
        events.push("delete-done");
        request.onsuccess?.();
      };
    });
    const { localStorage } = makeStorage({
      firestore_clients_u1: "1",
      "lastSemester:u1": '"fall"',
    });
    const originalRemove = localStorage.removeItem;
    localStorage.removeItem = (key: string) => {
      events.push(`remove:${key}`);
      originalRemove(key);
    };
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("localStorage", localStorage);

    const clearing = clearDeviceData();
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual(["delete-start"]);

    finishDelete();
    await clearing;

    expect(events).toEqual([
      "delete-start",
      "delete-done",
      "remove:firestore_clients_u1",
      "remove:lastSemester:u1",
    ]);
  });

  it("stops waiting after 3 seconds when a delete stays blocked", async () => {
    vi.useFakeTimers();
    const { indexedDB } = makeIndexedDb(["firestore/[DEFAULT]/asetta/main"], (_name, request) => {
      queueMicrotask(() => request.onblocked?.());
    });
    const { store, localStorage } = makeStorage({ "lastSemester:u1": '"fall"' });
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("localStorage", localStorage);

    let done = false;
    const clearing = clearDeviceData().then(() => {
      done = true;
    });

    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await clearing;
    expect(done).toBe(true);
    expect(store.has("lastSemester:u1")).toBe(false);
  });

  it("never rejects when storage throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("indexedDB", {
      databases: vi.fn().mockRejectedValue(new Error("blocked")),
      deleteDatabase: vi.fn(() => {
        throw new Error("blocked");
      }),
    });
    vi.stubGlobal("localStorage", {
      get length() {
        throw new Error("blocked");
      },
      key: () => null,
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "asetta-test");

    await expect(clearDeviceData()).resolves.toBeUndefined();
  });
});

describe("leavePage", () => {
  it("clears first, then goes to /login by default", async () => {
    const events: string[] = [];
    const { indexedDB } = makeIndexedDb(["firestore/[DEFAULT]/asetta/main"], (_name, request) => {
      events.push("delete-db");
      queueMicrotask(() => request.onsuccess?.());
    });
    const { localStorage } = makeStorage({ "lastSemester:u1": '"fall"' });
    const replace = vi.fn((path: string) => {
      events.push(`replace:${path}`);
    });
    const reload = vi.fn();
    let onPageShow: (event: { persisted: boolean }) => void = () => {};
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("localStorage", localStorage);
    vi.stubGlobal("window", {
      addEventListener: vi.fn((type: string, listener: (event: { persisted: boolean }) => void) => {
        if (type === "pageshow") onPageShow = listener;
      }),
      location: { replace, reload },
    });

    await leavePage(true);

    expect(events).toEqual(["delete-db", "replace:/login"]);
    expect(localStorage.getItem("lastSemester:u1")).toBeNull();
    onPageShow({ persisted: false });
    expect(reload).not.toHaveBeenCalled();
    onPageShow({ persisted: true });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("goes to the configured path and skips clearing when clear is false", async () => {
    const { indexedDB, deleteDatabase } = makeIndexedDb(["firestore/[DEFAULT]/asetta/main"]);
    const { localStorage } = makeStorage({ "lastSemester:u1": '"fall"' });
    const replace = vi.fn();
    vi.stubGlobal("indexedDB", indexedDB);
    vi.stubGlobal("localStorage", localStorage);
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      location: { replace, reload: vi.fn() },
    });

    setPathAfterSignOut("/");
    await leavePage(false);

    expect(deleteDatabase).not.toHaveBeenCalled();
    expect(localStorage.getItem("lastSemester:u1")).toBe('"fall"');
    expect(replace).toHaveBeenCalledWith("/");
  });
});
