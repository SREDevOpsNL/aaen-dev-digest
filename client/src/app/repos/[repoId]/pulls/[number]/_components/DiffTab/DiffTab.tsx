"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type ViewerTarget } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment } from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import type { DiffTarget } from "@/lib/diff-target";
import type { PrFile } from "@devdigest/shared";

const notice: React.CSSProperties = {
  fontSize: 13,
  color: "var(--warn)",
  background: "var(--warn-bg)",
  borderRadius: 6,
  padding: "8px 14px",
  marginBottom: 10,
};

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  /** The place the page address points at, if any. */
  target?: DiffTarget | null;
  /** Head SHA of the shown files; a target's commit is only compared with it. */
  headSha?: string;
}

export function DiffTab({ prId, filesCount, files, canComment, target, headSha }: DiffTabProps) {
  const t = useTranslations("shell");
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  // Comments start hidden so the diff is clean by default — toggle to reveal.
  const [showComments, setShowComments] = React.useState(false);

  const commentCount = comments?.length ?? 0;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const targetKey = target ? JSON.stringify([target.file, target.line, target.commit]) : "";
  const missing = !!target && !files.some((f) => f.path === target.file);
  const viewerTarget: ViewerTarget | null =
    target && !missing
      ? {
          path: target.file,
          line: target.line,
          older: target.commit !== null && target.commit !== headSha,
          key: targetKey,
        }
      : null;
  const missingRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    missingRef.current?.scrollIntoView?.({ block: "center" });
  }, [targetKey]);

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          commentCount > 0 ? (
            <Button
              kind="ghost"
              size="sm"
              icon={showComments ? "EyeOff" : "Eye"}
              onClick={() => setShowComments((v) => !v)}
            >
              {showComments ? "Hide comments" : "Show comments"} ({commentCount})
            </Button>
          ) : undefined
        }
      >
        Files changed · {filesCount} files
      </SectionLabel>
      {missing && (
        <div ref={missingRef} role="status" style={notice}>
          {t("diffViewer.fileNotInDiff")}
        </div>
      )}
      <DiffViewer files={files} commenting={commenting} target={viewerTarget} />
    </section>
  );
}
