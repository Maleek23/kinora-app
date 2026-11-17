import { useState } from "react";
import { useLocation } from "wouter";
import { KSheet } from "./KSheet";
import { IconBell, IconSearch } from "./icons";

/**
 * Top-right global actions (IA-SPEC level L0): search and the lab inbox.
 * Search opens the looks catalog with its search field focused. The inbox is
 * where developed rolls and invites will land; until those exist it says so.
 */
export function GlobalActions() {
  const [, navigate] = useLocation();
  const [inbox, setInbox] = useState(false);
  return (
    <div className="dk-gacts">
      <button
        type="button"
        className="dk-ibtn dk-glass"
        aria-label="Search looks"
        data-testid="gact-search"
        onClick={() => navigate("/looks?find=1")}
      >
        <IconSearch />
      </button>
      <button
        type="button"
        className="dk-ibtn dk-glass"
        aria-label="Lab inbox"
        data-testid="gact-inbox"
        onClick={() => setInbox(true)}
      >
        <IconBell />
      </button>
      <KSheet open={inbox} onOpenChange={setInbox} eyebrow="Lab inbox" title="Nothing new" testId="inbox-sheet">
        <div className="dk-empty dk-glass">
          <p className="dk-fine" style={{ fontSize: 13.5 }}>
            Rolls that finish developing and invites to shared rolls will show up here. Your edits and exports stay in your Library.
          </p>
        </div>
      </KSheet>
    </div>
  );
}

export default GlobalActions;
