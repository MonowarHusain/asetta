import { useId } from "react";
import { Button } from "../ui/button";

interface MergeQuestionProps {
  course: string;
  isMerging: boolean;
  onMerge: () => void;
  onCancel: () => void;
}

/** In-card confirmation before renaming a course joins it with another. */
const MergeQuestion = ({ course, isMerging, onMerge, onCancel }: MergeQuestionProps) => {
  const questionId = useId();

  return (
    <div role="group" aria-labelledby={questionId} className="mt-3">
      <p id={questionId} role="alert" className="font-medium text-foreground wrap-anywhere">
        Merge into {course}?
      </p>
      <div className="mt-2 flex gap-2">
        <Button
          type="button"
          aria-disabled={isMerging || undefined}
          onClick={() => {
            if (!isMerging) onMerge();
          }}
        >
          {isMerging ? "Merging..." : "Merge"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-disabled={isMerging || undefined}
          onClick={() => {
            if (!isMerging) onCancel();
          }}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
};

export default MergeQuestion;
