import { describe, expect, it } from "vitest";
import type { ExtractionResult, MovedAssessment } from "../../types/upload";
import { formatDue } from "../../utils/dateUtils";
import { newAssessments } from "./alreadyThere";
import {
  answeredResult,
  didMove,
  movedAssessments,
  movesAnswerText,
  moveStep,
  type SavedOutline,
  type SemesterAssessment,
} from "./moved";
import { normalizeExtractedAssessment, type ExtractedAssessment } from "./normalize";

const UPLOAD_DAY = "2026-10-15";

const found = (
  assignmentName: string,
  dueDate?: string,
  { courseName = "CIS 3760", dueTime = "23:59", weight = 10, localDate = UPLOAD_DAY } = {},
): ExtractedAssessment =>
  normalizeExtractedAssessment(
    { courseName, assignmentName, dueDate, dueTime, weight },
    { fallbackCourseName: "", fallbackAssignmentName: "", localDate },
  );

const savedDoc = (
  id: string,
  assignmentName: string,
  dueDate?: string,
  extra: Partial<SemesterAssessment> & {
    courseName?: string;
    dueTime?: unknown;
    needsReview?: unknown;
  } = {},
): SemesterAssessment => ({
  id,
  courseName: "CIS 3760",
  assignmentName,
  ...(dueDate !== undefined ? { dueDate } : {}),
  dueTime: "23:59",
  ...extra,
});

const saveOutline = (
  semester: SemesterAssessment[],
  assessments: ExtractedAssessment[],
  idPrefix = "copy",
): SavedOutline => {
  const added = newAssessments(assessments, semester).map((assessment, index) => ({
    id: `${idPrefix}-${index + 1}`,
    assessment,
  }));
  return { semester, found: assessments, added };
};

const sampleMove = (overrides: Partial<MovedAssessment> = {}): MovedAssessment => ({
  id: "saved-1",
  courseName: "CIS 3760",
  assignmentName: "Midterm",
  from: { dueDate: "2026-11-02", dueTime: "18:00" },
  to: { dueDate: "2026-11-09", dueTime: "18:00" },
  copy: { id: "copy-1", weight: 25 },
  ...overrides,
});

