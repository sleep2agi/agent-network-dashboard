import { proxyAccounts } from './proxy';

export function GET(req: Request) {
  return proxyAccounts(req);
}
