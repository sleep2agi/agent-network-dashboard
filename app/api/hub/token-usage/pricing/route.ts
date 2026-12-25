import { proxyPrice } from '../price';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) { return proxyPrice(request); }
export async function PUT(request: Request) { return proxyPrice(request); }
