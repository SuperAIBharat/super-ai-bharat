import { expect, test } from "@playwright/test";

test("portfolio and project links work without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Architecting Autonomous Multi-Agent Systems." })).toBeVisible();
  await expect(page.getByRole("link", { name: /Explore the demos/ })).toHaveAttribute("href", "#work");
  await expect(page.getByRole("link", { name: /Ask JARVIS/ }).first()).toHaveAttribute("href", "#jarvis");
  await expect(page.getByRole("link", { name: "Open demo" })).toHaveAttribute("href", "https://head.the-young-adult-afs.pages.dev/");
  await expect(page.locator("#work").getByRole("link", { name: "Devpost project" })).toHaveAttribute("href", "https://devpost.com/software/opinionbridge");
  await expect(page.getByRole("heading", { name: "OpinionBridge" })).toBeVisible();
  await context.close();
});

test("local guide answers without transmitting the question", async ({ page }) => {
  const questionRequests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") questionRequests.push(request.url());
    expect(request.url()).not.toContain(encodeURIComponent("OpinionBridge local test"));
  });
  await page.goto("/");
  await expect(page.locator("#cloud-opt-in")).toBeDisabled();
  await page.locator("#chat-input").fill("Tell me about OpinionBridge");
  await page.getByRole("button", { name: /^Send/ }).click();
  await expect(page.locator("#chat-log")).toContainText("on-device-first project");
  expect(questionRequests).toEqual([]);
});

test("mobile layout, keyboard focus, and reduced motion remain usable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: undefined });
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value: undefined });
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  const motion = await page.locator("html").evaluate((element) => getComputedStyle(element).scrollBehavior);
  expect(motion).toBe("auto");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAttribute("href", "#main");
  await page.getByRole("button", { name: "Use optional on-device speech recognition" }).click();
  await expect(page.locator("#jarvis-status")).toContainText(/on-device speech recognition is unavailable|language pack is unavailable/);
  await expect(page.locator("#chat-input")).toBeEnabled();
  const focusedIds = new Set<string>();
  for (let index = 0; index < 45; index += 1) {
    await page.keyboard.press("Tab");
    const id = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id || "");
    if (id) focusedIds.add(id);
  }
  for (const id of ["chat-input", "mic-button", "read-button", "clear-button", "send-button"]) {
    expect(focusedIds.has(id)).toBe(true);
  }
});

test("microphone is never requested on page load", async ({ page }) => {
  await page.addInitScript(() => {
    const mediaDevices = navigator.mediaDevices;
    if (mediaDevices) {
      Object.defineProperty(mediaDevices, "getUserMedia", {
        configurable: true,
        value: () => { throw new Error("microphone requested"); }
      });
    }
  });
  await page.goto("/");
  await page.waitForTimeout(100);
  await expect(page.locator("#jarvis-status")).toContainText("Ready");
});

test("cloud replies render as text and unknown source IDs do not become links", async ({ page }) => {
  await page.route("**/api/status", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ cloudChatEnabled: true })
  }));
  let submitted: unknown;
  await page.route("**/api/chat", async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        reply: "<img src=x onerror=alert(1)>",
        sourceIds: ["not-an-approved-source"]
      })
    });
  });
  await page.goto("/");
  await page.locator("#cloud-opt-in").check();
  await expect(page.locator("#cloud-consent-copy")).toBeVisible();
  await page.locator("#chat-input").fill("Tell me about OpinionBridge");
  await page.getByRole("button", { name: /^Send/ }).click();
  await expect(page.locator("#chat-log")).toContainText("<img src=x onerror=alert(1)>");
  expect(await page.locator("#chat-log img").count()).toBe(0);
  expect(await page.locator("#chat-log a").count()).toBe(0);
  expect(submitted).toEqual({ message: "Tell me about OpinionBridge" });
});

test("opting out cancels the frontend request and ignores its late reply", async ({ page }) => {
  await page.route("**/api/status", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ cloudChatEnabled: true })
  }));
  let started = false;
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/chat", async (route) => {
    started = true;
    await held;
    try {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ reply: "late cloud reply", sourceIds: [] })
      });
    } catch {
      // The browser may have already canceled this route after opt-out.
    }
  });
  await page.goto("/");
  await page.locator("#cloud-opt-in").check();
  await page.locator("#chat-input").fill("Tell me about OpinionBridge");
  await page.getByRole("button", { name: /^Send/ }).click();
  await expect.poll(() => started).toBe(true);
  await page.locator("#cloud-opt-in").uncheck();
  release?.();
  await expect(page.locator("#jarvis-status")).toContainText("Website guide");
  await expect(page.locator("#chat-log")).not.toContainText("late cloud reply");
});

test("static and API responses include security and no-store headers", async ({ page }) => {
  const siteResponse = await page.goto("/");
  expect(siteResponse?.headers()["content-security-policy"]).toContain("default-src 'self'");
  const statusResponse = await page.request.get("/api/status");
  expect(statusResponse.headers()["cache-control"]).toBe("no-store");
  expect(statusResponse.headers()["content-security-policy"]).toContain("default-src 'none'");
});

test("unknown static paths use the branded not-found page", async ({ page }) => {
  const response = await page.goto("/missing-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "This path has no destination." })).toBeVisible();
});
