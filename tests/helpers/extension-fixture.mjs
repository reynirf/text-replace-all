import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const rootDir = fileURLToPath(new URL("../..", import.meta.url));
const demoDir = path.join(rootDir, "demo");

function createDemoServer() {
  return http.createServer(async (request, response) => {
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
}

async function startDemoServer() {
  const server = createDemoServer();
  const port = await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(address.port);
    });
  });

  return {
    port,
    server,
    close() {
      return new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
    }
  };
}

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
      // Chromium writes extension preferences asynchronously during startup.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error("Unable to resolve the unpacked extension ID from Chromium preferences.");
}

export async function createExtensionSession() {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "tra-test-profile-"));
  const demoServer = await startDemoServer();
  const demoUrl = `http://127.0.0.1:${demoServer.port}/index.html`;

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${rootDir}`,
      `--load-extension=${rootDir}`
    ]
  });

  const extensionId = await waitForExtensionId(userDataDir, rootDir);
  const popupUrl = `chrome-extension://${extensionId}/popup.html`;
  const demoPage = await context.newPage();
  await demoPage.goto(demoUrl, { waitUntil: "networkidle" });

  return {
    context,
    demoPage,
    demoUrl,
    popupUrl,
    async openPopup() {
      const popupPage = await context.newPage();
      await popupPage.goto(popupUrl, { waitUntil: "domcontentloaded" });
      return popupPage;
    },
    async readDemoValues() {
      return demoPage.evaluate(() => ({
        notes: document.getElementById("notes-area").value,
        support: document.getElementById("support-area").value,
        subject: document.getElementById("subject-line").value,
        rich: document.getElementById("rich-editor").innerText
      }));
    },
    async close() {
      await context.close();
      await demoServer.close();
    }
  };
}
