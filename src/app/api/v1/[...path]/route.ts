import { dispatch } from "@/lib/api/http";
import { routes } from "@/lib/api/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Context = { params: Promise<{ path: string[] }> };
const handler = async (request: Request, context: Context) => dispatch(routes, request, (await context.params).path);

export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE };
