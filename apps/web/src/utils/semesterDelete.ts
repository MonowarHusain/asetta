import { countOf } from "./text";

export interface SemesterDelete {
  step: "asking" | "deleting" | "failed";
  /** How many assessments go with it; null until counted, or when the count failed. */
  count: number | null;
}

/** The deletes that are asked about, running or refused, by semester ID. */
export type SemesterDeletes = Readonly<Partial<Record<string, SemesterDelete>>>;

export const deleteQuestion = (name: string, count: number | null): string => {
  if (count === 0) return `Delete ${name}?`;
  return `Delete ${name} and its ${count === null ? "assessments" : countOf(count, "assessment")}?`;
};

/** Leaves every question. A delete that is running stays, so a refusal still shows. */
export const withoutQuestions = (deletes: SemesterDeletes): SemesterDeletes =>
  Object.fromEntries(Object.entries(deletes).filter(([, entry]) => entry?.step === "deleting"));

/** One question at a time: asking about a semester leaves the question on any other. */
export const askToDelete = (deletes: SemesterDeletes, id: string): SemesterDeletes => ({
  ...withoutQuestions(deletes),
  [id]: { step: "asking", count: null },
});

/** Does nothing when the question is gone, so a late count can't bring it back. */
export const changeDelete = (
  deletes: SemesterDeletes,
  id: string,
  change: Partial<SemesterDelete>,
): SemesterDeletes => {
  const entry = deletes[id];
  return entry ? { ...deletes, [id]: { ...entry, ...change } } : deletes;
};

export const endDelete = (deletes: SemesterDeletes, id: string): SemesterDeletes =>
  Object.fromEntries(Object.entries(deletes).filter(([key]) => key !== id));

/**
 * What Escape, Back or a click outside leaves. Only listed semesters count: the list drops one as
 * its delete is sent, and offline that write never settles.
 */
export const dismissTarget = (
  semesters: readonly { id: string }[],
  deletes: SemesterDeletes,
): "question" | "nothing" | "dialog" => {
  const steps = semesters.flatMap(({ id }) => deletes[id]?.step ?? []);
  if (steps.some((step) => step !== "deleting")) return "question";
  return steps.length > 0 ? "nothing" : "dialog";
};
