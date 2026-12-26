import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import { User, onAuthStateChanged, signOut } from "firebase/auth";
import { clearDeviceData, leavePage } from "../lib/deviceData";
import { auth } from "../lib/firebase";
import { AuthContextType } from "../types/context";
import { useUserDoc } from "../hooks/useUserDoc";
import { userDocValues } from "../utils/userDoc";

const logout = async () => {
  await signOut(auth);
};

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  userDocError: null,
  ...userDocValues(undefined),
  onboardingStatus: null,
  logout,
});

export const useAuth = () => useContext(AuthContext);

/**
 * The signed-in user and their user doc. The doc is read once, live (useUserDoc), and everything
 * the app shows from it (profile, display preferences, notification settings, onboarding status
 * and choices, the confirmed notification address) derives from that one read.
 */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const userDoc = useUserDoc(user);

  useEffect(() => {
    let signedInAs: string | null = null;
    let clearing = Promise.resolve();
    return onAuthStateChanged(auth, (usr) => {
      if (signedInAs !== null && usr?.uid !== signedInAs) {
        // Still loading, so no page starts a move of its own while this one leaves
        signedInAs = null;
        setAuthLoading(true);
        setUser(null);
        // Another account signed in from another tab: that tab cleared the device already
        void leavePage(usr === null);
        return;
      }
      signedInAs = usr?.uid ?? null;
      if (!usr) {
        // Also finishes a clean-up that a closed tab cut short
        clearing = clearDeviceData();
        setUser(null);
        setAuthLoading(false);
        return;
      }
      // A sign-in right after the page opens waits, or the clean-up would take the new session's data
      void clearing.then(() => {
        if (signedInAs !== usr.uid) return;
        setUser(usr);
        setAuthLoading(false);
      });
    });
  }, []);

  const value = useMemo<AuthContextType>(() => {
    const docReady = user !== null && !userDoc.loading && userDoc.error === null;
    const values = userDocValues(userDoc.data);
    return {
      user,
      loading: authLoading || userDoc.loading,
      userDocError: userDoc.error,
      ...values,
      onboardingStatus: docReady ? values.onboardingStatus : null,
      logout,
    };
  }, [user, authLoading, userDoc]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