describe("movedAssessments", () => {
  it("reports a name found once and saved once on another date", () => {
    const semester = [
      savedDoc("a1", "Assignment 1", "2026-10-20"),
      savedDoc("m1", "Midterm", "2026-11-02", { dueTime: "18:00" }),
    ];
    const outline = saveOutline(semester, [
      found("Assignment 1", "2026-10-20"),
      found("Midterm", "2026-11-09", { dueTime: "18:00", weight: 25 }),
    ]);

    expect(movedAssessments([outline])).toEqual([
      {
        id: "m1",
        courseName: "CIS 3760",
        assignmentName: "Midterm",
        from: { dueDate: "2026-11-02", dueTime: "18:00" },
        to: { dueDate: "2026-11-09", dueTime: "18:00" },
        copy: { id: "copy-1", weight: 25 },
      },
    ]);
  });

  it("leaves repeated names alone", () => {
    const twiceInOutline = saveOutline(
      [savedDoc("q1", "Quiz", "2026-10-20")],
      [found("Quiz", "2026-10-20"), found("Quiz", "2026-10-27")],
    );
    expect(movedAssessments([twiceInOutline])).toEqual([]);

    const twiceInSemester = saveOutline(
      [savedDoc("q1", "Quiz", "2026-10-20"), savedDoc("q2", "Quiz", "2026-10-27")],
      [found("Quiz", "2026-11-03")],
    );
    expect(movedAssessments([twiceInSemester])).toEqual([]);

    const twiceInBoth = saveOutline(
      [savedDoc("q1", "Quiz", "2026-10-20"), savedDoc("q2", "Quiz", "2026-10-27")],
      [found("Quiz", "2026-10-20"), found("Quiz", "2026-11-03")],
    );
    expect(movedAssessments([twiceInBoth])).toEqual([]);
  });

  it("reports one move for the same outline picked twice", () => {
    const initial = [savedDoc("m1", "Midterm", "2026-11-02", { dueTime: "18:00" })];
    const revised = [found("Midterm", "2026-11-09", { dueTime: "18:00", weight: 25 })];
    const first = saveOutline(initial, revised, "first");
    const afterFirst: SemesterAssessment[] = [
      ...initial,
      ...first.added.map(({ id, assessment }) => ({ id, ...assessment })),
    ];
    const second = saveOutline(afterFirst, revised, "second");

    expect(movedAssessments([first, second])).toEqual([
      {
        id: "m1",
        courseName: "CIS 3760",
        assignmentName: "Midterm",
        from: { dueDate: "2026-11-02", dueTime: "18:00" },
        to: { dueDate: "2026-11-09", dueTime: "18:00" },
        copy: { id: "first-1", weight: 25 },
      },
    ]);
  });

  it("reports nothing when two outlines in one upload give different dates", () => {
    const initial = [savedDoc("m1", "Midterm", "2026-11-02")];
    const original = [found("Midterm", "2026-11-02")];
    const revised = [found("Midterm", "2026-11-09")];

    const origFirst = saveOutline(initial, original, "orig");
    const revSecond = saveOutline(initial, revised, "rev");
    expect(movedAssessments([origFirst, revSecond])).toEqual([]);

    const revFirst = saveOutline(initial, revised, "rev");
    const afterRev: SemesterAssessment[] = [
      ...initial,
      ...revFirst.added.map(({ id, assessment }) => ({ id, ...assessment })),
    ];
    const origSecond = saveOutline(afterRev, original, "orig");
    expect(movedAssessments([revFirst, origSecond])).toEqual([]);
  });

  it("reports nothing against what the same upload added", () => {
    const first = saveOutline([], [found("Midterm", "2026-11-02")], "first");
    const afterFirst: SemesterAssessment[] = first.added.map(({ id, assessment }) => ({
      id,
      ...assessment,
    }));
    const second = saveOutline(afterFirst, [found("Midterm", "2026-11-09")], "second");

    expect(movedAssessments([first, second])).toEqual([]);
  });

  it("reports nothing when either side has no date", () => {
    const savedFlagged = saveOutline(
      [savedDoc("f1", "Final exam", UPLOAD_DAY, { needsReview: true })],
      [found("Final exam", "2026-12-12")],
    );
    expect(movedAssessments([savedFlagged])).toEqual([]);

    const savedMissingDate = saveOutline(
      [savedDoc("f1", "Final exam", undefined)],
      [found("Final exam", "2026-12-12")],
    );
    expect(movedAssessments([savedMissingDate])).toEqual([]);

    const savedUnreadableDate = saveOutline(
      [savedDoc("f1", "Final exam", "not-a-date")],
      [found("Final exam", "2026-12-12")],
    );
    expect(movedAssessments([savedUnreadableDate])).toEqual([]);

    const foundFlagged = saveOutline(
      [savedDoc("f1", "Final exam", "2026-12-12")],
      [found("Final exam", undefined)],
    );
    expect(movedAssessments([foundFlagged])).toEqual([]);
  });

  it("reports nothing when only the time differs", () => {
    const semester = [savedDoc("m1", "Midterm", "2026-11-02", { dueTime: "10:00" })];
    const outline = saveOutline(semester, [found("Midterm", "2026-11-02", { dueTime: "18:00" })]);

    expect(movedAssessments([outline])).toEqual([]);
  });

  it("reports finished and past assessments too", () => {
    const semester = [
      savedDoc("m1", "Midterm", "2025-11-02"),
      savedDoc("l1", "Lab 1", "2026-10-01"),
    ];
    const outline = saveOutline(semester, [
      found("Midterm", "2026-11-09"),
      found("Lab 1", "2025-09-20"),
    ]);

    expect(movedAssessments([outline]).map((m) => m.id)).toEqual(["l1", "m1"]);
  });

  it("keeps the saved time when the outline gives none, and takes the outline's otherwise", () => {
    const semester = [
      savedDoc("e1", "Exam 1", "2026-11-02", { dueTime: "10:00" }),
      savedDoc("e2", "Exam 2", "2026-11-05", { dueTime: "10:00" }),
    ];
    const outline = saveOutline(semester, [
      found("Exam 1", "2026-11-09", { dueTime: "23:59" }),
      found("Exam 2", "2026-11-12", { dueTime: "14:30" }),
    ]);

    expect(movedAssessments([outline])).toEqual([
      expect.objectContaining({
        id: "e1",
        from: { dueDate: "2026-11-02", dueTime: "10:00" },
        to: { dueDate: "2026-11-09", dueTime: "10:00" },
      }),
      expect.objectContaining({
        id: "e2",
        from: { dueDate: "2026-11-05", dueTime: "10:00" },
        to: { dueDate: "2026-11-12", dueTime: "14:30" },
      }),
    ]);
  });

  it("matches courses and names the way repeats are matched", () => {
    const semester = [savedDoc("m1", "Midterm Exam", "2026-11-02", { courseName: "CIS*3760" })];
    const outline = saveOutline(semester, [
      found("MIDTERM  exam", "2026-11-09", { courseName: "cis 3760" }),
    ]);

    expect(movedAssessments([outline])).toEqual([
      expect.objectContaining({
        id: "m1",
        courseName: "CIS*3760",
        assignmentName: "Midterm Exam",
      }),
    ]);
  });
});

