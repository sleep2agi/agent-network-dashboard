import { proxyChatUsage } from '../../../chat-usage';

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  return proxyChatUsage(req, (await context.params).id);
}
