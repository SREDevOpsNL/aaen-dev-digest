/* AttachMenu — "Attach to…": appends one document to an agent's or a skill's
   list. A failed save is reported by the app's global mutation toast. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useAgents } from "@/lib/hooks/agents";
import { useSkills } from "@/lib/hooks/skills";
import { useAttachContextDoc, type ContextOwnerKind } from "@/lib/hooks/project-context";
import { useToast } from "@/lib/toast";
import { usePopover } from "../usePopover";

const s = {
  wrap: { position: "relative", display: "inline-block" },
  button: { background: "var(--bg-surface)", border: "1px solid var(--border-strong)", borderRadius: 6, color: "var(--text-primary)", fontSize: 12, padding: "3px 8px", cursor: "pointer", whiteSpace: "nowrap" },
  panel: { position: "absolute", top: "calc(100% + 4px)", right: 0, zIndex: 40, width: 280, maxHeight: 320, overflow: "auto", padding: 10, background: "var(--bg-elevated)", border: "1px solid var(--border-strong)", borderRadius: 9, boxShadow: "var(--shadow-modal)", fontSize: 13 },
  notice: { color: "var(--text-secondary)", fontSize: 12, lineHeight: 1.5, margin: "0 0 8px" },
  heading: { fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", margin: "8px 0 4px" },
  item: { display: "block", width: "100%", textAlign: "left", background: "transparent", border: 0, borderRadius: 6, color: "var(--text-primary)", padding: "6px 8px", cursor: "pointer", overflowWrap: "anywhere" },
} satisfies Record<string, React.CSSProperties>;

interface Target {
  id: string;
  name: string;
  enabled: boolean;
}

function Targets({ repoId, path, onDone }: { repoId: string; path: string; onDone: () => void }) {
  const t = useTranslations("context");
  const agents = useAgents();
  const skills = useSkills();
  const attach = useAttachContextDoc();
  const toast = useToast();

  if (agents.isError || skills.isError) return <p role="alert">{t("attach.loadError")}</p>;

  const pick = (kind: ContextOwnerKind, target: Target) =>
    attach.mutate(
      { kind, ownerId: target.id, doc: { repo_id: repoId, path } },
      {
        onSuccess: ({ added }) => {
          if (added) toast.success(t("attach.attached", { path, name: target.name }));
          else toast.info(t("attach.already", { path, name: target.name }));
          onDone();
        },
      },
    );

  const groups: { kind: ContextOwnerKind; title: string; targets: Target[] }[] = [
    { kind: "agent", title: t("attach.agents"), targets: agents.data ?? [] },
    { kind: "skill", title: t("attach.skills"), targets: skills.data ?? [] },
  ];
  if (agents.data && skills.data && groups.every((g) => g.targets.length === 0)) return <p>{t("attach.none")}</p>;

  return groups.map((group) => (
    <div key={group.kind} role="group" aria-label={group.title}>
      <p style={s.heading}>{group.title}</p>
      {group.targets.map((target) => (
        <button key={target.id} type="button" style={s.item} disabled={attach.isPending} onClick={() => pick(group.kind, target)}>
          {target.enabled ? target.name : t("attach.disabledName", { name: target.name })}
        </button>
      ))}
    </div>
  ));
}

export function AttachMenu({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("context");
  const { open, close, panelId, rootRef, rootProps, triggerRef, triggerProps } = usePopover();

  return (
    <div ref={rootRef} style={s.wrap} {...rootProps}>
      <button ref={triggerRef} type="button" style={s.button} aria-label={t("attach.buttonLabel", { path })} {...triggerProps}>
        {t("attach.button")}
      </button>
      {open && (
        <div id={panelId} style={s.panel}>
          <p style={s.notice}>{t("providerNotice")}</p>
          <Targets repoId={repoId} path={path} onDone={close} />
        </div>
      )}
    </div>
  );
}
