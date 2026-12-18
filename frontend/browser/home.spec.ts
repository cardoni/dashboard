import { test, expect } from "@playwright/test";

for (const width of [390, 820, 1440]) {
  test("Home dashboard at " + width, async ({ page, baseURL }, testInfo) => {
    const errors: string[] = [];
    const outside: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (!req.url().startsWith(baseURL + "/")) outside.push(req.url());
      if (process.env.PUBLIC_DEMO && req.url().includes("/api/")) outside.push(req.url());
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await page.setViewportSize({ width, height: width < 600 ? 844 : 940 });
    await page.goto("/");
    await expect(page.getByText("Demo home").first()).toBeAttached();
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    const room = page.getByRole("switch", { name: "Living Room lights" });
    const previous = await room.getAttribute("aria-checked");
    await page.screenshot({
      path: testInfo.outputPath("overview.png"),
      fullPage: true,
      animations: "disabled",
    });
    await room.click();
    await expect(room).toHaveAttribute("aria-checked", previous === "true" ? "false" : "true");
    for (const name of [
      "Lights",
      "Climate",
      "Security",
      "Laundry",
      "Media",
      "Network",
      "Devices",
      "Overview",
    ]) {
      const tab = nav.getByRole("button", { name, exact: true });
      if (await tab.isVisible()) await tab.click();
      else {
        await nav.getByRole("button", { name: "More" }).click();
        await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
      }
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
      await expect(page.locator("main")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(
        width,
      );
      if (width !== 820)
        await page.screenshot({ path: testInfo.outputPath(name + ".png"), animations: "disabled" });
    }
    await page.getByRole("button", { name: "Use light mode" }).click();
    await page.screenshot({ path: testInfo.outputPath("day.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Open wall display" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("wall.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Search commands" }).click();
    await page.getByRole("textbox").fill("network");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Network");
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
  });
}
