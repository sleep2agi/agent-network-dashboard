import { proxyAccounts } from '../proxy';

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  return proxyAccounts(req, (await context.params).id);
}
