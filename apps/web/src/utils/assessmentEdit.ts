import { MAX_YEAR, MIN_YEAR } from "../lib/upload/normalize";
import type { Assessment, AssessmentStatus } from "../types/assessment";
import { validateCourseName } from "./courseName";
import { matchingCourse } from "./courseSuggestions";
import { isDirty, unsavedEdits } from "./formEdits";
import { parseNumberInput } from "./numberInput";

/** The add or edit form as typed. The weight stays text, so "12." doesn't turn into "12" mid-word. */
export interface EditValues {
  assignmentName: string;
  courseName: string;
  dueDate: string;
  dueTime: string;
  weight: string;
  isBonus: boolean;
  status: AssessmentStatus;
}

/**
 * What the form writes: never the rest of the row's data (its `id`), which the rules refuse.
 * `dueDate` is omitted when the student leaves a flagged assessment's date unset.
 */
export type EditFields = Omit<EditValues, "weight" | "dueDate"> & {
  dueDate?: string;
  weight: number;
};

export type EditErrors = Partial<Record<keyof EditValues, string>>;

export const editValues = (assessment: Assessment): EditValues => ({
  assignmentName: assessment.assignmentName,
  courseName: assessment.courseName,
  dueDate: assessment.needsReview ? "" : assessment.dueDate,
  dueTime: assessment.dueTime,
  weight: String(assessment.weight),
  isBonus: assessment.isBonus ?? false,
  status: assessment.status,
});

/** A new assessment's form. The weight is empty, so nobody saves a 0 they never saw. */
export const emptyValues = (dueDate: string): EditValues => ({
  assignmentName: "",
  courseName: "",
  dueDate,
  dueTime: "23:59",
  weight: "",
  isBonus: false,
  status: "Not started",
});

/** True when the add form differs from a fresh form for `day`. */
export function hasUnsavedAdd(values: EditValues, day = ""): boolean {
  return isDirty(values, emptyValues(day));
}

/** True when the edit form differs from the assessment values it opened with. */
export function hasUnsavedEdit(values: EditValues, opened: Assessment): boolean {
  return isDirty(values, editValues(opened));
}

/** The errors left once the fields in `edit` are being fixed. */
export const withoutErrors = (errors: EditErrors, edit: Partial<EditValues>): EditErrors =>
  Object.fromEntries(Object.entries(errors).filter(([name]) => !(name in edit)));

/**
 * The fields to save, or why each wrong one can't be. `original` is the assessment as it was when
 * the form opened (null for a new one); for an edit, `courses` come from `coursesForEdit`.
 * `isDateHalfTyped` catches a native date input whose value is "" because the student only filled
 * in part of it.
 */
export function checkEdit(
  values: EditValues,
  original: Assessment | null,
  courses: string[],
  isDateHalfTyped = false,
): { fields: EditFields } | { errors: EditErrors } {
  const errors: EditErrors = {};
  const assignmentName = values.assignmentName.trim();
  if (!assignmentName) errors.assignmentName = "Enter a name";

  const courseError = validateCourseName(values.courseName);
  if (courseError) errors.courseName = courseError;

  if (!values.dueDate) {
    if (original?.needsReview) {
      if (isDateHalfTyped) errors.dueDate = "Finish the date, or clear it";
    } else {
      errors.dueDate = "Pick a date";
    }
  } else {
    const year = Number(values.dueDate.split("-")[0]);
    if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
      errors.dueDate = `Enter a year from ${MIN_YEAR} to ${MAX_YEAR}`;
    }
  }
  if (!values.dueTime) errors.dueTime = "Pick a time";

  const isUntouched = original !== null && values.weight === String(original.weight);
  const typedWeight = values.weight.trim() === "" ? 0 : parseNumberInput(values.weight);
  const weight = isUntouched ? original.weight : (typedWeight ?? NaN);
  if (!isUntouched && !(weight >= 0 && weight <= 100)) {
    errors.weight = "Enter a weight from 0 to 100";
  }

  if (Object.keys(errors).length > 0) return { errors };
  const { dueDate, ...rest } = values;
  return {
    fields: {
      ...rest,
      ...(dueDate ? { dueDate } : {}),
      // An untouched name or course is saved as it is: trimming one, or matching the other to a
      // course spelled almost the same, would count as a change
      assignmentName:
        values.assignmentName === original?.assignmentName ? values.assignmentName : assignmentName,
      courseName:
        values.courseName === original?.courseName
          ? values.courseName
          : (matchingCourse(courses, values.courseName) ?? values.courseName.trim()),
      weight,
    },
  };
}

type RemovedEditField = "isBonus" | "bestOf" | "needsReview" | "dateAsWritten";

export interface EditChanges {
  set: Partial<Omit<EditFields, "isBonus">> & { isBonus?: true };
  remove: RemovedEditField[];
}

/**
 * What saving an edit writes and removes, or null when nothing changed. `opened` is the assessment
 * as the form opened with it, not the live one: a field that changed elsewhere since then would
 * look like the student's edit and be put back. A flagged date opens empty, so choosing any day
 * confirms it, even the placeholder day already stored.
 */
export function editChanges(fields: EditFields, opened: Assessment): EditChanges | null {
  const { isBonus, ...set } = unsavedEdits<Required<EditFields>>(fields, {
    ...editValues(opened),
    weight: opened.weight,
  });
  const remove: RemovedEditField[] = [];
  // Bonus work cannot belong to a best-of group
  if (isBonus !== undefined) remove.push(isBonus ? "bestOf" : "isBonus");
  if (set.dueDate) remove.push("needsReview", "dateAsWritten");
  if (Object.keys(set).length === 0 && remove.length === 0) return null;
  return { set: { ...set, ...(isBonus ? { isBonus: true } : {}) }, remove };
}
