import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDocsFromServer, type QuerySnapshot } from "firebase/firestore";
import { readOnboardingResume } from "./useOnboardingResume";

vi.mock("../lib/firestore", () => ({
  db: { kind: "mock-db" },
}));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join("/") })),
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join("/") })),
  getDocsFromServer: vi.fn(),
}));

interface MockDoc {
  id: string;
  data: () => Record<string, unknown>;
}

const makeDoc = (id: string, data: Record<string, unknown> = {}): MockDoc => ({
  id,
  data: () => data,
});

const snapshotOf = (docs: MockDoc[]): QuerySnapshot => ({ docs }) as unknown as QuerySnapshot;

describe("readOnboardingResume", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null and reads no assessments when the account has no semesters", async () => {
    vi.mocked(getDocsFromServer).mockResolvedValueOnce(snapshotOf([]));

    const result = await readOnboardingResume("u1");

    expect(result).toBeNull();
    expect(getDocsFromServer).toHaveBeenCalledTimes(1);
    expect(getDocsFromServer).toHaveBeenCalledWith({ path: "users/u1/semesters" });
  });

  it("returns the semester and an empty course list when it has no assessments", async () => {
    vi.mocked(getDocsFromServer)
      .mockResolvedValueOnce(
        snapshotOf([makeDoc("fall", { name: "Fall 2026", createdAt: new Date(2026, 8, 1, 9, 0) })]),
      )
      .mockResolvedValueOnce(snapshotOf([]));

    const result = await readOnboardingResume("u1");

    expect(result).toEqual({
      semesterId: "fall",
      semesterName: "Fall 2026",
      courses: [],
    });
    expect(getDocsFromServer).toHaveBeenNthCalledWith(2, {
      path: "users/u1/semesters/fall/assessments",
    });
  });

  it("picks the newest createdAt even when dragging gave it a lower order", async () => {
    vi.mocked(getDocsFromServer)
      .mockResolvedValueOnce(
        snapshotOf([
          makeDoc("newer", {
            name: "Winter 2027",
            order: 0,
            createdAt: new Date(2026, 9, 10, 12, 0),
          }),
          makeDoc("older", {
            name: "Fall 2026",
            order: 1,
            createdAt: new Date(2026, 8, 1, 12, 0),
          }),
        ]),
      )
      .mockResolvedValueOnce(snapshotOf([]));

    const result = await readOnboardingResume("u1");

    expect(result).toEqual({
      semesterId: "newer",
      semesterName: "Winter 2027",
      courses: [],
    });
    expect(getDocsFromServer).toHaveBeenNthCalledWith(2, {
      path: "users/u1/semesters/newer/assessments",
    });
  });

  it("prefers a semester with createdAt over one without", async () => {
    vi.mocked(getDocsFromServer)
      .mockResolvedValueOnce(
        snapshotOf([
          makeDoc("dated", { name: "Fall 2026", order: 0, createdAt: new Date(2026, 8, 1, 9, 0) }),
          makeDoc("legacy", { name: "Summer 2025", order: 1 }),
        ]),
      )
      .mockResolvedValueOnce(snapshotOf([]));

    const result = await readOnboardingResume("u1");

    expect(result?.semesterId).toBe("dated");
    expect(result?.semesterName).toBe("Fall 2026");
  });

  it("counts assessments per course, including flagged ones, sorted by course name", async () => {
    vi.mocked(getDocsFromServer)
      .mockResolvedValueOnce(
        snapshotOf([makeDoc("fall", { name: "Fall 2026", createdAt: new Date(2026, 8, 1, 9, 0) })]),
      )
      .mockResolvedValueOnce(
        snapshotOf([
          makeDoc("a1", {
            courseName: "MATH 2050",
            assignmentName: "Quiz 1",
            dueDate: "2026-09-20",
          }),
          makeDoc("a2", {
            courseName: "CIS 3760",
            assignmentName: "Lab 1",
            dueDate: "2026-09-18",
          }),
          makeDoc("a3", {
            courseName: "CIS 3760",
            assignmentName: "Final Project",
            needsReview: true,
          }),
        ]),
      );

    const result = await readOnboardingResume("u1");

    expect(result).toEqual({
      semesterId: "fall",
      semesterName: "Fall 2026",
      courses: [
        { courseName: "CIS 3760", assessmentCount: 2 },
        { courseName: "MATH 2050", assessmentCount: 1 },
      ],
    });
  });

  it("rejects with the same error when reading semesters fails", async () => {
    const readError = Object.assign(new Error("offline"), { code: "unavailable" });
    vi.mocked(getDocsFromServer).mockRejectedValueOnce(readError);

    await expect(readOnboardingResume("u1")).rejects.toBe(readError);
    expect(getDocsFromServer).toHaveBeenCalledTimes(1);
  });

  it("rejects with the same error when reading assessments fails", async () => {
    const readError = Object.assign(new Error("permission-denied"), { code: "permission-denied" });
    vi.mocked(getDocsFromServer)
      .mockResolvedValueOnce(
        snapshotOf([makeDoc("fall", { name: "Fall 2026", createdAt: new Date(2026, 8, 1, 9, 0) })]),
      )
      .mockRejectedValueOnce(readError);

    await expect(readOnboardingResume("u1")).rejects.toBe(readError);
  });
});
