// The pages are a build (apps/playground, script `e2e`), and it has to hold React's development build: specs listen to the
// console for React's warnings, which the production build never prints. Without this check they would pass for nothing.
import { expect, test } from "@playwright/test";

test("the pages under test run React's development build, which warns on the console", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/react-warning.html");
  await expect(page.locator("#root p")).toBeAttached();
  await expect.poll(() => errors.join("\n")).toContain('unique "key" prop');
});
