import { memberGoals } from './proxy';

export function GET(req: Request) {
  return memberGoals(req);
}
