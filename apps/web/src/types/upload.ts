export interface UploadFormProps {
  semesterId: string;
  courseColors: Record<string, string>;
}

export type UploadStatus =
  "idle" | "uploading" | "success" | "error" | "rate_limited" | "daily_quota_exceeded";

/**
 * Why a file added nothing: its pages hold no text, it couldn't be opened, reading or saving it
 * failed on our side, or it wasn't a PDF and was never sent.
 */
export type UnreadReason = "no_text" | "damaged" | "try_again" | "not_pdf";

export interface UnreadFile {
  name: string;
  reason: UnreadReason;
}

interface DueAt {
  dueDate: string;
  /** Padded 24-hour HH:MM. */
  dueTime: string;
}

/** An assessment the semester already had, which an upload found on another date. */
export interface MovedAssessment {
  /** The one the semester already had. A move changes its date and nothing else. */
  id: string;
  courseName: string;
  assignmentName: string;
  from: DueAt;
  to: DueAt;
  /** What the upload added on the outline's date. A move deletes it. */
  copy: { id: string; weight: number };
}

/** What the student answered: both dates stay, or what the move did. */
export type MovesAnswer = "kept" | { moved: MovedAssessment[]; notMoved: MovedAssessment[] };

export interface ExtractionResult {
  processedFiles: number;
  /** Assessments added. */
  totalAssessments: number;
  /** Assessments found that the semester already had, so they weren't added again. */
  alreadyThere?: number;
  /** Added assessments the outline gave no clear date for. */
  datesToCheck?: number;
  /** The added assessments, by course. */
  courseBreakdown?: Array<{
    courseName: string;
    assessmentCount: number;
  }>;
  processingTime?: number;
  /** Assessments found on another date than the semester has. Each is on both until the student answers. */
  moves?: MovedAssessment[];
  /** Set in the browser once the student has answered about `moves`. */
  movesAnswer?: MovesAnswer;
}
