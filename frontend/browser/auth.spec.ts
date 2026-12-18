import { test, expect } from "@playwright/test";

test("private browser sign in, stream and sign out", async ({ page, context }) => {
  await page.goto("/");
  const password = page.getByLabel("Dashboard password");
  await expect(password).toBeVisible();
  await password.fill("local browser test password");
  const opened = page.waitForEvent("websocket");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  const stream = await opened;
  expect(stream.isClosed()).toBe(false);
  expect(await page.evaluate(() => fetch("/api/snapshot").then((r) => r.status))).toBe(200);
  const cookie = (await context.cookies()).find((c) => c.name === "dashboard_local");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Strict");
  const check = page.getByRole("button", { name: "Check for new devices" });
  await expect(check).toBeDisabled();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(password).toBeVisible();
  expect(await page.evaluate(() => fetch("/api/snapshot").then((r) => r.status))).toBe(401);
  await expect.poll(() => stream.isClosed()).toBe(true);
});
