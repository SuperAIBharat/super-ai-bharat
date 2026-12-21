import { handleChatRequest, isCloudChatEnabled, jsonError, type ChatEnvironment } from "./chat.js";

interface WorkerEnvironment extends ChatEnvironment {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

function apiResponse(body: unknown, status = 200, allow?: string): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
  });
  if (allow) headers.set("Allow", allow);
  return new Response(JSON.stringify(body), { status, headers });
}

export default {
  async fetch(request: Request, env: WorkerEnvironment): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/status") {
      if (request.method !== "GET") {
        return apiResponse({ error: { code: "method_not_allowed", message: "Method not allowed." } }, 405, "GET");
      }
      return apiResponse({ cloudChatEnabled: isCloudChatEnabled(env) });
    }
    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") {
        return apiResponse({ error: { code: "method_not_allowed", message: "Method not allowed." } }, 405, "POST");
      }
      return handleChatRequest(request, env);
    }
    if (url.pathname.startsWith("/api/")) {
      return jsonError("invalid_request", "Route not found.", 404);
    }
    return env.ASSETS.fetch(request);
  }
};
