import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SemesterTabsProps } from "@/types/course";
import { APP_SHELL_ID } from "../../constants/appShell";
import { useLogout } from "../../hooks/useLogout";
import { getFromLocalStorage, setToLocalStorage } from "../../utils/localStorage";
import SemesterTabs from "../assessment/SemesterTabs";
import { Button } from "../ui/button";
import BottomNav from "./BottomNav";
import LogoutQuestion from "./LogoutQuestion";
import type { NavigationProps, SidebarCourses } from "./navigation";
import SaveNotice from "./SaveNotice";
import Sidebar from "./Sidebar";
import UserMenu from "./UserMenu";

interface AppShellProps extends NavigationProps {
  semester: SemesterTabsProps;
  courses: SidebarCourses;
  children: ReactNode;
}

/**
 * Every signed-in page's frame. From `lg` up, the sidebar; below it, a bar with the account (and,
 * inside the dashboard, the semester and "Add") and the bottom bar, which is the way between pages.
 * Only DashboardLayout renders it, which stays mounted from page to page, and so does this.
 */
const AppShell = ({ activeTab, onSelectTab, semester, courses, children }: AppShellProps) => {
  const { requestLogout, isAsking, cancel, confirm } = useLogout();
  const inDashboard = activeTab !== null;
  // Pages show a loading screen first, so this only ever runs in the browser
  const [isCollapsed, setIsCollapsed] = useState(() =>
    getFromLocalStorage<boolean>("sidebarCollapsed", false),
  );

  const handleToggleSidebar = () => {
    setToLocalStorage("sidebarCollapsed", !isCollapsed);
    setIsCollapsed(!isCollapsed);
  };

  return (
    <div
      id={APP_SHELL_ID}
      className={cn(
        "group/shell min-h-safe-screen bg-background has-[[data-bottom-notice]]:[--notice-lift:4.5rem] max-sm:has-[[data-bottom-notice]]:[--notice-lift:6.75rem] lg:flex",
        // Its gutter, its padding, and a row of icons or of names
        isCollapsed ? "[--sidebar-width:5.5rem]" : "[--sidebar-width:16.5rem]",
      )}
    >
      <Sidebar
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        semester={semester}
        courses={courses}
        onLogout={requestLogout}
        isCollapsed={isCollapsed}
        onToggle={handleToggleSidebar}
      />

      {/* mt-safe clears a device notch in standalone mode; it is 0 in browsers */}
      <header className="mt-safe pl-safe pr-safe flex min-h-14 items-center gap-2 pt-3 lg:hidden">
        {inDashboard && <SemesterTabs {...semester} />}
        <div className="flex-1" />
        {inDashboard && (
          <Button
            type="button"
            size="icon"
            onClick={() => onSelectTab("add")}
            aria-label="Add assessment"
          >
            <Plus aria-hidden />
          </Button>
        )}
        <UserMenu semesterId={semester.activeSemester?.id} onLogout={requestLogout} />
      </header>

      <div className="pl-safe pr-safe min-w-0 flex-1 pt-4 pb-24 group-has-[[data-save-notice]]/shell:pb-40 lg:p-4 lg:group-has-[[data-save-notice]]/shell:pb-20">
        {children}
      </div>

      <BottomNav activeTab={activeTab} onSelectTab={onSelectTab} />
      <SaveNotice />
      <LogoutQuestion isOpen={isAsking} onCancel={cancel} onConfirm={confirm} />
    </div>
  );
};

export default AppShell;
