import { describe, expect, it } from "vitest";
import {
  isSemesterNameTaken,
  missingSemesterFallback,
  newSemesterPath,
  semestersUnread,
} from "./semesterList";

describe("semestersUnread", () => {
  it("treats an empty cache snapshot before the server answers as unread", () => {
    expect(semestersUnread({ empty: true, fromCache: true, serverAnswered: false })).toBe(true);
  });

  it("is false when the server confirms the list is empty", () => {
    expect(semestersUnread({ empty: true, fromCache: false, serverAnswered: true })).toBe(false);
  });

  it("is false when the cache already holds semesters", () => {
    expect(semestersUnread({ empty: false, fromCache: true, serverAnswered: false })).toBe(false);
  });

  it("stays false if the connection drops after the server confirmed an empty list", () => {
    expect(semestersUnread({ empty: true, fromCache: true, serverAnswered: true })).toBe(false);
  });
});

describe("newSemesterPath", () => {
  it("stays on the Add tab when adding a semester from Add", () => {
    expect(newSemesterPath("fall", "add")).toBe("/dashboard/fall/add");
  });

  it.each(["overview", "assessments", "courses", "calendar"] as const)(
    "opens Overview when adding a semester from %s",
    (tab) => {
      expect(newSemesterPath("fall", tab)).toBe("/dashboard/fall/overview");
    },
  );
});

describe("isSemesterNameTaken", () => {
  const semesters = [
    { id: "fall", name: "Fall 2026" },
    { id: "winter", name: "Winter 2027" },
  ];

  it("matches regardless of case", () => {
    expect(isSemesterNameTaken(semesters, "fall 2026")).toBe(true);
  });

  it("ignores spaces around the new name", () => {
    expect(isSemesterNameTaken(semesters, "  Fall 2026  ")).toBe(true);
  });

  it("is false when no semester has the name", () => {
    expect(isSemesterNameTaken(semesters, "Summer 2027")).toBe(false);
  });

  it("excludes the semester being renamed", () => {
    expect(isSemesterNameTaken(semesters, "FALL 2026", "fall")).toBe(false);
    expect(isSemesterNameTaken(semesters, "Winter 2027", "fall")).toBe(true);
  });

  it("skips a semester whose stored name is missing or not a string", () => {
    expect(
      isSemesterNameTaken(
        [{ id: "a" }, { id: "b", name: null }, { id: "c", name: 2026 }],
        "Fall 2026",
      ),
    ).toBe(false);
  });
});

describe("missingSemesterFallback", () => {
  const semesters = [
    { id: "winter", name: "Winter 2026", createdAt: new Date(2026, 0, 5) },
    { id: "fall", name: "Fall 2026", createdAt: new Date(2026, 8, 1) },
  ];

  it("is null when the URL names no semester", () => {
    expect(missingSemesterFallback(semesters, undefined, "winter")).toBeNull();
  });

  it("is null when the URL names a semester in the list", () => {
    expect(missingSemesterFallback(semesters, "fall", "winter")).toBeNull();
  });

  it("is null when the account has no semesters at all", () => {
    expect(missingSemesterFallback([], "deleted", "deleted")).toBeNull();
  });

  it("returns the last opened semester when the URL's semester is missing", () => {
    expect(missingSemesterFallback(semesters, "deleted", "winter")).toEqual(semesters[0]);
  });

  it("falls back to the newest semester when the last opened one is also missing or unset", () => {
    expect(missingSemesterFallback(semesters, "deleted", "deleted")).toEqual(semesters[1]);
    expect(missingSemesterFallback(semesters, "deleted", null)).toEqual(semesters[1]);
  });
});
