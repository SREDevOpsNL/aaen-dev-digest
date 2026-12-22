/**
 * Pure assembly of the persistent Blast Radius from index rows. No I/O: the
 * service fetches the rows, this module turns them into a `BlastResult`, so
 * the rules below are unit-testable without Postgres.
 *
 * Rules (spec 05, "Facade changes"):
 *   - Only DIRECT callers count: references whose `decl_file` resolved to the
 *     changed file that declares the symbol. A reference from the declaring
 *     file itself is not a caller.
 *   - Callers are grouped per changed symbol, keyed by (declaring file, name),
 *     so equal names in two files stay separate.
 *   - The cap applies PER SYMBOL; non-test callers come first, then by rank.
 *     Totals are counted before any cap.
 *   - Endpoints and crons from test files, and endpoint paths containing a
 *     template placeholder (`${`), are ignored.
 *   - Changed source files with no index entry are reported, never dropped.
 */
import { extname } from 'node:path';
import { SUPPORTED_EXT } from './constants.js';
import type {
  BlastCallerRow,
  BlastChangedSymbol,
  BlastIndexInfo,
  BlastResult,
} from './types.js';

export interface BlastSymbolInput {
  path: string;
  name: string;
  kind: string;
  line: number | null;
  endLine: number | null;
}

export interface BlastReferenceInput {
  fromPath: string;
  toSymbol: string;
  declFile: string;
  line: number;
  /** `file_rank.rank` of the referencing file; null when it has no rank row. */
  rank: number | null;
}

export interface BlastFactsInput {
  filePath: string;
  endpoints: string[];
  crons: string[];
}

export interface AssembleBlastInput {
  changedFiles: string[];
  /** Symbols declared in the changed files. */
  declSymbols: BlastSymbolInput[];
  /** Resolved references whose `decl_file` is a changed file. */
  references: BlastReferenceInput[];
  /** Symbols declared in the referencing files (to name the enclosing caller). */
  callerSymbols: BlastSymbolInput[];
  /** File facts for the caller files and the changed files. */
  facts: BlastFactsInput[];
  /** Changed files that have any index entry (symbols, references or rank). */
  indexedChangedFiles: Set<string>;
  index: BlastIndexInfo;
  /** Caller cap per changed symbol. */
  maxCallersPerSymbol: number;
}

const TEST_DIR = /(^|\/)(test|tests|__tests__|__mocks__|e2e|fixtures?)\//;
const TEST_FILE = /\.(test|spec|it\.test|e2e)\.[cm]?[jt]sx?$/;

/** Whether a repository path is test code (by directory or file name). */
export function isTestPath(path: string): boolean {
  return TEST_DIR.test(path) || TEST_FILE.test(path);
}

/** Whether the indexer would parse this path (by extension). */
export function isSourcePath(path: string): boolean {
  return (SUPPORTED_EXT as readonly string[]).includes(extname(path));
}

/** Endpoints worth reporting: drops template-literal paths such as `/x/${id}`. */
export function usableEndpoints(endpoints: string[]): string[] {
  return endpoints.filter((e) => !e.includes('${'));
}

/**
 * The innermost symbol containing `line`: the latest-starting symbol whose
 * range covers it. A row without `endLine` (older index data) is treated as
 * open-ended, which matches the previous "nearest preceding symbol" rule.
 * Qualified `Class.method` rows are skipped, as for changed symbols.
 */
export function enclosingSymbol(rows: BlastSymbolInput[], line: number): string | null {
  let best: BlastSymbolInput | null = null;
  for (const s of rows) {
    if (s.name.includes('.') || s.line == null || s.line > line) continue;
    if (s.endLine != null && s.endLine < line) continue;
    if (!best || s.line > (best.line ?? 0)) best = s;
  }
  return best?.name ?? null;
}

const symbolKey = (file: string, name: string) => `${file}\u0000${name}`;

