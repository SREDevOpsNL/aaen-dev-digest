/* RunReviewDropdown — choose all enabled agents or one specific agent. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { useAgents } from "../../../../../../../lib/hooks/agents";
import { useRunReview } from "../../../../../../../lib/hooks/reviews";
import styles from "./RunReviewDropdown.module.css";

export function RunReviewDropdown({
  prId,
  size = "sm",
  kind = "primary",
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
  onRunStart?: () => void;
  onRunsStarted?: (runIds: string[]) => void;
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  const router = useRouter();
  const { data: agents } = useAgents();
  const run = useRunReview();
  const [open, setOpen] = React.useState(false);
  const menuId = React.useId();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const all = agents ?? [];
  const hasEnabled = all.some((agent) => agent.enabled);

  React.useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [open]);

  const kick = async (opts: { all?: boolean; agentId?: string }) => {
    setOpen(false);
    onRunStart?.();
    try {
      const res = await run.mutateAsync({ prId, ...opts });
      onRunsStarted?.(res.runs.map((r) => r.run_id));
    } finally {
      onRunSettled?.();
    }
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <span title={warnMerged ? t("runReview.mergedTooltip") : undefined} style={warnMerged ? { opacity: 0.6 } : undefined}>
        <Button
          kind={kind}
          size={size}
          iconRight="ChevronDown"
          icon="Sparkles"
          loading={run.isPending}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen((value) => !value)}
        >
          {run.isPending ? t("runReview.running") : t("runReview.runReview")}
        </Button>
      </span>
      {open && (
        <div className={styles.menu} id={menuId} role="menu" aria-label={t("runReview.runReview")}>
          {warnMerged && <div className={styles.warning}><Icon.AlertTriangle size={15} />{t("runReview.mergedWarning")}</div>}
          <button className={styles.item} role="menuitem" disabled={!hasEnabled} onClick={() => void kick({ all: true })}>
            <Icon.Play size={16} className={styles.icon} />
            <span className={styles.itemText}>{t("runReview.runAll")}</span>
          </button>
          <div className={styles.divider} />
          {all.length === 0 ? (
            <button className={styles.item} role="menuitem" onClick={() => { setOpen(false); router.push("/agents"); }}>
              <Icon.Plus size={16} className={styles.icon} />
              <span className={styles.itemText}>{t("runReview.noAgents")}</span>
            </button>
          ) : all.map((agent) => (
            <button key={agent.id} className={styles.item} role="menuitem" onClick={() => void kick({ agentId: agent.id })}>
              <Icon.Cpu size={16} className={styles.icon} />
              <span className={styles.itemText}>
                <span className={styles.agentName}>{agent.name}</span>
                <span className={styles.model}>{agent.model}{agent.enabled ? "" : " · disabled"}</span>
              </span>
            </button>
          ))}
          <div className={styles.divider} />
          <button className={styles.item} role="menuitem" onClick={() => { setOpen(false); router.push("/agents"); }}>
            <Icon.Settings size={16} className={styles.icon} />
            <span className={styles.itemText}>{t("runReview.configureAgents")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
