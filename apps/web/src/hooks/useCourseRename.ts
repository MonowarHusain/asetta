import { useState, useCallback } from "react";
import { writeBatch, getDocsFromServer, query, orderBy, getDoc, doc } from "firebase/firestore";
import { db } from "../lib/firestore";
import { useAuth } from "../contexts/AuthContext";
import {
  getAssessmentsRef,
  getAssessmentDocRef,
  getCoursePreferencesDocRef,
} from "../lib/firebaseUtils";
import { mergeCoursePreferences } from "../utils/coursePreferences";
import { validateCourseName } from "../utils/courseName";
import { assessmentFromDoc } from "../utils/semesterAssessments";
import { planCourseRename } from "../utils/courseRename";
import { settle } from "./pendingWrites";

interface UseCourseRenameOptions {
  onSuccess?: (oldName: string, newName: string) => void;
  onMergeQuestion?: (course: string) => void;
  onError?: (error: string) => void;
}

interface UseCourseRenameReturn {
  renameCourse: (oldName: string, newName: string, isAgreed?: boolean) => Promise<void>;
  isRenaming: boolean;
  error: string | null;
}

export const useCourseRename = (
  semesterId: string,
  options: UseCourseRenameOptions = {},
): UseCourseRenameReturn => {
  const { user } = useAuth();
  const { onSuccess, onMergeQuestion, onError } = options;
  const [isRenaming, setIsRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const renameCourse = useCallback(
    async (oldName: string, newName: string, isAgreed = false) => {
      if (!user || !semesterId) {
        const errorMsg = "User not authenticated or semester not selected";
        setError(errorMsg);
        onError?.(errorMsg);
        return;
      }

      const validationError = validateCourseName(newName.trim());
      if (validationError) {
        setError(validationError);
        onError?.(validationError);
        return;
      }

      const trimmedNewName = newName.trim();

      if (oldName === trimmedNewName) {
        const errorMsg = "New course name must be different from current name";
        setError(errorMsg);
        onError?.(errorMsg);
        return;
      }

      setIsRenaming(true);
      setError(null);

      try {
        const assessmentsRef = getAssessmentsRef(user.uid, semesterId);
        // The preferences doc's ID comes from the course name, so the doc moves to the new ID
        const oldPrefsRef = getCoursePreferencesDocRef(user.uid, semesterId, oldName);
        const newPrefsRef = getCoursePreferencesDocRef(user.uid, semesterId, trimmedNewName);

        // A failed read fails the rename, or a course would lose its color and target
        const [snapshot, oldPrefsDoc, newPrefsDoc] = await Promise.all([
          // Sorted so that it is a query of its own: the live listener answers the plain one at
          // once, and after sleep it can be behind. From the server, so an offline copy can't
          // decide a merge.
          getDocsFromServer(query(assessmentsRef, orderBy("courseName"))),
          getDoc(oldPrefsRef),
          getDoc(newPrefsRef),
        ]);

        const plan = planCourseRename(
          snapshot.docs.map((found) => assessmentFromDoc(found.id, found.data())),
          oldName,
          trimmedNewName,
          isAgreed,
          () => doc(assessmentsRef).id,
        );
        if ("ask" in plan) {
          onMergeQuestion?.(plan.ask);
          return;
        }

        const batch = writeBatch(db);
        for (const { id, ...fields } of plan.moves) {
          batch.update(getAssessmentDocRef(user.uid, semesterId, id), {
            ...fields,
            updatedAt: new Date(),
          });
        }

        if (oldPrefsDoc.exists()) {
          // A preferences doc outlives its course's last assessment, so one alone isn't a course
          const existing = plan.joinsCourse ? newPrefsDoc.data() : undefined;
          batch.set(newPrefsRef, mergeCoursePreferences(existing, oldPrefsDoc.data()));
          batch.delete(oldPrefsRef);
        }

        await settle(batch.commit(), trimmedNewName);

        onSuccess?.(oldName, trimmedNewName);
      } catch (err) {
        console.error("Error renaming course:", err);
        const errorMsg = "Couldn't rename the course. Check your connection and try again.";
        setError(errorMsg);
        onError?.(errorMsg);
      } finally {
        setIsRenaming(false);
      }
    },
    [user, semesterId, onSuccess, onMergeQuestion, onError],
  );

  return {
    renameCourse,
    isRenaming,
    error,
  };
};
