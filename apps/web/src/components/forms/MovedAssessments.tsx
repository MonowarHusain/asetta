import { useEffect, useId, useRef } from "react";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveCourseColor } from "../../constants/courseColors";
import type { MoveState } from "../../hooks/useMovedAssessments";
import { useNow } from "../../hooks/useNow";
import { movesAnswerText } from "../../lib/upload/moved";
import type { MovedAssessment, MovesAnswer } from "../../types/upload";
import { formatDue } from "../../utils/dateUtils";
import { countOf } from "../../utils/text";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import CourseColorDot from "../ui/CourseColorDot";

interface MovedAssessmentsProps {
  moves: MovedAssessment[];
  answer?: MovesAnswer;
  state: MoveState;
  courseColors: Record<string, string>;
  onMove: () => void;
  onKeep: () => void;
  className?: string;
}

/** Inline question and outcome for assessments an upload found on another date. */
const MovedAssessments = ({
  moves,
  answer,
  state,
  courseColors,
  onMove,
  onKeep,
  className,
}: MovedAssessmentsProps) => {
  const now = useNow();
  const questionId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const hadAnswer = useRef(Boolean(answer));

  // When an answer replaces the buttons, focus would fall back to body and break dialog keys
  useEffect(() => {
    const hasAnswer = Boolean(answer);
    if (!hadAnswer.current && hasAnswer) {
      const active = document.activeElement;
      if (
        ref.current &&
        (active === document.body || active === null || ref.current.contains(active))
      ) {
        ref.current.focus();
      }
    }
    hadAnswer.current = hasAnswer;
  }, [answer]);

  if (moves.length === 0) return null;

  if (answer) {
    const hasNotMoved = typeof answer === "object" && answer.notMoved.length > 0;
    const variant = answer === "kept" ? "default" : hasNotMoved ? "warning" : "success";
    const Icon = answer === "kept" ? Info : hasNotMoved ? CircleAlert : CircleCheck;

    return (
      <div ref={ref} tabIndex={-1} className={cn("outline-hidden", className)}>
        <Alert variant={variant}>
          <Icon aria-hidden />
          <AlertDescription className={hasNotMoved ? "text-foreground" : undefined}>
            {movesAnswerText(answer, moves, now)}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const one = moves.length === 1;
  const question = one
    ? `Did ${moves[0].assignmentName} move?`
    : `Did these ${countOf(moves.length, "assessment")} move?`;
  const explanation = one
    ? "It's on both dates for now. Moving it leaves one, on the outline's date. Its mark, notes, status and weight stay as they are."
    : "They're on both dates for now. Moving them leaves one of each, on the outline's date. Marks, notes, statuses and weights stay as they are.";
  const isMoving = state === "moving";

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-labelledby={questionId}
      className={cn("outline-hidden", className)}
    >
      <p id={questionId} role="alert" className="font-medium text-foreground wrap-anywhere">
        {question}
      </p>
      <ul className="mt-2 space-y-1.5">
        {moves.map((move) => (
          <li key={move.id} className="rounded-card card-p-3 bg-secondary/50">
            <p className="font-medium text-foreground wrap-anywhere">{move.assignmentName}</p>
            <p className="flex min-w-0 items-center gap-1.5 text-meta text-muted-foreground">
              <CourseColorDot
                color={resolveCourseColor(courseColors[move.courseName], move.courseName)}
              />
              <span className="truncate">{move.courseName}</span>
            </p>
            <p className="mt-1 text-muted-foreground">
              From {formatDue(move.from.dueDate, move.from.dueTime, now)}
            </p>
            <p className="text-foreground">To {formatDue(move.to.dueDate, move.to.dueTime, now)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-muted-foreground">{explanation}</p>
      {state === "failed" && (
        <p role="alert" className="mt-2 text-destructive">
          That didn&apos;t go through. Check your connection and try again.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          aria-disabled={isMoving || undefined}
          onClick={() => {
            if (!isMoving) onMove();
          }}
        >
          {isMoving ? "Moving..." : one ? "Move it" : `Move all ${moves.length}`}
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-disabled={isMoving || undefined}
          onClick={() => {
            if (!isMoving) onKeep();
          }}
        >
          Keep both dates
        </Button>
      </div>
    </div>
  );
};

export default MovedAssessments;
