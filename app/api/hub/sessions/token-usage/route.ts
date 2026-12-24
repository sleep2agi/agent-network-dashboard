import { proxyChatUsage } from '../../chat-usage';

export function GET(req: Request) {
  return proxyChatUsage(req);
}
