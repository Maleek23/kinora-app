import type { ReactNode } from "react";

/** One numbered section of a legal page. */
export function LegalSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="space-y-2 border-t border-border pt-5">
      <h2 className="k-section-title">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground [&_a]:underline [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}
