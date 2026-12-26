const DELETE_LIMIT_MS = 3000;

let pathAfterSignOut = "/login";

/** Where the page goes when the session ends. Deleting the account sets "/". */
export const setPathAfterSignOut = (path: string): void => {
  pathAfterSignOut = path;
};

async function firestoreDatabaseNames(): Promise<string[]> {
  if (typeof indexedDB === "undefined") return [];
  if (typeof indexedDB.databases === "function") {
    try {
      const databases = await indexedDB.databases();
      return databases
        .map((database) => database.name)
        .filter((name): name is string => Boolean(name?.startsWith("firestore/")));
    } catch {
      // Fall back to the project's default database name when databases() is blocked or throws
    }
  }
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  return projectId ? [`firestore/[DEFAULT]/${projectId}/main`] : [];
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    } catch (error) {
      console.error("Could not delete IndexedDB database:", error);
      resolve();
    }
  });
}

async function deleteDatabases(names: readonly string[]): Promise<void> {
  if (names.length === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, DELETE_LIMIT_MS);
  });
  try {
    await Promise.race([Promise.all(names.map(deleteDatabase)), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function clearAccountStorageKeys(): void {
  if (typeof localStorage === "undefined") return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith("firestore_") || key.startsWith("lastSemester:"))) {
      keysToRemove.push(key);
    }
  }
  for (const key of keysToRemove) {
    localStorage.removeItem(key);
  }
}

/**
 * Removes what this browser holds of an account: any Firestore databases and bookkeeping keys,
 * and the semester last opened. Theme, color, sidebar and table settings stay: they are this
 * browser's.
 */
export async function clearDeviceData(): Promise<void> {
  try {
    const names = await firestoreDatabaseNames();
    await deleteDatabases(names);
  } catch (error) {
    console.error("Could not clear IndexedDB data:", error);
  }

  // After the database deletes finish, because the SDK writes bookkeeping keys while closing
  try {
    clearAccountStorageKeys();
  } catch (error) {
    console.error("Could not clear browser storage:", error);
  }
}

/**
 * Ends the session on this page: clears the device when asked, then loads the next page in full,
 * because Firestore can't start again in a page whose database was deleted.
 */
export async function leavePage(clear: boolean): Promise<void> {
  if (typeof window === "undefined") return;
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
  if (clear) {
    await clearDeviceData();
  }
  window.location.replace(pathAfterSignOut);
}
