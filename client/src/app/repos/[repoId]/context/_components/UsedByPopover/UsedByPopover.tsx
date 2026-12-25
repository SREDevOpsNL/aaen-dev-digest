/* UsedByPopover — "Used by N agents", listing the agents and, separately, the
   skills that hold the document. Closes on Escape, or when focus or a pointer
   goes outside it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ContextDocument } from "@devdigest/shared";
import { usePopover } from "../usePopover";

const s = {
  wrap: { position: "relative", display: "inline-block" },
  button: { background: "transparent", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text-secondary)", fontSize: 12, padding: "3px 8px", cursor: "pointer", whiteSpace: "nowrap" },
  panel: { position: "absolute", top: "calc(100% + 4px)", right: 0, zIndex: 40, width: 240, padding: 12, background: "var(--bg-elevated)", border: "1px solid var(--border-strong)", borderRadius: 9, boxShadow: "var(--shadow-modal)", fontSize: 13 },
  heading: { fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", margin: "0 0 4px" },
  list: { listStyle: "none", margin: "0 0 10px", padding: 0, overflowWrap: "anywhere" },
} satisfies Record<string, React.CSSProperties>;

export function UsedByPopover({ path, usedBy }: { path: string; usedBy: ContextDocument["used_by"] }) {
  const t = useTranslations("context");
  const { open, panelId, rootRef, rootProps, triggerRef, triggerProps } = usePopover();

  const groups = [
    { key: "agents", title: t("usedBy.agents"), items: usedBy.agents, none: t("usedBy.noAgents") },
    { key: "skills", title: t("usedBy.skills"), items: usedBy.skills, none: t("usedBy.noSkills") },
  ];

  return (
    <div ref={rootRef} style={s.wrap} {...rootProps}>
      <button ref={triggerRef} type="button" style={s.button} {...triggerProps}>
        {t("usedBy.button", { count: usedBy.agents.length })}
      </button>
      {open && (
        <div id={panelId} role="dialog" aria-label={t("usedBy.label", { path })} style={s.panel}>
          {groups.map((group) => (
            <div key={group.key}>
              <p style={s.heading}>{group.title}</p>
              <ul aria-label={group.title} style={s.list}>
                {group.items.length === 0 ? <li>{group.none}</li> : group.items.map((ref) => <li key={ref.id}>{ref.name}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
