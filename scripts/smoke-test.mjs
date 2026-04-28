import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import os from "node:os";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const demoDir = path.join(rootDir, "demo");
const outputDir = path.join(rootDir, "output", "playwright");

await fs.mkdir(outputDir, { recursive: true });

async function waitForExtensionId(userDataDir, extensionPath) {
  const securePreferencesPath = path.join(userDataDir, "Default", "Secure Preferences");
  const normalizedExtensionPath = path.resolve(extensionPath);

  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const rawPreferences = await fs.readFile(securePreferencesPath, "utf8");
      const preferences = JSON.parse(rawPreferences);
      const extensionEntries = Object.entries(preferences.extensions?.settings || {});
      const match = extensionEntries.find(([, value]) => path.resolve(value.path || "") === normalizedExtensionPath);
      if (match) {
        return match[0];
      }
    } catch {
      // Preferences are written asynchronously during browser startup.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error("Unable to resolve the unpacked extension ID from Chromium preferences.");
}

const server = http.createServer(async (request, response) => {
  const requestPath = request.url === "/" ? "/index.html" : request.url;
  const filePath = path.normalize(path.join(demoDir, requestPath));

  if (!filePath.startsWith(demoDir)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const file = await fs.readFile(filePath);
    const contentType = filePath.endsWith(".html") ? "text/html; charset=utf-8" : "text/plain; charset=utf-8";
    response.writeHead(200, { "content-type": contentType });
    response.end(file);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});

const port = await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    resolve(address.port);
  });
});

const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "tra-profile-"));
console.log(`Serving demo on http://127.0.0.1:${port}`);

const context = await chromium.launchPersistentContext(userDataDir, {
  headless: false,
  args: [
    `--disable-extensions-except=${rootDir}`,
    `--load-extension=${rootDir}`
  ]
});

try {
  const extensionId = await waitForExtensionId(userDataDir, rootDir);
  console.log(`Loaded extension ${extensionId}`);
  const demoUrl = `http://127.0.0.1:${port}/index.html`;
  const popupUrl = `chrome-extension://${extensionId}/popup.html`;
  const demoPage = await context.newPage();
  await demoPage.goto(demoUrl, { waitUntil: "networkidle" });

  let popupPage = await context.newPage();
  await popupPage.goto(popupUrl, { waitUntil: "domcontentloaded" });

  await popupPage.getByLabel("Find").fill("alpha");
  await popupPage.getByLabel("Replace with").fill("omega");
  await popupPage.getByRole("button", { name: "Replace all" }).click();
  await popupPage.waitForFunction(() => document.getElementById("result-text")?.textContent?.includes("Replaced 8 matches"));

  const valuesAfterAll = await demoPage.evaluate(() => ({
    notes: document.getElementById("notes-area").value,
    support: document.getElementById("support-area").value,
    subject: document.getElementById("subject-line").value,
    rich: document.getElementById("rich-editor").innerText
  }));

  if (Object.values(valuesAfterAll).some((value) => value.includes("alpha"))) {
    throw new Error("Replace-all across all editables did not complete.");
  }

  await demoPage.goto(demoUrl, { waitUntil: "networkidle" });

  await popupPage.getByRole("button", { name: "Pick areas on page" }).click();
  await demoPage.locator("#notes-area").click();
  await demoPage.locator("#subject-line").click();
  await demoPage.keyboard.press("Escape");

  popupPage = await context.newPage();
  await popupPage.goto(popupUrl, { waitUntil: "domcontentloaded" });
  await popupPage.getByLabel("Find").fill("alpha");
  await popupPage.getByLabel("Replace with").fill("delta");
  await popupPage.getByLabel("Picked areas").check();
  await popupPage.getByRole("button", { name: "Replace all" }).click();
  await popupPage.waitForFunction(() => document.getElementById("result-text")?.textContent?.includes("Replaced 4 matches"));

  const valuesAfterPicked = await demoPage.evaluate(() => ({
    notes: document.getElementById("notes-area").value,
    support: document.getElementById("support-area").value,
    subject: document.getElementById("subject-line").value,
    rich: document.getElementById("rich-editor").innerText
  }));

  if (!valuesAfterPicked.notes.includes("delta") || !valuesAfterPicked.subject.includes("delta")) {
    throw new Error("Picked-area replace did not update the selected fields.");
  }

  if (!valuesAfterPicked.support.includes("alpha") || !valuesAfterPicked.rich.includes("alpha")) {
    throw new Error("Picked-area replace leaked into non-selected targets.");
  }

  await demoPage.screenshot({ path: path.join(outputDir, "smoke-test-result.png"), fullPage: true });
  console.log("Smoke test passed.");
} finally {
  await context.close();
  server.close();
}
