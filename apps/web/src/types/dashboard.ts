import type { DashboardStats } from "../utils/semesterAssessments";
import { Assessment } from "./assessment";
import { CourseStats } from "./course";
import type { Semester } from "./semester";

export interface DashboardData {
  semesters: Semester[];
  selectedSemester: string;
  selectedSemesterId: string;
  assessments: Assessment[];
  courses: CourseStats[];
  availableCourses: string[];
  error: string | null;
  semestersFailed: boolean;
  openSemesters: () => void;
  stats: DashboardStats;
  /** Explicitly stored "#RRGGBB" colors only; resolve with resolveCourseColor(map[name], name). */
  courseColors: Record<string, string>;
  setCourseColor: (courseName: string, color: string) => Promise<void>;
  /** Each course's target grade, as stored; resolve with resolveTargetGrade(map[name]). */
  courseTargets: Record<string, number>;
  setCourseTarget: (courseName: string, targetGrade: number) => Promise<void>;
}
