import { useId, useLayoutEffect, useState, type ComponentProps } from "react";
import { CircleAlert, Loader2 } from "lucide-react";
import type { Assessment } from "@/types/assessment";
import {
  checkEdit,
  editChanges,
  editValues,
  hasUnsavedEdit,
  withoutErrors,
  type EditChanges,
  type EditErrors,
  type EditValues,
} from "../../../utils/assessmentEdit";
import { outlineDateText } from "../../../utils/urgency";
import AssessmentFields, { fieldId } from "../../forms/AssessmentFields";
import { Alert, AlertDescription } from "../../ui/alert";
import { Button } from "../../ui/button";

interface AssessmentEditFormProps {
  assessment: Assessment;
  /** The courses to offer (`coursesForEdit`). */
  courses: string[];
  courseColors: Record<string, string>;
  showWeight: boolean;
  /** Writes what changed; a rejection keeps the form open with what was typed. */
  onSave: (changes: EditChanges) => Promise<void>;
  onClose: () => void;
  /** Told when typed text appears or goes; false once the form closes. Pass a stable function. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Keep the form open on Escape when it holds unsaved changes (used in DayDialog). */
  keepDirtyOnEscape?: boolean;
}

/**
 * Editing an assessment, in its place in the list: the row opens into a labeled form on a raised
 * card, so it reads as the one thing being worked on. Enter saves, Escape cancels.
 */
const AssessmentEditForm = ({
  assessment,
  courses,
  courseColors,
  showWeight,
  onSave,
  onClose,
  onDirtyChange,
  keepDirtyOnEscape = false,
}: AssessmentEditFormProps) => {
  const id = useId();
  // The prop is live: compared with it, a field changed elsewhere would look like an edit
  const [opened] = useState(assessment);
  const [values, setValues] = useState(() => editValues(opened));
  const [errors, setErrors] = useState<EditErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const dirty = hasUnsavedEdit(values, opened);
  // A plain effect can run after the next click, which would still close the dialog over the text
  useLayoutEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const handleChange = (edit: Partial<EditValues>) => {
    setValues((prev) => ({ ...prev, ...edit }));
    setErrors((prev) => withoutErrors(prev, edit));
  };

  const handleSubmit: ComponentProps<"form">["onSubmit"] = async (e) => {
    e.preventDefault();
    const dateInput = document.getElementById(fieldId(id, "dueDate"));
    // A partly typed date reads as "", which would save a flagged assessment without it
    const isDateHalfTyped = dateInput instanceof HTMLInputElement && dateInput.validity.badInput;
    const result = checkEdit(values, opened, courses, isDateHalfTyped);
    if ("errors" in result) {
      setErrors(result.errors);
      document.getElementById(fieldId(id, Object.keys(result.errors)[0]))?.focus();
      return;
    }
    const changes = editChanges(result.fields, opened);
    if (!changes) {
      onClose();
      return;
    }
    setIsSaving(true);
    setSaveFailed(false);
    try {
      await onSave(changes);
      onClose();
    } catch (error) {
      console.error("Error updating assessment:", error);
      setSaveFailed(true);
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (keepDirtyOnEscape && dirty) return;
        onClose();
      }}
      noValidate
      aria-label={`Edit ${opened.assignmentName}`}
      className="rounded-card card-p-5 bg-card shadow-lg ring-1 ring-foreground/10 motion-safe:animate-fade-in"
    >
      <AssessmentFields
        idPrefix={id}
        values={values}
        errors={errors}
        onChange={handleChange}
        courses={courses}
        courseColors={courseColors}
        hidden={showWeight ? [] : ["weight"]}
        dateHint={opened.needsReview ? outlineDateText(opened) : undefined}
        autoFocus
      />

      {saveFailed && (
        <Alert variant="destructive" className="mt-4">
          <CircleAlert aria-hidden />
          <AlertDescription>Your changes weren&apos;t saved. Try again.</AlertDescription>
        </Alert>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving && <Loader2 className="motion-safe:animate-spin" aria-hidden />}
          {isSaving ? "Saving..." : "Save changes"}
        </Button>
      </div>
    </form>
  );
};

export default AssessmentEditForm;