describe("moveStep", () => {
  const move = sampleMove();
  const saved = { dueDate: "2026-11-02", dueTime: "18:00", status: "Not started" };
  const copy = { dueDate: "2026-11-09", dueTime: "18:00", status: "Not started", weight: 25 };

  it("writes while both are as the upload left them", () => {
    expect(moveStep(move, saved, copy)).toBe("write");
    expect(moveStep(move, saved, undefined)).toBe("write");
  });

  it("is done when an earlier try went through", () => {
    expect(moveStep(move, { ...saved, dueDate: "2026-11-09" }, undefined)).toBe("done");
  });

  it.each([
    ["saved deleted", undefined, copy],
    ["saved redated", { ...saved, dueDate: "2026-11-15" }, copy],
    ["saved retimed", { ...saved, dueTime: "19:00" }, copy],
    ["saved flagged", { ...saved, needsReview: true }, copy],
    ["copy has a note", saved, { ...copy, notes: "<p>Mine</p>" }],
    ["copy has a mark", saved, { ...copy, mark: 80 }],
    ["copy changed status", saved, { ...copy, status: "In progress" }],
    ["copy changed weight", saved, { ...copy, weight: 30 }],
    ["copy changed date", saved, { ...copy, dueDate: "2026-11-10" }],
    ["copy has updatedAt", saved, { ...copy, updatedAt: new Date(2026, 9, 15, 12, 0) }],
  ])("is changed when %s", (_label, savedDocData, copyDocData) => {
    expect(moveStep(move, savedDocData, copyDocData)).toBe("changed");
  });
});

describe("answeredResult, didMove and movesAnswerText", () => {
  const m1 = sampleMove({ id: "m1", courseName: "CIS*3760", assignmentName: "Midterm" });
  const m2 = sampleMove({
    id: "m2",
    courseName: "MATH 2050",
    assignmentName: "Lab 2",
    to: { dueDate: "2026-11-12", dueTime: "23:59" },
    copy: { id: "copy-2", weight: 10 },
  });

  const baseResult: ExtractionResult = {
    processedFiles: 1,
    totalAssessments: 3,
    alreadyThere: 4,
    datesToCheck: 1,
    courseBreakdown: [
      { courseName: "cis 3760", assessmentCount: 1 },
      { courseName: "MATH 2050", assessmentCount: 2 },
    ],
    moves: [m1, m2],
  };

  it("counts a moved one as already there, not as added", () => {
    const answered = answeredResult(baseResult, new Set(["m1"]));

    expect(answered.totalAssessments).toBe(2);
    expect(answered.alreadyThere).toBe(5);
    expect(answered.courseBreakdown).toEqual([{ courseName: "MATH 2050", assessmentCount: 2 }]);
    expect(answered.movesAnswer).toEqual({ moved: [m1], notMoved: [m2] });
    expect(didMove(answered)).toBe(true);
  });

  it("changes no count when both dates are kept, or when nothing could be moved", () => {
    const kept = answeredResult(baseResult, "kept");
    expect(kept.totalAssessments).toBe(3);
    expect(kept.alreadyThere).toBe(4);
    expect(kept.courseBreakdown).toEqual(baseResult.courseBreakdown);
    expect(kept.movesAnswer).toBe("kept");
    expect(didMove(kept)).toBe(false);

    const noneMoved = answeredResult(baseResult, new Set());
    expect(noneMoved.totalAssessments).toBe(3);
    expect(noneMoved.alreadyThere).toBe(4);
    expect(noneMoved.courseBreakdown).toEqual(baseResult.courseBreakdown);
    expect(noneMoved.movesAnswer).toEqual({ moved: [], notMoved: [m1, m2] });
    expect(didMove(noneMoved)).toBe(false);
  });

  it("describes each answer clearly", () => {
    const now = new Date(2026, 9, 15, 12, 0);
    const nov9 = formatDue("2026-11-09", null, now);

    const oneMoved = movesAnswerText({ moved: [m1], notMoved: [] }, [m1], now);
    expect(oneMoved).toContain("Midterm");
    expect(oneMoved).toContain(nov9);

    const manyMoved = movesAnswerText({ moved: [m1, m2], notMoved: [] }, [m1, m2], now);
    expect(manyMoved).toContain("2 assessments");
    expect(manyMoved).toContain("moved");

    const oneKept = movesAnswerText("kept", [m1], now);
    expect(oneKept).toContain("Midterm");
    expect(oneKept).toContain("both dates");

    const manyKept = movesAnswerText("kept", [m1, m2], now);
    expect(manyKept).toContain("2");
    expect(manyKept).toContain("both dates");

    const oneNotMoved = movesAnswerText({ moved: [], notMoved: [m1] }, [m1], now);
    expect(oneNotMoved).toContain("Midterm");
    expect(oneNotMoved).toContain("changed or deleted");

    const manyNotMoved = movesAnswerText({ moved: [], notMoved: [m1, m2] }, [m1, m2], now);
    expect(manyNotMoved).toContain("Midterm");
    expect(manyNotMoved).toContain("Lab 2");
    expect(manyNotMoved).toContain("changed or deleted");

    const mixed = movesAnswerText({ moved: [m1], notMoved: [m2] }, [m1, m2], now);
    expect(mixed).toContain(nov9);
    expect(mixed).toContain("Lab 2");
    expect(mixed).toContain("changed or deleted");
  });
});
