/**
 * Check the model's answer against real files and lines (SPEC-07 AC-47 to
 * AC-59). Pure. Every removal is counted by reason; the model's own claims
 * about files and lines are never trusted.
 */
import {
  resolveFocusLine,
  type BriefFocusItem,
  type BriefOmission,
  type BriefOmissionReason,
  type PrBriefAnswer,
  type Risk,
} from '@devdigest/shared';
import type { BriefFileFact } from './request.js';

export const BRIEF_MAX_RISKS = 5;
export const BRIEF_MAX_FOCUS = 8;

/** Stored text limits, in characters. */
export const BRIEF_TEXT_LIMITS = { summary: 600, explanation: 600, title: 120, kind: 120, reason: 300 } as const;

export interface CheckedBrief {
  /** Trimmed and cut; empty when the model's summary is blank. */
  summary: string;
  risks: Risk[];
  review_focus: BriefFocusItem[];
  omitted: BriefOmission[];
}

/** The text trimmed and cut to `max` characters, on code points. */
function limit(text: string, max: number): string {
  let end = 0;
  let count = 0;
  const trimmed = text.trim();
  for (const char of trimmed) {
    if (count++ === max) break;
    end += char.length;
  }
  return trimmed.slice(0, end).trimEnd();
}

const SEVERITY_ORDER: Record<Risk['severity'], number> = { high: 0, medium: 1, low: 2 };

export function checkBriefAnswer(
  answer: PrBriefAnswer,
  facts: { files: BriefFileFact[]; riskFiles: ReadonlySet<string> },
): CheckedBrief {
  const counts = new Map<string, BriefOmission>();
  const omit = (target: BriefOmission['target'], reason: BriefOmissionReason, count = 1) => {
    if (count <= 0) return;
    const key = `${target}:${reason}`;
    const entry = counts.get(key);
    if (entry) entry.count += count;
    else counts.set(key, { target, reason, count });
  };

  const risks: Risk[] = [];
  for (const risk of answer.risks) {
    const title = limit(risk.title, BRIEF_TEXT_LIMITS.title);
    if (!title) {
      omit('risk', 'blank_title');
      continue;
    }
    const refs = new Set<string>();
    for (const file of risk.file_refs) {
      if (!facts.riskFiles.has(file)) omit('risk_file', 'unknown_file');
      else if (refs.has(file)) omit('risk_file', 'duplicate');
      else refs.add(file);
    }
    if (!refs.size) {
      omit('risk', 'no_files');
      continue;
    }
    risks.push({
      kind: limit(risk.kind, BRIEF_TEXT_LIMITS.kind),
      title,
      explanation: limit(risk.explanation, BRIEF_TEXT_LIMITS.explanation),
      severity: risk.severity,
      file_refs: [...refs],
    });
  }
  // Stable: within a severity the model's order stays.
  risks.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  omit('risk', 'over_limit', risks.length - BRIEF_MAX_RISKS);

  const lines = new Map(facts.files.map((file) => [file.path, file.lines]));
  const focus: BriefFocusItem[] = [];
  const targets = new Set<string>();
  for (const item of answer.review_focus) {
    const file = lines.get(item.file);
    if (!file) {
      omit('focus', 'unknown_file');
      continue;
    }
    const reason = limit(item.reason, BRIEF_TEXT_LIMITS.reason);
    if (!reason) {
      omit('focus', 'blank_reason');
      continue;
    }
    const target = resolveFocusLine(file, item.line);
    if (target.kind === 'omitted') {
      omit('focus', target.reason);
      continue;
    }
    const key = `${target.line}:${item.file}`;
    if (targets.has(key)) {
      omit('focus', 'duplicate');
      continue;
    }
    targets.add(key);
    focus.push({ file: item.file, line: target.line, reason });
  }
  omit('focus', 'over_limit', focus.length - BRIEF_MAX_FOCUS);

  return {
    summary: limit(answer.summary, BRIEF_TEXT_LIMITS.summary),
    risks: risks.slice(0, BRIEF_MAX_RISKS),
    review_focus: focus.slice(0, BRIEF_MAX_FOCUS),
    omitted: [...counts.values()],
  };
}
