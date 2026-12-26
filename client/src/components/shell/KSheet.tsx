import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "wouter";
import * as Dialog from "@radix-ui/react-dialog";
import { IconClose } from "./icons";

/**
 * The Darkroom sheet: slides up from the bottom on phones, and shows as a
 * centred card on tablets and desktops (see .dk-sheet in darkroom.css).
 * Radix handles focus, Escape and the scrim tap. Going to another screen (or
 * swiping back) closes it: left open, it locked the page it landed on.
 */
export function KSheet({
  open,
  onOpenChange,
  eyebrow,
  title,
  description,
  children,
  testId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  eyebrow?: string;
  title: ReactNode;
  description?: string;
  children: ReactNode;
  testId?: string;
}) {
  const [location] = useLocation();
  const at = useRef(location);
  useEffect(() => {
    if (at.current === location) return;
    at.current = location;
    if (open) onOpenChange(false);
  }, [location]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dk-scrim" />
        <Dialog.Content className="dk-sheet dk-glass-hi" data-testid={testId}>
          <div className="dk-grab" aria-hidden="true" />
          <div className="dk-sheet-body">
            <header className="dk-sh-h">
              <div>
                {eyebrow && <p className="dk-eyebrow-c">{eyebrow}</p>}
                <Dialog.Title asChild>
                  <h2 className="dk-serif">{title}</h2>
                </Dialog.Title>
                {description ? (
                  <Dialog.Description className="dk-fine" style={{ marginTop: 6 }}>{description}</Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">{typeof title === "string" ? title : ""}</Dialog.Description>
                )}
              </div>
              <Dialog.Close className="dk-ibtn dk-glass" aria-label="Close" data-testid={testId ? `${testId}-close` : undefined}>
                <IconClose />
              </Dialog.Close>
            </header>
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
