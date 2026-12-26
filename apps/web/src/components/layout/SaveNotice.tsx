import { useState } from "react";
import { CircleAlert, CloudOff, X } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { dismissRefused, useSaveState } from "../../hooks/pendingWrites";
import { refusedText } from "../../utils/refusedWrites";
import { Button } from "../ui/button";

/**
 * Floating notice for changes waiting on the device ("Not saved yet, you're offline.") and for
 * changes the server refused after a form closed or the tab reopened. Fixed over the bottom of the
 * page area so showing it never moves anything on screen.
 */
const SaveNotice = () => {
  const { user } = useAuth();
  const { isWaiting, refused } = useSaveState(user?.uid ?? null);
  const [wasWaiting, setWasWaiting] = useState(false);
  const [announceSaved, setAnnounceSaved] = useState(false);

  if (isWaiting !== wasWaiting) {
    setWasWaiting(isWaiting);
    setAnnounceSaved(!isWaiting && refused.length === 0);
  }
  if (refused.length > 0 && announceSaved) {
    setAnnounceSaved(false);
  }

  const refusedMessage = refusedText(refused);
  const hasVisibleNotice = isWaiting || refusedMessage !== null;

  return (
    <div
      data-save-notice={hasVisibleNotice ? "" : undefined}
      className="pointer-events-none fixed right-[var(--scroll-lock-strip,0px)] bottom-[calc(3.5rem+max(1rem,env(safe-area-inset-bottom))+var(--notice-lift,0px))] left-0 z-40 flex flex-col items-center gap-2 px-4 pb-2 lg:left-[var(--sidebar-width,0px)] lg:bottom-[var(--notice-lift,0px)] lg:pb-safe"
    >
      {refusedMessage && (
        <div
          role="alert"
          className="pointer-events-auto flex max-w-full items-center gap-2 surface-16 surface-p-2.5 bg-popover px-4 shadow-lg ring-1 ring-foreground/10 motion-safe:animate-fade-in"
        >
          <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
          <p className="text-body font-medium text-destructive">{refusedMessage}</p>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={dismissRefused}
            aria-label="Dismiss"
            className="text-muted-foreground"
          >
            <X aria-hidden />
          </Button>
        </div>
      )}

      {/* Always mounted so screen readers announce status changes */}
      <div role="status" className={isWaiting ? undefined : "sr-only"}>
        {isWaiting ? (
          <div className="flex max-w-full items-center gap-2 surface-16 surface-p-2.5 bg-popover px-4 shadow-lg ring-1 ring-foreground/10 motion-safe:animate-fade-in">
            <CloudOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="text-body text-muted-foreground">
              Not saved yet, you&apos;re offline.
            </span>
          </div>
        ) : announceSaved ? (
          "Your changes are saved."
        ) : null}
      </div>
    </div>
  );
};

export default SaveNotice;
