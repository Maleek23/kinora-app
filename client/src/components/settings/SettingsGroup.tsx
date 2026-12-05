import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** One collapsible group on a long screen: a single row (title + one-line
 *  hint) that opens in place. Native <details>, so it works with the keyboard
 *  and screen readers and needs no state. */
export function SettingsGroup({ title, hint, open, danger, id, testId, children }: {
  title: string; hint?: string; open?: boolean; danger?: boolean; id?: string; testId?: string; children: ReactNode;
}) {
  return (
    <details className="sg dk-glass" open={open} id={id} data-testid={testId}>
      <summary className="sg-sum">
        <span className="sg-t">
          <b className={danger ? "is-danger" : undefined}>{title}</b>
          {hint && <span>{hint}</span>}
        </span>
        <ChevronDown className="sg-chev" aria-hidden="true" />
      </summary>
      <div className="sg-body">{children}</div>
    </details>
  );
}
