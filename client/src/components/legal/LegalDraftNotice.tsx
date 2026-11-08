/**
 * Shown at the top of every legal page until a lawyer has reviewed it.
 * Remove the component from a page only when its text is final.
 */
export function LegalDraftNotice() {
  return (
    <div
      role="note"
      data-testid="legal-draft-notice"
      className="rounded-[var(--radius-card)] border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm"
    >
      <strong className="font-medium">Draft — pending legal review.</strong>{" "}
      <span className="text-muted-foreground">
        This page is a plain-language starting point and may change before it is final. Questions? See{" "}
        <a href="/help#contact" className="underline">Support</a>.
      </span>
    </div>
  );
}
