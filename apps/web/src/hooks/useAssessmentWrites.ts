import { useMemo } from "react";
import {
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { useAuth } from "../contexts/AuthContext";
import { db } from "../lib/firestore";
import { getAssessmentDocRef, getAssessmentsRef } from "../lib/firebaseUtils";
import type { AssessmentStatus } from "../types/assessment";
import type { EditChanges, EditFields } from "../utils/assessmentEdit";
import { countOf } from "../utils/text";
import { settle } from "./pendingWrites";

export interface BestOfEdit {
  group: string | null;
  count: number;
  members: string[];
  left: string[];
}

/**
 * What a student writes to one assessment, from any tab. Each promise rejects when the write is
 * refused, so the caller can say so; the live listener shows what was saved.
 */
export function useAssessmentWrites(semesterId: string) {
  const { user } = useAuth();
  const uid = user?.uid;

  return useMemo(() => {
    const signedIn = (): string => {
      if (!uid) throw new Error("Signed out");
      return uid;
    };
    return {
      add: async ({ isBonus, ...rest }: EditFields): Promise<void> => {
        const ref = doc(getAssessmentsRef(signedIn(), semesterId));
        await settle(
          setDoc(ref, {
            ...rest,
            ...(isBonus ? { isBonus: true } : {}),
            createdAt: new Date(),
          }),
          ref,
        );
      },
      saveEdit: async (assessmentId: string, { set, remove }: EditChanges): Promise<void> => {
        const ref = getAssessmentDocRef(signedIn(), semesterId, assessmentId);
        await settle(
          updateDoc(ref, {
            ...set,
            ...Object.fromEntries(remove.map((key) => [key, deleteField()])),
            updatedAt: new Date(),
          }),
          ref,
        );
      },
      saveStatus: async (assessmentId: string, status: AssessmentStatus): Promise<void> => {
        const ref = getAssessmentDocRef(signedIn(), semesterId, assessmentId);
        await settle(
          updateDoc(ref, {
            status,
            updatedAt: serverTimestamp(),
          }),
          ref,
        );
      },
      // One batch, so the rows change together instead of one after another
      saveStatuses: async (assessmentIds: string[], status: AssessmentStatus): Promise<void> => {
        const userId = signedIn();
        const batch = writeBatch(db);
        for (const id of assessmentIds) {
          batch.update(getAssessmentDocRef(userId, semesterId, id), {
            status,
            updatedAt: serverTimestamp(),
          });
        }
        await settle(batch.commit(), countOf(assessmentIds.length, "assessment"));
      },
      saveBestOf: async ({ group, count, members, left }: BestOfEdit): Promise<void> => {
        const userId = signedIn();
        const groupKey = group ?? doc(getAssessmentsRef(userId, semesterId)).id;
        const batch = writeBatch(db);
        for (const id of members) {
          batch.update(getAssessmentDocRef(userId, semesterId, id), {
            bestOf: { group: groupKey, count },
            updatedAt: serverTimestamp(),
          });
        }
        for (const id of left) {
          batch.update(getAssessmentDocRef(userId, semesterId, id), {
            bestOf: deleteField(),
            updatedAt: serverTimestamp(),
          });
        }
        await settle(batch.commit(), "a best-of group");
      },
    };
  }, [uid, semesterId]);
}
