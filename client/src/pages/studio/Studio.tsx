import { Link } from "wouter";
import Tool from "@/pages/tools/Tool";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/components/layout/ThemeProvider";
import { Moon, Sun } from "lucide-react";

/**
 * Studio is the instrument surface: its own slim top bar, then the pipeline
 * desk (rail / working area / readouts) rendered by Tool.
 */
export default function Studio() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="studio-shell">
      <header className="studio-top">
        <Link href="/studio">
          <span className="studio-mark">Chroma</span>
        </Link>
        <nav aria-label="Sections">
          <Link href="/studio">Studio</Link>
          <Link href="/dashboard">Dashboard</Link>
          <Link href="/upgrade">Pricing</Link>
        </nav>
        <span className="flex-1" />
        <span className="studio-meta">{user?.tier ?? "free"} · local</span>
        <button
          type="button"
          onClick={toggleTheme}
          className="studio-icon"
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
      </header>
      <Tool embedded />
    </div>
  );
}
