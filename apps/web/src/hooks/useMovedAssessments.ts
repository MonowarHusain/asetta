import { useCallback, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { answeredResult } from "../lib/upload/moved";
import type { ExtractionResult } from "../types/upload";
import { moveAssessments } from "./assessmentMoves";

export type MoveState = "asking" | "moving" | "failed";

export function useMovedAssessments(
  semesterId: string,
  result: ExtractionResult | null,
  onAnswer: (asked: ExtractionResult, answered: ExtractionResult) => void,
): { state: MoveState; move: () => Promise<void>; keep: () => void } {
  const { user } = useAuth();
  const [status, setStatus] = useState<{ asked: ExtractionResult; state: MoveState } | null>(null);
  const movingFor = useRef<ExtractionResult | null>(null);

  const state: MoveState = status && status.asked === result ? status.state : "asking";

  const move = useCallback(async () => {
    if (!user || !result?.moves?.length || result.movesAnswer) return;
    if (movingFor.current === result) return;

    movingFor.current = result;
    setStatus({ asked: result, state: "moving" });
    try {
      const movedIds = await moveAssessments(user, semesterId, result.moves);
      onAnswer(result, answeredResult(result, movedIds));
    } catch (error) {
      console.error("Upload: could not move assessments", error);
      setStatus((current) =>
        current?.asked === result ? { asked: result, state: "failed" } : current,
      );
    } finally {
      if (movingFor.current === result) movingFor.current = null;
    }
  }, [user, semesterId, result, onAnswer]);

  const keep = useCallback(() => {
    if (!result?.moves?.length || result.movesAnswer) return;
    if (movingFor.current === result) return;
    onAnswer(result, answeredResult(result, "kept"));
  }, [result, onAnswer]);

  return { state, move, keep };
}
