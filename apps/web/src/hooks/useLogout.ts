import { useCallback, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { hasUnsavedChanges } from "./pendingWrites";

/**
 * Asks before logging out when this browser still holds changes that haven't reached the server
 * (including changes waiting in another tab). Any error while checking falls through to logging
 * out, so the button always works.
 */
export function useLogout() {
  const { logout } = useAuth();
  const [isAsking, setIsAsking] = useState(false);

  const requestLogout = useCallback(async () => {
    let unsaved = false;
    try {
      unsaved = await hasUnsavedChanges();
    } catch {
      unsaved = false;
    }
    if (unsaved) {
      setIsAsking(true);
      return;
    }
    await logout();
  }, [logout]);

  const cancel = useCallback(() => {
    setIsAsking(false);
  }, []);

  const confirm = useCallback(async () => {
    setIsAsking(false);
    await logout();
  }, [logout]);

  return { requestLogout, isAsking, cancel, confirm };
}
