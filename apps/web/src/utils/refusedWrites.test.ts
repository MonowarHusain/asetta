import { describe, expect, it } from "vitest";
import { changeLabel, refusedText, wasRefused } from "./refusedWrites";

const fakeTimestamp = (date: Date) => ({
  toMillis: () => date.getTime(),
  toDate: () => date,
});

describe("wasRefused", () => {
  const earlier = new Date(2026, 9, 10, 10, 0, 0);
  const target = new Date(2026, 9, 10, 10, 5, 0);
  const later = new Date(2026, 9, 10, 10, 10, 0);

  it("treats a missing server doc as refused", () => {
    expect(wasRefused({ status: "Submitted", updatedAt: target }, undefined)).toBe(true);
  });

  it("is false when every non-time field is equal, whatever the times", () => {
    expect(
      wasRefused(
        {
          assignmentName: "Midterm",
          status: "Submitted",
          bestOf: { group: "quizzes", count: 2 },
          createdAt: fakeTimestamp(earlier),
          updatedAt: fakeTimestamp(later),
        },
        {
          assignmentName: "Midterm",
          status: "Submitted",
          bestOf: { group: "quizzes", count: 2 },
          createdAt: earlier,
          updatedAt: earlier,
        },
      ),
    ).toBe(false);
  });

  it("is true when fields differ and the server has an older updatedAt", () => {
    expect(
      wasRefused(
        { status: "Submitted", updatedAt: fakeTimestamp(target) },
        { status: "Not started", updatedAt: fakeTimestamp(earlier) },
      ),
    ).toBe(true);
  });

  it("is false when fields differ but the server updatedAt is the same or newer", () => {
    expect(
      wasRefused(
        { status: "Submitted", updatedAt: fakeTimestamp(target) },
        { status: "In progress", updatedAt: fakeTimestamp(target) },
      ),
    ).toBe(false);

    expect(
      wasRefused(
        { status: "Submitted", updatedAt: fakeTimestamp(target) },
        { status: "In progress", updatedAt: fakeTimestamp(later) },
      ),
    ).toBe(false);
  });

  it("compares course preferences by value", () => {
    expect(
      wasRefused({ color: "#2563EB", targetGrade: 85 }, { color: "#2563EB", targetGrade: 85 }),
    ).toBe(false);
    expect(
      wasRefused({ color: "#2563EB", targetGrade: 85 }, { color: "#B45309", targetGrade: 85 }),
    ).toBe(true);
  });
});

describe("changeLabel", () => {
  it("labels each supported document path", () => {
    expect(changeLabel("users/u1", { displayName: "Sam" })).toBe("Settings");
    expect(changeLabel("users/u1/semesters/fall", { name: "Fall 2026" })).toBe("Fall 2026");
    expect(
      changeLabel("users/u1/semesters/fall/assessments/a1", { assignmentName: "Midterm" }),
    ).toBe("Midterm");
    expect(
      changeLabel("users/u1/semesters/fall/coursePreferences/CIS 3760", { color: "#2563EB" }),
    ).toBe("CIS 3760");
    expect(
      changeLabel("users/u1/semesters/fall/coursePreferences/%MATH%2FSTAT 2050", undefined),
    ).toBe("MATH/STAT 2050");
    expect(changeLabel("users/u1/semesters/fall/assessments/a1", undefined)).toBeNull();
    expect(changeLabel("other/doc", { name: "Nope" })).toBeNull();
  });
});

describe("refusedText", () => {
  it("returns null for none, names one, generalizes unnamed or several, and deduplicates repeated names", () => {
    expect(refusedText([])).toBeNull();
    expect(refusedText(["Midterm"])).toBe(
      "Your change to Midterm wasn't saved. Check it and try again.",
    );
    expect(refusedText(["Midterm", "Midterm"])).toBe(
      "Your change to Midterm wasn't saved. Check it and try again.",
    );
    expect(refusedText([null])).toBe(
      "One of your changes wasn't saved. Check your latest changes.",
    );
    expect(refusedText(["Midterm", "Lab 1", "Midterm"])).toBe(
      "2 of your changes weren't saved. Check your latest changes.",
    );
    expect(refusedText(["Midterm", "Lab 1", null])).toBe(
      "3 of your changes weren't saved. Check your latest changes.",
    );
  });
});
