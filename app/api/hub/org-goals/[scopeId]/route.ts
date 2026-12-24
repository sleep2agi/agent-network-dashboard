import { proxyGoals } from '../proxy';

async function scoped(req: Request, context: { params: Promise<{ scopeId: string }> }) {
  return proxyGoals(req, (await context.params).scopeId);
}

export { scoped as GET, scoped as PUT };
