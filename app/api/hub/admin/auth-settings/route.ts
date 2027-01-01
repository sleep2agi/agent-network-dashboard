import { proxyAdminAuthSettings } from '@/app/lib/admin-auth-proxy';

export async function GET(req: Request) {
  return proxyAdminAuthSettings('GET', req);
}

export async function PUT(req: Request) {
  return proxyAdminAuthSettings('PUT', req);
}
