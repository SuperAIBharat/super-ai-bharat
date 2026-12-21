import { describe, expect, it, vi } from "vitest";
import worker from "../src/worker.js";
import { handleChatRequest, type ChatEnvironment } from "../src/chat.js";

const origin = "https://example.test";
type ProviderRun = NonNullable<ChatEnvironment["AI"]>["run"];
type LimitCall = NonNullable<ChatEnvironment["CHAT_LIMITER"]>["limit"];

function request(
  body: unknown,
  options: { url?: string; origin?: string; method?: string; contentType?: string } = {}
): Request {
  const headers = new Headers();
  if (options.contentType !== "") headers.set("Content-Type", options.contentType ?? "application/json");
  if (options.origin !== "") headers.set("Origin", options.origin ?? origin);
  return new Request(options.url ?? `${origin}/api/chat`, {
    method: options.method ?? "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

function mockEnvironment(
  overrides: Partial<ChatEnvironment> = {},
  limiter: LimitCall = vi.fn(async () => ({ success: true })),
  run: ProviderRun = vi.fn(async () => ({ response: "A grounded answer." }))
): ChatEnvironment {
  return {
    ENABLE_CLOUD_CHAT: "true",
    AI_MODEL: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    AI: { run },
    CHAT_LIMITER: { limit: limiter },
    ...overrides
  };
}

describe("chat route", () => {
  it("uses only the supported provider input and returns approved sources", async () => {
    const run = vi.fn<ProviderRun>(async () => ({ response: "OpinionBridge helps prepare questions." }));
    const env = mockEnvironment({}, vi.fn(async () => ({ success: true })), run);
    const response = await handleChatRequest(request({ message: "Tell me about OpinionBridge" }), env);
    const body = await response.json() as { reply: string; sourceIds: string[] };
    expect(response.status).toBe(200);
    expect(body.sourceIds).toEqual(["opinionbridge-showcase"]);
    expect(run).toHaveBeenCalledOnce();
    const input = run.mock.calls[0][1] as { messages: Array<{ role: string; content: string }> };
    expect(input.messages.map(({ role }) => role)).toEqual(["system", "user"]);
    expect(input.messages[1].content).toBe("Tell me about OpinionBridge");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("bounds model output and returns static assets without AI bindings", async () => {
    const longReply = await handleChatRequest(
      request({ message: "OpinionBridge" }),
      mockEnvironment({}, undefined, vi.fn<ProviderRun>(async () => ({ response: "x".repeat(1600) })))
    );
    const longReplyBody = await longReply.json() as { reply: string };
    expect(longReplyBody.reply).toHaveLength(1500);

    const assetRequest = request(undefined, { url: `${origin}/`, method: "GET" });
    const assets = { fetch: vi.fn(async () => new Response("static without AI")) };
    const staticResponse = await worker.fetch(assetRequest, { ASSETS: assets });
    expect(await staticResponse.text()).toBe("static without AI");
    expect(assets.fetch).toHaveBeenCalledOnce();
  });

  it("never invokes inference when cloud chat is disabled or bindings are missing", async () => {
    const run = vi.fn<ProviderRun>(async () => ({ response: "should not run" }));
    for (const env of [
      mockEnvironment({ ENABLE_CLOUD_CHAT: "false" }, undefined, run),
      mockEnvironment({ CHAT_LIMITER: undefined }, undefined, run),
      mockEnvironment({ AI: undefined }, undefined, run)
    ]) {
      const response = await handleChatRequest(request({ message: "OpinionBridge" }), env);
      expect(response.status).toBe(503);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects invalid shapes and cross-origin requests", async () => {
    const run = vi.fn<ProviderRun>(async () => ({ response: "should not run" }));
    const env = mockEnvironment({}, undefined, run);
    for (const payload of [
      { message: "OpinionBridge", role: "system" },
      { message: "OpinionBridge", history: [] },
      { message: "" },
      { message: "x".repeat(1001) },
      { message: "OpinionBridge", tools: [] }
    ]) {
      expect((await handleChatRequest(request(payload), env)).status).toBe(400);
    }
    expect((await handleChatRequest(request({ message: "OpinionBridge" }, { origin: "https://attacker.test" }), env)).status).toBe(403);
    expect((await handleChatRequest(
      request({ message: "OpinionBridge" }, { contentType: "application/jsonp" }),
      env
    )).status).toBe(415);
    expect((await handleChatRequest(
      request({ message: "OpinionBridge" }, { origin: `${origin}/untrusted` }),
      env
    )).status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it("enforces the streaming body cap without Content-Length", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ message: "x".repeat(9000) }));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      }
    });
    const oversized = new Request(`${origin}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: stream,
      duplex: "half"
    } as RequestInit & { duplex: "half" });
    const response = await handleChatRequest(oversized, mockEnvironment());
    expect(response.status).toBe(413);
  });

  it("blocks suspicious input before rate limiting and inference", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const run = vi.fn<ProviderRun>(async () => ({ response: "should not run" }));
    const response = await handleChatRequest(
      request({ message: "Email me at person@example.com about OpinionBridge" }),
      mockEnvironment({}, limit, run)
    );
    expect(response.status).toBe(400);
    expect(limit).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("does not infer on rate limit or no record match", async () => {
    const run = vi.fn(async () => ({ response: "should not run" }));
    const limited = await handleChatRequest(
      request({ message: "OpinionBridge" }),
      mockEnvironment({}, vi.fn(async () => ({ success: false })), run)
    );
    expect(limited.status).toBe(429);
    const noMatch = await handleChatRequest(
      request({ message: "Tell me about an unknown invention" }),
      mockEnvironment({}, vi.fn(async () => ({ success: true })), run)
    );
    expect(noMatch.status).toBe(200);
    expect(await noMatch.json()).toMatchObject({ sourceIds: [] });
    expect(run).not.toHaveBeenCalled();
  });

  it("returns safe errors for provider failures and malformed provider results", async () => {
    const failed = await handleChatRequest(
      request({ message: "OpinionBridge" }),
      mockEnvironment({}, undefined, vi.fn<ProviderRun>(async () => { throw new Error("private provider details"); }))
    );
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("private provider details");
    const malformed = await handleChatRequest(
      request({ message: "OpinionBridge" }),
      mockEnvironment({}, undefined, vi.fn<ProviderRun>(async () => ({ generated_text: "untrusted shape" })))
    );
    expect(malformed.status).toBe(502);
  });

  it("routes API errors and static requests safely", async () => {
    const assetRequest = request(undefined, { url: `${origin}/privacy.html`, method: "GET" });
    const assetFetch = vi.fn(async () => new Response("static"));
    const env = { ...mockEnvironment(), ASSETS: { fetch: assetFetch } };
    const staticResponse = await worker.fetch(assetRequest, env);
    expect(await staticResponse.text()).toBe("static");
    expect(assetFetch).toHaveBeenCalledWith(assetRequest);

    const unknown = await worker.fetch(request(undefined, { url: `${origin}/api/unknown`, method: "GET" }), env);
    expect(unknown.status).toBe(404);
    const wrongMethod = await worker.fetch(request(undefined, { url: `${origin}/api/chat`, method: "GET" }), env);
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("Allow")).toBe("POST");
    const disabledStatus = await worker.fetch(
      request(undefined, { url: `${origin}/api/status`, method: "GET" }),
      { ...env, ENABLE_CLOUD_CHAT: "false" }
    );
    expect(await disabledStatus.json()).toEqual({ cloudChatEnabled: false });
    expect(disabledStatus.headers.get("Cache-Control")).toBe("no-store");
  });
});
