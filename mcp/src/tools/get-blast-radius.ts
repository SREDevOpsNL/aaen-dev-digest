import { prArg, repoArg } from './review-outcome.js';
import { READ_ONLY, ToolError, UNTRUSTED_NOTE, defineTool } from './shared.js';

/**
 * Placeholder until the Blast Radius route exists (specs/05-blast-radius.md,
 * L04 Step 7). It makes no API call and says plainly that the data is missing,
 * so "not available" can never be read as "no impact".
 */
export const getBlastRadius = defineTool({
  name: 'get_blast_radius',
  title: 'Get the blast radius of a pull request',
  description:
    'Report what a pull request may break: the changed symbols, their direct callers and the endpoints in those ' +
    "files, read only from DevDigest's code index, with no LLM call. Arguments: repo (owner/name), pr (GitHub number). " +
    'Not available on this server version yet: it answers with an error and no data. ' +
    UNTRUSTED_NOTE,
  inputSchema: { repo: repoArg, pr: prArg },
  annotations: READ_ONLY,
  async handler() {
    throw new ToolError(
      'get_blast_radius is not available on this server version: DevDigest has no Blast Radius route yet. ' +
        'This is "unknown", not "no impact".',
    );
  },
});
