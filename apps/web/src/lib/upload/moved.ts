import type { DocumentData } from "firebase/firestore";
import type { ExtractionResult, MovedAssessment, MovesAnswer } from "../../types/upload";
import { courseKey } from "../../utils/courseSuggestions";
import { formatDue } from "../../utils/dateUtils";
import { countOf } from "../../utils/text";
import { nameKey, type Comparable } from "./alreadyThere";
import {
  DEFAULT_DUE_TIME,
  parseDueDate,
  parseDueTime,
  type ExtractedAssessment,
} from "./normalize";

/** A saved assessment as the upload reads it. Stored fields may hold anything. */
export interface SemesterAssessment extends Comparable {
  id: string;
  dueTime?: unknown;
}

/** What saving one outline read, found and added. */
export interface SavedOutline {
  semester: SemesterAssessment[];
  found: ExtractedAssessment[];
  added: { id: string; assessment: ExtractedAssessment }[];
}

const storedDueTime = (dueTime: unknown): string => parseDueTime(dueTime) ?? DEFAULT_DUE_TIME;

/**
 * Added assessments that match a single saved assessment of the same name on another date, when
 * the request itself has no repeated names or conflicting dates for that assessment.
 */
export function movedAssessments(outlines: readonly SavedOutline[]): MovedAssessment[] {
  const own = new Set<string>();
  for (const outline of outlines) {
    for (const { id } of outline.added) own.add(id);
  }

  const before = new Map<string, SemesterAssessment>();
  for (const outline of outlines) {
    for (const doc of outline.semester) {
      if (!own.has(doc.id) && !before.has(doc.id)) before.set(doc.id, doc);
    }
  }

  const savedByName = new Map<string, SemesterAssessment[]>();
  for (const doc of before.values()) {
    const key = nameKey(doc);
    const list = savedByName.get(key);
    if (list) list.push(doc);
    else savedByName.set(key, [doc]);
  }

  const repeatedInOutline = new Set<string>();
  const foundDates = new Map<string, Set<string | null>>();
  for (const outline of outlines) {
    const seenInOutline = new Set<string>();
    for (const item of outline.found) {
      const key = nameKey(item);
      if (seenInOutline.has(key)) repeatedInOutline.add(key);
      else seenInOutline.add(key);

      const date = item.needsReview ? null : item.dueDate;
      const dates = foundDates.get(key);
      if (dates) dates.add(date);
      else foundDates.set(key, new Set([date]));
    }
  }

  const seenMoved = new Set<string>();
  const moves: MovedAssessment[] = [];
  for (const outline of outlines) {
    for (const { id: copyId, assessment } of outline.added) {
      if (assessment.needsReview) continue;
      const key = nameKey(assessment);
      if (seenMoved.has(key) || repeatedInOutline.has(key)) continue;

      const dates = foundDates.get(key);
      if (!dates || dates.size !== 1) continue;

      const savedMatches = savedByName.get(key);
      if (!savedMatches || savedMatches.length !== 1) continue;

      const saved = savedMatches[0];
      if (saved.needsReview) continue;
      const fromDate =
        typeof saved.dueDate === "string" && parseDueDate(saved.dueDate) === saved.dueDate
          ? saved.dueDate
          : null;
      if (!fromDate || fromDate === assessment.dueDate) continue;

      const fromTime = storedDueTime(saved.dueTime);
      // 23:59 in an outline can mean no time was given, so keep the saved time
      const toTime = assessment.dueTime === DEFAULT_DUE_TIME ? fromTime : assessment.dueTime;

      seenMoved.add(key);
      moves.push({
        id: saved.id,
        courseName: typeof saved.courseName === "string" ? saved.courseName : assessment.courseName,
        assignmentName:
          typeof saved.assignmentName === "string"
            ? saved.assignmentName
            : assessment.assignmentName,
        from: { dueDate: fromDate, dueTime: fromTime },
        to: { dueDate: assessment.dueDate, dueTime: toTime },
        copy: { id: copyId, weight: assessment.weight },
      });
    }
  }

  return moves.sort(
    (a, b) =>
      a.to.dueDate.localeCompare(b.to.dueDate) || a.assignmentName.localeCompare(b.assignmentName),
  );
}

