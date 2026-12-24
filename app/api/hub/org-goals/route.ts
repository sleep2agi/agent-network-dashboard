import { proxyGoals } from './proxy';

export function GET(req: Request) {
  return proxyGoals(req);
}
