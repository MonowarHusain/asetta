import { useEffect } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { useAuth } from "../contexts/AuthContext";
import { OnboardingProvider } from "../contexts/OnboardingContext";
import { OnboardingFlow, loadUploadStep } from "../components/onboarding/OnboardingFlow";
import { useOnboardingResume } from "../hooks/useOnboardingResume";
import LoadErrorScreen from "../components/ui/LoadErrorScreen";
import LoadingScreen from "../components/ui/LoadingScreen";

export default function OnboardingPage() {
  const { user, loading, userDocError } = useAuth();
  const router = useRouter();
  const saved = useOnboardingResume(loading || userDocError ? null : user);

  useEffect(() => {
    if (loading || user) return;
    router.replace({ pathname: "/login", query: { redirect: router.asPath } });
  }, [user, loading, router]);

  useEffect(() => {
    // A failed fetch is retried, and shown, by the step's own load
    if (user) loadUploadStep().catch(() => {});
  }, [user]);

  if (loading || !user) {
    return <LoadingScreen />;
  }

  // Never onboarding over a user doc that couldn't be read: finishing would overwrite it
  const loadError = userDocError ?? saved.error;
  if (loadError) {
    return <LoadErrorScreen error={loadError} />;
  }

  if (saved.loading) {
    return <LoadingScreen />;
  }

  return (
    <>
      <Head>
        <title>Get started | Asetta</title>
        <meta
          name="description"
          content="Add your semester and course outlines, and choose your email reminders."
        />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <OnboardingProvider resume={saved.resume}>
        <div className="min-h-screen bg-background">
          <OnboardingFlow />
        </div>
      </OnboardingProvider>
    </>
  );
}
