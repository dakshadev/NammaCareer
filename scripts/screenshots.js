const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = "https://nammacareer.vercel.app";
const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  console.log("ok", name);
}

async function capture(browser, viewport, prefix) {
  const page = await browser.newPage({ viewport });
  for (const route of ["/review", "/pipeline", "/sources"]) {
    await page.goto(BASE + route, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(2000);
    await shot(page, `${prefix}-${route.slice(1)}.png`);
  }
  await page.goto(BASE + "/review", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1500);
  const link = page.locator('a[href^="/jobs/"]').first();
  if ((await link.count()) > 0) {
    await link.click();
    await page.waitForTimeout(2000);
  }
  await shot(page, `${prefix}-job.png`);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" }).catch(() =>
    chromium.launch({ channel: "msedge" })
  );
  await capture(browser, { width: 1440, height: 900 }, "desktop");
  await capture(browser, { width: 390, height: 844 }, "mobile");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
