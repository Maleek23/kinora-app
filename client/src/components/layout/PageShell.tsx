import type { ReactNode } from "react";
import { Footer } from "@/components/layout/Footer";

const WIDTHS: Record<string, string> = {
  md: "max-w-3xl",
  lg: "max-w-5xl",
  xl: "max-w-7xl",
};

interface PageShellProps {
  /** Small icon shown above the title. */
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Buttons/links shown under the subtitle. */
  actions?: ReactNode;
  /** Optional content rendered to the right of the hero (e.g. usage status). */
  aside?: ReactNode;
  width?: "md" | "lg" | "xl";
  children: ReactNode;
  className?: string;
}

/**
 * The single page frame used across Kinora.
 * Keeps hero spacing, background texture, max-width and footer identical everywhere.
 */
export function PageShell({
  icon: _icon,
  title,
  subtitle,
  actions,
  aside,
  width = "xl",
  children,
  className = "",
}: PageShellProps) {
  return (
    <div className="relative min-h-screen bg-background">
      <main className={`relative z-10 mx-auto px-4 md:px-6 py-8 md:py-12 ${WIDTHS[width]} ${className}`}>
        <header className="mb-10 max-w-3xl space-y-4">
          {/* One heading style across Kinora (.k-title). The app shell's bar holds
              the page's h1, so the title here is the h2 under it. The icon prop is
              kept for callers but no longer drawn: titles carry no decorative icon. */}
          <div className="min-w-0">
            <h2 className="k-title">{title}</h2>
            {subtitle && <p className="k-lede">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-3 pt-1">{actions}</div>}
          {aside && <div className="pt-2">{aside}</div>}
        </header>
        {children}
      </main>

      <Footer />
    </div>
  );
}

export default PageShell;
