import { describe, expect, it } from "vitest";
import {
  askToDelete,
  changeDelete,
  deleteQuestion,
  dismissTarget,
  endDelete,
  withoutQuestions,
  type SemesterDeletes,
} from "./semesterDelete";

describe("semesterDelete", () => {
  describe("deleteQuestion", () => {
    it("names the semester and the plural count when there are multiple assessments", () => {
      const question = deleteQuestion("Fall 2026", 24);
      expect(question).toContain("Fall 2026");
      expect(question).toContain("24 assessments");
    });

    it("uses the singular noun when there is 1 assessment", () => {
      const question = deleteQuestion("Fall 2026", 1);
      expect(question).toContain("1 assessment");
      expect(question).not.toContain("assessments");
    });

    it("leaves out assessments when the count is 0", () => {
      const question = deleteQuestion("Fall 2026", 0);
      expect(question).toContain("Fall 2026");
      expect(question).not.toContain("assessment");
    });

    it("uses the word assessments with no number when the count is null", () => {
      const question = deleteQuestion("Fall", null);
      expect(question).toContain("Fall");
      expect(question).toContain("assessments");
      expect(question).not.toMatch(/\d/);
    });
  });

  describe("askToDelete", () => {
    it("replaces an existing asking or failed question, keeps a running delete, and starts with null count", () => {
      const initial: SemesterDeletes = {
        a: { step: "asking", count: 5 },
        b: { step: "failed", count: 2 },
        c: { step: "deleting", count: 8 },
      };

      expect(askToDelete(initial, "d")).toEqual({
        c: { step: "deleting", count: 8 },
        d: { step: "asking", count: null },
      });
    });
  });

  describe("withoutQuestions", () => {
    it("drops asking and failed entries and keeps deleting entries", () => {
      const deletes: SemesterDeletes = {
        a: { step: "asking", count: 3 },
        b: { step: "failed", count: null },
        c: { step: "deleting", count: 4 },
      };

      expect(withoutQuestions(deletes)).toEqual({
        c: { step: "deleting", count: 4 },
      });
    });
  });

  describe("changeDelete", () => {
    it("sets the count while keeping the step", () => {
      const deletes: SemesterDeletes = { a: { step: "asking", count: null } };
      expect(changeDelete(deletes, "a", { count: 12 })).toEqual({
        a: { step: "asking", count: 12 },
      });
    });

    it("sets failed while keeping the count", () => {
      const deletes: SemesterDeletes = { a: { step: "deleting", count: 12 } };
      expect(changeDelete(deletes, "a", { step: "failed" })).toEqual({
        a: { step: "failed", count: 12 },
      });
    });

    it("returns the same object when the ID is not present", () => {
      const deletes: SemesterDeletes = { a: { step: "asking", count: null } };
      expect(changeDelete(deletes, "missing", { count: 7 })).toBe(deletes);
    });
  });

  describe("endDelete", () => {
    it("removes only the given ID", () => {
      const deletes: SemesterDeletes = {
        a: { step: "deleting", count: 4 },
        b: { step: "asking", count: 1 },
      };
      expect(endDelete(deletes, "a")).toEqual({
        b: { step: "asking", count: 1 },
      });
    });
  });

  describe("dismissTarget", () => {
    const list = [{ id: "a" }, { id: "b" }];

    it("returns dialog when nothing is active", () => {
      expect(dismissTarget(list, {})).toBe("dialog");
    });

    it("returns question when a listed semester is asking or failed", () => {
      expect(dismissTarget(list, { a: { step: "asking", count: null } })).toBe("question");
      expect(dismissTarget(list, { a: { step: "failed", count: 2 } })).toBe("question");
    });

    it("returns nothing when a listed semester is deleting", () => {
      expect(dismissTarget(list, { a: { step: "deleting", count: 2 } })).toBe("nothing");
    });

    it("returns question when one listed semester is deleting and another is asking", () => {
      expect(
        dismissTarget(list, {
          a: { step: "deleting", count: 2 },
          b: { step: "asking", count: null },
        }),
      ).toBe("question");
    });

    it("returns dialog when the deleting or asked semester is no longer listed", () => {
      expect(dismissTarget([{ id: "b" }], { a: { step: "deleting", count: 2 } })).toBe("dialog");
      expect(dismissTarget([{ id: "b" }], { a: { step: "asking", count: null } })).toBe("dialog");
    });
  });
});
