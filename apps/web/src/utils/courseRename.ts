import type { Assessment } from "../types/assessment";
import { courseToJoin } from "./courseSuggestions";
import { courseNames } from "./semesterAssessments";

export interface AssessmentMove {
  id: string;
  courseName: string;
  bestOf?: { group: string; count: number };
}

export type CourseRenamePlan = { ask: string } | { joinsCourse: boolean; moves: AssessmentMove[] };

/**
 * Decides whether renaming `from` to `to` would join another course in the semester, whether that
 * merge was agreed to, and what each moved assessment becomes.
 */
export function planCourseRename(
  assessments: readonly Assessment[],
  from: string,
  to: string,
  isAgreed: boolean,
  newGroupKey: () => string,
): CourseRenamePlan {
  const target = courseToJoin(courseNames(assessments), from, to);
  if (target !== null && !(isAgreed && target === to)) {
    return { ask: target };
  }

  const taken = new Set<string>();
  if (target !== null) {
    for (const assessment of assessments) {
      if (assessment.courseName === target && assessment.bestOf?.group) {
        taken.add(assessment.bestOf.group);
      }
    }
  }

  const renamedGroups = new Map<string, string>();
  const moves: AssessmentMove[] = [];
  for (const assessment of assessments) {
    if (assessment.courseName !== from || !assessment.id) continue;
    const move: AssessmentMove = { id: assessment.id, courseName: to };
    const bestOf = assessment.bestOf;
    if (bestOf && taken.has(bestOf.group)) {
      let nextGroup = renamedGroups.get(bestOf.group);
      if (nextGroup === undefined) {
        nextGroup = newGroupKey();
        renamedGroups.set(bestOf.group, nextGroup);
      }
      move.bestOf = { group: nextGroup, count: bestOf.count };
    }
    moves.push(move);
  }

  return { joinsCourse: target !== null, moves };
}
