// Re-check pages that had errors, as the existing e2e user. Reports console/page/HTTP errors.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const [BASE, ACCOUNTS] = process.argv.slice(2);
const { user } = JSON.parse(readFileSync(ACCOUNTS, "utf8"));
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
page.on("console", (m) => m.type() === "error" && errs.push(`console: ${m.text().slice(0, 200)}`));
page.on("pageerror", (e) => errs.push(`pageerror: ${e.message.slice(0, 200)}`));
page.on("response", (r) => r.status() >= 400 && errs.push(`HTTP ${r.status()} ${r.url().replace(BASE, "")}`));

await page.goto(BASE + "/sign-in", { waitUntil: "networkidle" });
await page.getByLabel("Email address").fill(user.email);
await page.getByLabel("Password", { exact: true }).fill(user.password);
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL((u) => !u.pathname.includes("sign-in"), { timeout: 60_000 });

const results = [];
for (const path of ["/dashboard", "/onboarding", "/onboarding/kyc", "/destinations", "/destinations?tab=beneficiaries", "/split-rules", "/transactions", "/notifications", "/settings"]) {
  const t = Date.now();
  await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForTimeout(800);
  results.push({ path, ms: Date.now() - t, errors: errs.splice(0) });
}
await page.goto(BASE + "/split-rules", { waitUntil: "networkidle" });
await page.getByRole("link", { name: "Details" }).first().click();
await page.waitForURL("**/history/**");
results.push({ path: "split detail", text: (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 160), errors: errs.splice(0) });
await browser.close();
console.log(JSON.stringify(results, null, 1));
