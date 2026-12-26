import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { getDocsFromServer } from "firebase/firestore";
import { getAssessmentsRef, getSemestersRef } from "../lib/firebaseUtils";
import type { OnboardingResume } from "../types/onboarding";
import { assessmentFromDoc, courseNames } from "../utils/semesterAssessments";
import { semesterFromDoc, semesterToOpen, sortSemesters } from "../utils/semesterOrder";
import { userDocErrorKind, type UserDocError } from "../utils/userDoc";

interface ResumeRead {
  uid: string;
  resume: OnboardingResume | null;
  error: UserDocError | null;
}

/** Null when the account has no semester. Asks the server: offline, the cache's empty list would look like none. */
export async function readOnboardingResume(uid: string): Promise<OnboardingResume | null> {
  const semesters = await getDocsFromServer(getSemestersRef(uid));
  const semester = semesterToOpen(
    sortSemesters(semesters.docs.map((docSnap) => semesterFromDoc(docSnap.id, docSnap.data()))),
    // Not the one last opened on the dashboard: the newest is the one onboarding made
    null,
  );
  if (!semester) return null;

  const snapshot = await getDocsFromServer(getAssessmentsRef(uid, semester.id));
  const assessments = snapshot.docs.map((docSnap) => assessmentFromDoc(docSnap.id, docSnap.data()));
  return {
    semesterId: semester.id,
    semesterName: typeof semester.name === "string" ? semester.name : "",
    courses: courseNames(assessments).map((courseName) => ({
      courseName,
      assessmentCount: assessments.filter((a) => a.courseName === courseName).length,
    })),
  };
}

export function useOnboardingResume(user: User | null) {
  const [read, setRead] = useState<ResumeRead | null>(null);
  // Read again after an account or connection error, or an old answer could bring back step 1
  if (!user && read) setRead(null);

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    let cancelled = false;
    readOnboardingResume(uid).then(
      (resume) => {
        if (!cancelled) setRead({ uid, resume, error: null });
      },
      (error) => {
        if (cancelled) return;
        console.error("Could not read the semester to go on with:", error);
        setRead({ uid, resume: null, error: userDocErrorKind(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [user]);

  const current = user && read?.uid === user.uid ? read : null;
  return {
    loading: user !== null && current === null,
    resume: current?.resume ?? null,
    error: current?.error ?? null,
  };
}
