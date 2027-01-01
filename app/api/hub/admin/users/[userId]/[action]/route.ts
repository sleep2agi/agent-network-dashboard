import { proxyAdminUserAction } from '@/app/lib/admin-auth-proxy';

export async function POST(
  req: Request,
  context: { params: Promise<{ userId: string; action: string }> },
) {
  const { userId, action } = await context.params;
  return proxyAdminUserAction(userId, action, req);
}
