import { proxyGoalHistory } from '../../proxy';

export async function GET(req: Request, context: { params: Promise<{ scopeId: string }> }) {
  return proxyGoalHistory(req, (await context.params).scopeId);
}
