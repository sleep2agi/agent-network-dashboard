import { GET as proxy } from '../../[source]/route';

export async function GET(req: Request, ctx: { params: Promise<{ source: string }> }) {
  const { source } = await ctx.params;
  return ['pages','page','page-at','replay-plan','events'].includes(source) ? proxy(req, ctx) : new Response(null, { status: 404 });
}