export function assembleBlast(input: AssembleBlastInput): BlastResult {
  const changedSet = new Set(input.changedFiles);

  // Changed symbols, deduplicated by (file, name). The qualified
  // `Class.method` dual-emit is skipped: the bare name already covers it.
  const changedSymbols: BlastChangedSymbol[] = [];
  const symbolIndex = new Map<string, BlastChangedSymbol>();
  for (const s of input.declSymbols) {
    if (s.name.includes('.') || !changedSet.has(s.path)) continue;
    const key = symbolKey(s.path, s.name);
    if (symbolIndex.has(key)) continue;
    const sym: BlastChangedSymbol = { file: s.path, name: s.name, kind: s.kind, callersTotal: 0 };
    symbolIndex.set(key, sym);
    changedSymbols.push(sym);
  }

  const symsByFile = new Map<string, BlastSymbolInput[]>();
  for (const s of input.callerSymbols) {
    const arr = symsByFile.get(s.path);
    if (arr) arr.push(s);
    else symsByFile.set(s.path, [s]);
  }

  // Unique direct callers, grouped per changed symbol.
  const groups = new Map<string, BlastCallerRow[]>();
  const seen = new Set<string>();
  for (const r of input.references) {
    if (r.fromPath === r.declFile) continue; // the declaring file is not a caller
    const key = symbolKey(r.declFile, r.toSymbol);
    if (!symbolIndex.has(key)) continue;
    const enclosing =
      enclosingSymbol(symsByFile.get(r.fromPath) ?? [], r.line) ??
      r.fromPath.split('/').pop() ??
      r.fromPath;
    const dedup = `${key}\u0000${r.fromPath}\u0000${enclosing}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    const caller: BlastCallerRow = {
      file: r.fromPath,
      symbol: enclosing,
      viaSymbol: r.toSymbol,
      declFile: r.declFile,
      line: r.line,
      rank: r.rank ?? 0,
      isTest: isTestPath(r.fromPath),
    };
    const arr = groups.get(key);
    if (arr) arr.push(caller);
    else groups.set(key, [caller]);
  }

  // Facts: test files contribute nothing; template paths are dropped.
  const factsByPath = new Map<string, { endpoints: string[]; crons: string[] }>();
  for (const f of input.facts) {
    if (isTestPath(f.filePath)) continue;
    factsByPath.set(f.filePath, { endpoints: usableEndpoints(f.endpoints), crons: f.crons });
  }

  const callers: BlastCallerRow[] = [];
  const callerFiles = new Set<string>();
  let callersTotal = 0;
  let testCallers = 0;
  let truncated = false;
  for (const sym of changedSymbols) {
    const group = groups.get(symbolKey(sym.file, sym.name)) ?? [];
    group.sort(
      (a, b) =>
        Number(a.isTest) - Number(b.isTest) ||
        b.rank - a.rank ||
        a.file.localeCompare(b.file) ||
        a.line - b.line,
    );
    sym.callersTotal = group.length;
    callersTotal += group.length;
    // Endpoints and crons from EVERY caller of this symbol, before the cap, so
    // a cut caller list never hides an endpoint.
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const c of group) {
      callerFiles.add(c.file);
      if (c.isTest) testCallers += 1;
      const f = factsByPath.get(c.file);
      for (const e of f?.endpoints ?? []) endpoints.add(e);
      for (const cron of f?.crons ?? []) crons.add(cron);
    }
    sym.endpoints = [...endpoints].sort();
    sym.crons = [...crons].sort();
    if (group.length > input.maxCallersPerSymbol) truncated = true;
    callers.push(...group.slice(0, input.maxCallersPerSymbol));
  }

  const factsByFile: Record<string, { endpoints: string[]; crons: string[] }> = {};
  const impacted = new Set<string>();
  for (const file of callerFiles) {
    const f = factsByPath.get(file);
    if (!f || (f.endpoints.length === 0 && f.crons.length === 0)) continue;
    factsByFile[file] = f;
    for (const e of f.endpoints) impacted.add(e);
  }

  const inChanged = new Set<string>();
  for (const file of input.changedFiles) {
    for (const e of factsByPath.get(file)?.endpoints ?? []) inChanged.add(e);
  }

  const filesNotIndexed = input.changedFiles.filter(
    (f) => isSourcePath(f) && !input.indexedChangedFiles.has(f),
  );

  const partial = input.index.status === 'partial';
  return {
    changedSymbols,
    callers,
    impactedEndpoints: [...impacted].sort(),
    endpointsInChangedFiles: [...inChanged].sort(),
    factsByFile,
    totals: {
      symbols: changedSymbols.length,
      callers: callersTotal,
      testCallers,
      callerFiles: callerFiles.size,
      endpoints: impacted.size,
    },
    truncated,
    callerCapPerSymbol: input.maxCallersPerSymbol,
    filesNotIndexed,
    index: input.index,
    degraded: partial,
    ...(partial ? { reason: 'index_partial' as const } : {}),
  };
}
