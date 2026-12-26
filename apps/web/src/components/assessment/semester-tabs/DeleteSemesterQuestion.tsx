import { useEffect, useId, useRef } from "react";
import { deleteQuestion, type SemesterDelete } from "@/utils/semesterDelete";
import { Button } from "../../ui/button";

interface DeleteSemesterQuestionProps {
  name: string;
  deletion: SemesterDelete;
  onCancel: () => void;
  onConfirm: () => void;
}

/** A semester's row turned into the question before it is deleted. */
const DeleteSemesterQuestion = ({
  name,
  deletion,
  onCancel,
  onConfirm,
}: DeleteSemesterQuestionProps) => {
  const { step, count } = deletion;
  const isDeleting = step === "deleting";
  const groupRef = useRef<HTMLDivElement>(null);
  const questionId = useId();

  // On the question, not on Delete: a held Enter would go through it. Again as the delete starts,
  // because the button that had the focus is disabled then
  useEffect(() => {
    if (step !== "failed") groupRef.current?.focus();
  }, [step]);

  return (
    <div
      ref={groupRef}
      tabIndex={-1}
      role="group"
      aria-labelledby={questionId}
      className="min-w-0 flex-1 outline-hidden"
    >
      <p id={questionId} className="py-1 text-body font-medium text-foreground wrap-anywhere">
        {deleteQuestion(name, count)}
      </p>
      {step === "failed" && (
        <p role="alert" className="text-body text-destructive">
          The semester wasn&apos;t deleted. Check your connection and try again.
        </p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isDeleting}>
          Cancel
        </Button>
        <Button type="button" variant="destructive" onClick={onConfirm} disabled={isDeleting}>
          {isDeleting ? "Deleting..." : "Delete"}
        </Button>
      </div>
    </div>
  );
};

export default DeleteSemesterQuestion;
