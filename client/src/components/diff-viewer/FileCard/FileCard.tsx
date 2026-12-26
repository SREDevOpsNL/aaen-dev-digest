/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { findTargetRow } from "@devdigest/shared/contracts/diff-lines";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";

/** The place in the diff an opened address points at. */
export interface ViewerTarget {
  path: string;
  /** null opens the top of the file. */
  line: number | null;
  /** The address was made for another commit than the shown one. */
  older: boolean;
  /** One per address: a new one opens the card and scrolls again. */
  key: string;
}

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

export function FileCard({
  file,
  commenting,
  target,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  /** Set on the card of the opened file only. */
  target?: ViewerTarget | null;
}) {
  const t = useTranslations("shell");
  // The opened file starts expanded whatever its size.
  const [open, setOpen] = React.useState(
    !!target || (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const [openedFor, setOpenedFor] = React.useState(target?.key);
  if (target?.key !== openedFor) {
    setOpenedFor(target?.key);
    if (target) setOpen(true);
  }
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  const line = target?.line ?? null;
  const targetRow = line === null ? null : findTargetRow(lines, line);
  const lineGone = line !== null && targetRow === null;

  const headerRef = React.useRef<HTMLDivElement>(null);
  const rowRef = React.useRef<HTMLDivElement>(null);
  // Scroll when the address changes, never because the files were fetched again.
  // The middle of the view: the sticky PR header hides what is at its top.
  React.useEffect(() => {
    if (!target) return;
    (rowRef.current ?? headerRef.current)?.scrollIntoView?.({ block: "center" });
  }, [target?.key]);

  return (
    <div style={target ? s.fileCardTarget : s.fileCard} data-target-file={target ? "true" : undefined}>
      <div ref={headerRef} onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lineGone && (
            <div role="status" style={s.targetNotice}>
              {t("diffViewer.lineGone")}
            </div>
          )}
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <React.Fragment key={i}>
                {i === targetRow && target?.older && (
                  <div role="status" style={s.targetNotice}>
                    {t("diffViewer.olderCommit")}
                  </div>
                )}
                <CodeLine
                  ln={ln}
                  path={file.path}
                  threads={threadsForLine(ln, matched)}
                  commenting={commenting}
                  rowRef={i === targetRow ? rowRef : undefined}
                />
              </React.Fragment>
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
        </div>
      )}
    </div>
  );
}
