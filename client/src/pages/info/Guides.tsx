import { useLocation, useSearch } from "wouter";
import { BookOpen, Clapperboard } from "lucide-react";
import Workflows from "@/pages/tools/Workflows";
import Learn from "@/pages/info/Learn";

/**
 * Guides (/guides): editor recipes and how Kinora's colour works, as two tabs
 * of one page. /workflows and /learn land on the matching tab.
 */
export default function Guides() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const tab = new URLSearchParams(search).get("tab") === "learn" ? "learn" : "editors";
  const tabs = [
    { id: "editors", label: "Editor guides", icon: Clapperboard },
    { id: "learn", label: "How Kinora works", icon: BookOpen },
  ] as const;
  return (
    <div>
      <div className="guides-tabs looks-chips" role="tablist" aria-label="Guides">
        {tabs.map(t => {
          const Icon = t.icon;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`looks-chip ${tab === t.id ? "on" : ""}`}
              onClick={() => navigate(t.id === "learn" ? "/guides?tab=learn" : "/guides", { replace: true })} data-testid={`guides-tab-${t.id}`}>
              <Icon className="h-4 w-4" aria-hidden /> {t.label}
            </button>
          );
        })}
      </div>
      {tab === "learn" ? <Learn /> : <Workflows />}
    </div>
  );
}