const isTouchedCopy = (move: MovedAssessment, copy: DocumentData): boolean => {
  // The grade calculator saves mark, weight and status without updatedAt, so check each field
  if (copy.updatedAt != null) return true;
  if (copy.mark != null) return true;
  if (copy.notes) return true;
  if (copy.status !== "Not started") return true;
  if (copy.dueDate !== move.to.dueDate) return true;
  if (copy.weight !== move.copy.weight) return true;
  return false;
};

/** What the move transaction should do for one pair, given both live docs. */
export function moveStep(
  move: MovedAssessment,
  saved: DocumentData | undefined,
  copy: DocumentData | undefined,
): "write" | "done" | "changed" {
  if (!saved) return "changed";
  if (!copy && saved.dueDate === move.to.dueDate) return "done";
  if (
    saved.needsReview ||
    saved.dueDate !== move.from.dueDate ||
    storedDueTime(saved.dueTime) !== move.from.dueTime
  ) {
    return "changed";
  }
  if (copy && isTouchedCopy(move, copy)) return "changed";
  return "write";
}

/** Updates the upload result's counts and course breakdown after the student answers about moves. */
export function answeredResult(
  result: ExtractionResult,
  movedIds: ReadonlySet<string> | "kept",
): ExtractionResult {
  if (movedIds === "kept") {
    return { ...result, movesAnswer: "kept" };
  }

  const moves = result.moves ?? [];
  const moved: MovedAssessment[] = [];
  const notMoved: MovedAssessment[] = [];
  for (const move of moves) {
    if (movedIds.has(move.id)) moved.push(move);
    else notMoved.push(move);
  }

  if (moved.length === 0) {
    return { ...result, movesAnswer: { moved, notMoved } };
  }

  const removedByCourse = new Map<string, number>();
  for (const move of moved) {
    const key = courseKey(move.courseName);
    removedByCourse.set(key, (removedByCourse.get(key) ?? 0) + 1);
  }

  const courseBreakdown = result.courseBreakdown
    ?.map((row) => {
      const key = courseKey(row.courseName);
      const remaining = removedByCourse.get(key) ?? 0;
      if (remaining === 0) return row;
      const drop = Math.min(row.assessmentCount, remaining);
      removedByCourse.set(key, remaining - drop);
      return { ...row, assessmentCount: row.assessmentCount - drop };
    })
    .filter((row) => row.assessmentCount > 0);

  return {
    ...result,
    totalAssessments: Math.max(0, result.totalAssessments - moved.length),
    alreadyThere: (result.alreadyThere ?? 0) + moved.length,
    ...(courseBreakdown !== undefined ? { courseBreakdown } : {}),
    movesAnswer: { moved, notMoved },
  };
}

/** Whether the student answered and at least one assessment moved. */
export const didMove = (result: ExtractionResult): boolean =>
  typeof result.movesAnswer === "object" && result.movesAnswer.moved.length > 0;

/** What the student is told after answering about moved assessments. */
export function movesAnswerText(
  answer: MovesAnswer,
  moves: readonly MovedAssessment[],
  now: Date,
): string {
  if (answer === "kept") {
    return moves.length === 1
      ? `${moves[0].assignmentName} stays on both dates.`
      : `All ${moves.length} stay on both dates.`;
  }

  const parts: string[] = [];
  if (answer.moved.length === 1) {
    const one = answer.moved[0];
    parts.push(`${one.assignmentName} is now due ${formatDue(one.to.dueDate, null, now)}.`);
  } else if (answer.moved.length > 1) {
    parts.push(`${countOf(answer.moved.length, "assessment")} moved to the outline's dates.`);
  }

  if (answer.notMoved.length === 1) {
    parts.push(
      `${answer.notMoved[0].assignmentName} wasn't moved, because it was changed or deleted after the upload. Check it in your assessments.`,
    );
  } else if (answer.notMoved.length > 1) {
    const names = answer.notMoved.map((move) => move.assignmentName).join(", ");
    parts.push(
      `These weren't moved, because they were changed or deleted after the upload: ${names}. Check them in your assessments.`,
    );
  }

  return parts.join(" ");
}
