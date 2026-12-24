import { memberGoals } from '../proxy';

async function scoped(req: Request, context: { params: Promise<{ userId: string }> }) {
  return memberGoals(req, (await context.params).userId);
}

export { scoped as GET, scoped as PUT };
