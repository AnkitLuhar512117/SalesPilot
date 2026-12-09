import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { clientIpHash } from "@/lib/api/http";
import { resolveAccessToken } from "@/lib/auth/tokens";
import { config } from "@/lib/config";
import { AppError } from "@/lib/errors";
import { buildMcpServer } from "@/lib/mcp/server";
import { logger } from "@/lib/observability/logger";
import { enforce } from "@/lib/ratelimit/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (status: number, message: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: status === 401 ? -32001 : -32000, message }, id: null }), { status, headers: { "Content-Type": "application/json", ...extra } });

function originHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

async function handle(request: Request): Promise<Response> {
  if (!config().MCP_ENABLED) return json(404, "The MCP server is turned off on this site.");
  // The server is stateless and never sends messages of its own, so it offers no event stream. Without this, a GET
  // would hold a function open with nothing to say until the time limit, and clients reconnect straight away: each open
  // IDE would keep a function running all day. 405 is the protocol's way to say "no stream"; clients carry on.
  if (request.method === "GET") return json(405, "This server has no event stream; send requests with POST.", { Allow: "POST, DELETE" });
  // Browsers never send bearer tokens on their own; a foreign Origin still gets refused (DNS-rebinding guard).
  // A malformed Origin (such as "null" from a sandboxed page) is refused too, rather than failing with a 500.
  const origin = request.headers.get("origin");
  if (origin && originHost(origin) !== new URL(request.url).host) return json(403, "Cross-origin requests are not allowed.");
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const ipHash = clientIpHash(request.headers);
  try {
    await enforce(`mcp-ip:${ipHash}`, 240, 60);
    const ctx = token ? await resolveAccessToken(token, ipHash) : null;
    if (!ctx) return json(401, "Missing or invalid access token. Create one in SalesPilot → Settings → Access tokens.", { "WWW-Authenticate": 'Bearer realm="salespilot"' });
    await enforce(`mcp:${ctx.sessionId}`, 120, 60);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    const server = buildMcpServer(ctx, new URL(request.url).origin);
    await server.connect(transport);
    const response = await transport.handleRequest(request);
    logger.info("mcp.request", { method: request.method, status: response.status });
    return response;
  } catch (error) {
    if (error instanceof AppError) return json(error.status, error.message);
    logger.error("mcp.error", { detail: error instanceof Error ? error.message : "unknown" });
    return json(500, "Something went wrong.");
  }
}

export { handle as GET, handle as POST, handle as DELETE };
