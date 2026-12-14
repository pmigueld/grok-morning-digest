import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const out = process.env.OUT_DIR ?? "/opt/cursor/artifacts";

async function setMode(page, mode) {
  if (mode === "light") {
    await page.getByRole("button", { name: "Light", exact: true }).click();
  } else if (mode === "dark") {
    await page.getByRole("button", { name: "Dark", exact: true }).click();
  } else {
    await page.getByRole("button", { name: "E-ink", exact: true }).click();
  }
  await page.waitForLoadState("networkidle");
}

async function shot(page, name, width) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  console.log(`${out}/${name}.png`);
}

const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
await mkdir(out, { recursive: true });

async function fresh(width) {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    colorScheme: "light",
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  return { context, page };
}

for (const [mode, width, file] of [
  ["light", 1280, "today-light-desktop"],
  ["dark", 1280, "today-dark-desktop"],
  ["eink", 1280, "today-eink-desktop"],
  ["light", 390, "today-light-phone"],
  ["dark", 390, "today-dark-phone"],
  ["eink", 390, "today-eink-phone"],
]) {
  const { context, page } = await fresh(width);
  await setMode(page, mode);
  const label = mode === "eink" ? "Appearance: E-ink" : `Appearance: ${mode[0].toUpperCase()}${mode.slice(1)}`;
  const body = await page.locator("body").innerText();
  if (!body.includes(label)) {
    throw new Error(`${file} missing ${label}`);
  }
  if (!body.includes("Why it matters")) {
    throw new Error(`${file} missing why it matters`);
  }
  if (body.indexOf("Why it matters") > body.indexOf("Try Omarchy in the browser")) {
    throw new Error(`${file} rendered the title before why it matters`);
  }
  await shot(page, file, width);
  await context.close();
}

const archive = await fresh(1280);
await archive.page.goto(`${base}/archive`, { waitUntil: "networkidle" });
const archiveText = await archive.page.locator("body").innerText();
if (!archiveText.includes("December 14, 2026")) {
  throw new Error("archive missing December 14");
}
await shot(archive.page, "archive-desktop", 1280);
await archive.context.close();

const archivePhone = await fresh(390);
await archivePhone.page.goto(`${base}/archive`, { waitUntil: "networkidle" });
await shot(archivePhone.page, "archive-phone", 390);
await archivePhone.context.close();

const flow = await fresh(1280);
await flow.page
  .getByRole("navigation", { name: "Topics" })
  .getByRole("link", { name: "Linux & hardware", exact: true })
  .click();
await flow.page.waitForLoadState("networkidle");
const filtered = await flow.page.locator("body").innerText();
if (filtered.includes("VSRustium reaches a stable release")) {
  throw new Error("topic filter still shows the TypeScript post");
}
if (!filtered.includes("Try Omarchy in the browser")) {
  throw new Error("topic filter hid a linux post");
}
await flow.page.getByRole("button", { name: "Mark read" }).first().click();
await flow.page.waitForLoadState("networkidle");
if (!(await flow.page.locator("body").innerText()).includes("Read")) {
  throw new Error("mark read did not stick");
}
await flow.page.getByRole("button", { name: "Save" }).first().click();
await flow.page.waitForLoadState("networkidle");
await flow.page.goto(`${base}/saved`, { waitUntil: "networkidle" });
const saved = await flow.page.locator("body").innerText();
if (!saved.includes("Why it matters") || !saved.includes("Saved")) {
  throw new Error("saved list missing the kept post");
}
await flow.context.close();

await browser.close();
