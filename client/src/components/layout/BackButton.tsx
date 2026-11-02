import { ArrowLeft } from "lucide-react";
import { useLocation } from "wouter";
import { goBack } from "@/lib/nav-history";

/** One back control for every inner page: steps back in history when that stays in Kinora, else goes to `fallback`. */
export function BackButton({ fallback = "/", label = "Back", className = "" }: { fallback?: string; label?: string; className?: string }) {
  const [, navigate] = useLocation();
  return (
    <button
      type="button"
      onClick={() => goBack(navigate, fallback)}
      aria-label={label}
      title={label}
      data-testid="nav-back"
      className={`-ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${className}`}
    >
      <ArrowLeft className="h-5 w-5" />
    </button>
  );
}
