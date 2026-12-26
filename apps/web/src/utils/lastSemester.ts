import { getFromLocalStorage, setToLocalStorage } from "./localStorage";

/**
 * The semester each account last opened in this browser. The uid is in the key, so students who
 * share a browser don't change each other's. Logging out forgets it (`lib/deviceData.ts`).
 */
const keyFor = (uid: string) => `lastSemester:${uid}`;

export const getLastSemesterId = (uid: string): string | null =>
  getFromLocalStorage<string | null>(keyFor(uid), null);

export const rememberSemester = (uid: string, semesterId: string): void =>
  setToLocalStorage(keyFor(uid), semesterId);
