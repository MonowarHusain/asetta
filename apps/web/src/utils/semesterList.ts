import type { TabType } from "../contexts/TabContext";
import { semesterToOpen, type SemesterSortFields } from "./semesterOrder";

interface SemesterListRead {
  empty: boolean;
  fromCache: boolean;
  /** The server has answered this listener at least once. */
  serverAnswered: boolean;
}

/**
 * Whether an empty list only means it couldn't be read. Offline, Firestore answers from its cache,
 * which is empty on a new page, so only the server can say there are no semesters.
 */
export const semestersUnread = ({ empty, fromCache, serverAnswered }: SemesterListRead): boolean =>
  empty && fromCache && !serverAnswered;

/** Where a new semester opens: still on Add for a student who was about to upload, else Overview. */
export const newSemesterPath = (semesterId: string, tab: TabType): string =>
  `/dashboard/${semesterId}/${tab === "add" ? "add" : "overview"}`;

/** Whether another semester has this name; case and the spaces around the new name don't count. */
export const isSemesterNameTaken = (
  semesters: readonly { id: string; name?: unknown }[],
  name: string,
  exceptId?: string,
): boolean => {
  const normalized = name.trim().toLowerCase();
  return semesters.some(
    (semester) =>
      semester.id !== exceptId &&
      typeof semester.name === "string" &&
      semester.name.toLowerCase() === normalized,
  );
};

/**
 * The semester to offer when the URL names one that isn't in the list, or null when the URL names
 * none, matches a semester, or the account has no semesters yet.
 */
export function missingSemesterFallback<T extends SemesterSortFields>(
  semesters: readonly T[],
  urlSemesterId: string | undefined,
  lastOpenedId: string | null,
): T | null {
  if (!urlSemesterId || semesters.length === 0) return null;
  if (semesters.some((semester) => semester.id === urlSemesterId)) return null;
  return semesterToOpen(semesters, lastOpenedId);
}
