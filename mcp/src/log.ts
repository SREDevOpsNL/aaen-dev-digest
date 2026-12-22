/**
 * Logging for a stdio MCP server. stdout carries only protocol frames, so every
 * log line goes to stderr. Callers pass short facts (paths, statuses, ids),
 * never request or response bodies: those may hold PR-derived text.
 */
export function log(level: 'info' | 'warn' | 'error', msg: string, fields: Record<string, unknown> = {}): void {
  process.stderr.write(`${JSON.stringify({ level, msg, ...fields })}\n`);
}
