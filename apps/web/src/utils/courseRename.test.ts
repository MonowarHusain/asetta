import { describe, expect, it } from "vitest";
import { makeAssessment } from "@/test/assessments";
import type { Assessment } from "@/types/assessment";
import { bestOfGroups, settleBestOf } from "./bestOf";
import { planCourseRename, type AssessmentMove } from "./courseRename";
import { computeCurrentGrade } from "./gradeCalculations";

const makeKeyGenerator = () => {
  let next = 1;
  return () => `group-${next++}`;
};

const applyMoves = (assessments: readonly Assessment[], moves: readonly AssessmentMove[]) => {
  const byId = new Map(moves.map((move) => [move.id, move]));
  return assessments.map((assessment) => {
    const move = assessment.id ? byId.get(assessment.id) : undefined;
    if (!move) return assessment;
    return {
      ...assessment,
      courseName: move.courseName,
      ...(move.bestOf ? { bestOf: { ...move.bestOf, of: 1 } } : {}),
    };
  });
};

describe("planCourseRename", () => {
  it("plans a plain rename for only the renamed course's assessments without bestOf fields", () => {
    const assessments = [
      makeAssessment({ id: "a1", courseName: "PSYC 1000" }),
      makeAssessment({ id: "a2", courseName: "PSYC 1000" }),
      makeAssessment({ id: "b1", courseName: "CIS 2750" }),
    ];

    const plan = planCourseRename(assessments, "PSYC 1000", "PSYC 1010", false, makeKeyGenerator());

    expect(plan).toStrictEqual({
      joinsCourse: false,
      moves: [
        { id: "a1", courseName: "PSYC 1010" },
        { id: "a2", courseName: "PSYC 1010" },
      ],
    });
  });

  it("asks with the existing spelling when another course matches and merging wasn't agreed", () => {
    const assessments = [
      makeAssessment({ id: "a1", courseName: "PSYC 1000" }),
      makeAssessment({ id: "b1", courseName: "CIS 2750" }),
    ];

    expect(
      planCourseRename(assessments, "PSYC 1000", "CIS 2750", false, makeKeyGenerator()),
    ).toStrictEqual({ ask: "CIS 2750" });
    expect(
      planCourseRename(assessments, "PSYC 1000", "cis2750", false, makeKeyGenerator()),
    ).toStrictEqual({ ask: "CIS 2750" });
  });

  it("merges only the renamed course's assessments when agreed for that exact name", () => {
    const assessments = [
      makeAssessment({ id: "a1", courseName: "PSYC 1000" }),
      makeAssessment({ id: "a2", courseName: "PSYC 1000" }),
      makeAssessment({ id: "b1", courseName: "CIS 2750" }),
    ];

    const plan = planCourseRename(assessments, "PSYC 1000", "CIS 2750", true, makeKeyGenerator());

    expect(plan).toStrictEqual({
      joinsCourse: true,
      moves: [
        { id: "a1", courseName: "CIS 2750" },
        { id: "a2", courseName: "CIS 2750" },
      ],
    });
  });

  it("becomes a plain rename when agreed but the target course is gone", () => {
    const assessments = [makeAssessment({ id: "a1", courseName: "PSYC 1000" })];

    const plan = planCourseRename(assessments, "PSYC 1000", "CIS 2750", true, makeKeyGenerator());

    expect(plan).toStrictEqual({
      joinsCourse: false,
      moves: [{ id: "a1", courseName: "CIS 2750" }],
    });
  });

  it("asks again with the new spelling when agreed but the target was respelled", () => {
    const assessments = [
      makeAssessment({ id: "a1", courseName: "PSYC 1000" }),
      makeAssessment({ id: "b1", courseName: "CIS-2750" }),
    ];

    expect(
      planCourseRename(assessments, "PSYC 1000", "CIS 2750", true, makeKeyGenerator()),
    ).toStrictEqual({ ask: "CIS-2750" });
  });

  it("gives a colliding best-of group one new key and keeps the target's assessments untouched", () => {
    const assessments = [
      makeAssessment({
        id: "a1",
        courseName: "PSYC 1000",
        bestOf: { group: "quizzes", count: 2, of: 3 },
      }),
      makeAssessment({
        id: "a2",
        courseName: "PSYC 1000",
        bestOf: { group: "quizzes", count: 2, of: 3 },
      }),
      makeAssessment({
        id: "b1",
        courseName: "CIS 2750",
        bestOf: { group: "quizzes", count: 3, of: 4 },
      }),
    ];

    const plan = planCourseRename(assessments, "PSYC 1000", "CIS 2750", true, makeKeyGenerator());

    expect(plan).toStrictEqual({
      joinsCourse: true,
      moves: [
        { id: "a1", courseName: "CIS 2750", bestOf: { group: "group-1", count: 2 } },
        { id: "a2", courseName: "CIS 2750", bestOf: { group: "group-1", count: 2 } },
      ],
    });

    if ("ask" in plan) throw new Error("Expected a merge plan");
    const merged = applyMoves(assessments, plan.moves);
    expect(bestOfGroups(merged)).toHaveLength(2);
  });

  it("keeps merged best-of groups separate in the current grade calculation", () => {
    const psycMarks = [90, 80, 40];
    const cisMarks = [70, 60, 50];
    const assessments = [
      ...psycMarks.map((mark, index) =>
        makeAssessment({
          id: `p${index + 1}`,
          courseName: "PSYC 1000",
          assignmentName: `Quiz ${index + 1}`,
          weight: 10,
          status: "Submitted",
          mark,
          bestOf: { group: "quizzes", count: 2, of: 3 },
        }),
      ),
      ...cisMarks.map((mark, index) =>
        makeAssessment({
          id: `c${index + 1}`,
          courseName: "CIS 2750",
          assignmentName: `Quiz ${index + 1}`,
          weight: 10,
          status: "Submitted",
          mark,
          bestOf: { group: "quizzes", count: 2, of: 3 },
        }),
      ),
    ];

    const plan = planCourseRename(assessments, "PSYC 1000", "CIS 2750", true, makeKeyGenerator());
    if ("ask" in plan) throw new Error("Expected a merge plan");

    const merged = settleBestOf(applyMoves(assessments, plan.moves));
    expect(computeCurrentGrade(merged)).toBe(75);
  });

  it("relabels each colliding group separately and leaves non-colliding or differently cased keys", () => {
    const assessments = [
      makeAssessment({
        id: "a1",
        courseName: "PSYC 1000",
        bestOf: { group: "quizzes", count: 2, of: 2 },
      }),
      makeAssessment({
        id: "a2",
        courseName: "PSYC 1000",
        bestOf: { group: "labs", count: 3, of: 4 },
      }),
      makeAssessment({
        id: "a3",
        courseName: "PSYC 1000",
        bestOf: { group: "tutorials", count: 4, of: 5 },
      }),
      makeAssessment({
        id: "a4",
        courseName: "PSYC 1000",
        bestOf: { group: "Quizzes", count: 1, of: 2 },
      }),
      makeAssessment({
        id: "b1",
        courseName: "CIS 2750",
        bestOf: { group: "quizzes", count: 2, of: 3 },
      }),
      makeAssessment({
        id: "b2",
        courseName: "CIS 2750",
        bestOf: { group: "labs", count: 2, of: 3 },
      }),
    ];

    const plan = planCourseRename(assessments, "PSYC 1000", "CIS 2750", true, makeKeyGenerator());

    expect(plan).toStrictEqual({
      joinsCourse: true,
      moves: [
        { id: "a1", courseName: "CIS 2750", bestOf: { group: "group-1", count: 2 } },
        { id: "a2", courseName: "CIS 2750", bestOf: { group: "group-2", count: 3 } },
        { id: "a3", courseName: "CIS 2750" },
        { id: "a4", courseName: "CIS 2750" },
      ],
    });
  });
});
