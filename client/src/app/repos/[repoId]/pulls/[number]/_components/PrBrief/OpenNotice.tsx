"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { OpenProblem } from "@/lib/hooks";
import { s } from "./styles";

/** Why an activated item did not open the diff. */
export function OpenNotice({ problem }: { problem: OpenProblem }) {
  const t = useTranslations("brief");
  return (
    <div role="alert" style={s.notice("warn")}>
      {t(problem.kind === "file_not_in_diff" ? "fileNotInDiff" : "notOpened")}
    </div>
  );
}
