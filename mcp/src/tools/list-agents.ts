import { slugify } from '../resolve.js';
import { AgentList } from '../schemas.js';
import { READ_ONLY, defineTool } from './shared.js';

export const listAgents = defineTool({
  name: 'list_agents',
  title: 'List DevDigest review agents',
  description:
    'List every DevDigest review agent as {id, name, slug, model, enabled}. ' +
    'Call it first to pick the `agent` argument of run_agent_on_pr or get_findings; pass the slug, name or id. ' +
    '`enabled` only controls which agents "run all" starts in the studio: any agent, enabled or not, ' +
    'can review a single pull request.',
  inputSchema: {},
  annotations: READ_ONLY,
  async handler(_args, { api }, { signal }) {
    const agents = await api.get('/agents', AgentList, { signal });
    return {
      total: agents.length,
      agents: agents.map((a) => ({ id: a.id, name: a.name, slug: slugify(a.name), model: a.model, enabled: a.enabled })),
    };
  },
});
