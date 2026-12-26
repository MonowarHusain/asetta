import { useAuth } from "../contexts/AuthContext";
import UserSettings from "../components/settings/UserSettings";
import Head from "next/head";
import { getDashboardLayout } from "../components/layout/DashboardLayout";
import LogoutQuestion from "../components/layout/LogoutQuestion";
import { useLogout } from "../hooks/useLogout";
import type { PageWithLayout } from "../types/page";

const SettingsPage: PageWithLayout = () => {
  const { user } = useAuth();
  const { requestLogout, isAsking, cancel, confirm } = useLogout();

  // The layout shows the page only to someone signed in
  if (!user) {
    return null;
  }

  return (
    <>
      <Head>
        <title>Settings | Asetta</title>
        <meta name="description" content="Manage your account settings and preferences" />
      </Head>
      {/* One column in the middle at every width, as settings pages are. The bottom padding leaves
          room for the save bar under the last row */}
      <div className="mx-auto max-w-2xl pb-12 lg:pt-6">
        <h1 className="mb-8 text-title text-foreground">Settings</h1>
        <UserSettings user={user} onLogout={requestLogout} />
      </div>
      <LogoutQuestion isOpen={isAsking} onCancel={cancel} onConfirm={confirm} />
    </>
  );
};

SettingsPage.getLayout = getDashboardLayout;

export default SettingsPage;
