import { expect, test } from "@playwright/test";

test("a home responde", async ({ page }) => {
	await page.goto("/");
	await expect(page.locator("main")).toHaveText("Pelevia");
});
