"use client";

import React from "react";

/**
 * A disclosure popover: closes on Escape (returning focus to the trigger), on a
 * pointer press outside it, and when focus moves outside it.
 */
export function usePopover() {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const id = React.useId();

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return {
    open,
    close,
    panelId: id,
    rootRef,
    rootProps: {
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Escape" && open) close();
      },
      onBlur: (e: React.FocusEvent) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      },
    },
    triggerRef,
    triggerProps: {
      "aria-expanded": open,
      "aria-controls": open ? id : undefined,
      onClick: () => setOpen((o) => !o),
    },
  };
}
