import { proxyAdminUsersList } from '@/app/lib/admin-auth-proxy';

export async function GET(req: Request) {
  return proxyAdminUsersList(req);
}
