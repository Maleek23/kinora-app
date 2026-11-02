/**
 * Capture desktop product shots from the running build.
 *
 *   node scripts/capture-shots.mjs
 *
 * Launches headless Edge with the DevTools protocol, signs in through the API,
 * drops real reference files into the app's file inputs and writes 1440x1000
 * PNGs to client/public/media/shots. Edge is killed on exit.
 */
import { spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const BASE = process.env.CHROMA_BASE || "http://127.0.0.1:5000";
const EMAIL = process.env.CHROMA_EMAIL;
const PASSWORD = process.env.CHROMA_PASSWORD;
if (!EMAIL || !PASSWORD) {
  throw new Error(
    "Set CHROMA_EMAIL and CHROMA_PASSWORD to a seeded account before capturing shots."
  );
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "client", "public", "media", "shots");
const PROFILE = path.join(os.tmpdir(), "chroma-shots-profile");
const PORT = 9333;

const EDGE = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => existsSync(p));
if (!EDGE) throw new Error("Microsoft Edge not found");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeout = 20000, label = "condition") {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await fn()) return true;
    } catch {}
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function login() {
  const r = await fetch(`${BASE}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  if (!r.ok) throw new Error(`login failed: HTTP ${r.status}`);
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith("connect.sid="));
  if (!cookie) throw new Error("no session cookie returned");
  const value = cookie.split(";")[0].slice("connect.sid=".length);
  return { value, body: await r.json() };
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) reject(new Error(`${m.error.message} (${m.error.code})`));
        else resolve(m.result);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function newTarget() {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" });
  if (!r.ok) throw new Error(`could not create target: ${r.status}`);
  return r.json();
}

async function main() {
  const auth = await login();
  console.log(`signed in as ${auth.body.email} (${auth.body.tier})`);

  await rm(PROFILE, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const edge = spawn(
    EDGE,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      "--window-size=1440,1000",
      "--force-device-scale-factor=1",
      "about:blank",
    ],
    { detached: false, stdio: "ignore" },
  );

  try {
    await waitFor(
      async () => (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok,
      15000,
      "devtools endpoint",
    );

    const target = await newTarget();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    const cdp = new CDP(ws);

    await cdp.send("Page.enable");
    await cdp.send("Network.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send("Network.setCookie", {
      name: "connect.sid",
      value: auth.value,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    });
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.setItem("theme", "light"); } catch {}`,
    });

    const evaluate = async (expression) => {
      const r = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    };

    const goto = async (url, readyText) => {
      await cdp.send("Page.navigate", { url: `${BASE}${url}` });
      await waitFor(async () => (await evaluate("document.readyState")) === "complete", 20000, `load ${url}`);
      if (readyText) {
        try {
          await waitFor(
            async () =>
              (await evaluate(
                `document.body.innerText.toLowerCase().includes(${JSON.stringify(readyText.toLowerCase())})`,
              )),
            20000,
            `text "${readyText}" on ${url}`,
          );
        } catch (err) {
          const text = await evaluate("document.body.innerText.slice(0, 300)");
          console.error(`[debug] ${url} -> ${await evaluate("location.pathname")}\n${text}`);
          throw err;
        }
      }
      await sleep(900);
    };

    const shot = async (file) => {
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(path.join(OUT, file), Buffer.from(data, "base64"));
      console.log(`wrote ${file}`);
    };

    const setFiles = async (selector, files) => {
      const root = await cdp.send("DOM.getDocument", { depth: -1 });
      const { nodeIds } = await cdp.send("DOM.querySelectorAll", {
        nodeId: root.root.nodeId,
        selector,
      });
      if (!nodeIds.length) throw new Error(`no nodes for ${selector}`);
      for (let i = 0; i < nodeIds.length && i < files.length; i += 1) {
        await cdp.send("DOM.setFileInputFiles", { nodeId: nodeIds[i], files: [files[i]] });
      }
      return nodeIds.length;
    };

    const clickText = async (text) => {
      const clicked = await evaluate(`(() => {
        const needle = ${JSON.stringify(text.toLowerCase())};
        const el = [...document.querySelectorAll("button, a")].find((node) =>
          (node.innerText || "").toLowerCase().includes(needle)
        );
        if (!el) return false;
        el.click();
        return true;
      })()`);
      if (!clicked) throw new Error(`no button matching "${text}"`);
    };

    const ref = (name) => path.join(ROOT, "attached_assets", "reference_grades", name);

    await goto("/", "Ways in");
    await shot("home.png");

    await goto("/studio?source=image", "Drop a reference frame");
    await setFiles('input[type="file"]', [ref("00_before.png")]);
    await sleep(700);
    await waitFor(async () => !(await evaluate(`document.body.innerText.includes("Drop a reference frame")`)), 30000, "image analysis");
    await sleep(1200);
    await shot("studio-image.png");

    await clickText("Continue to refine");
    await sleep(8000);
    await shot("studio-image-refine.png");

    await clickText("Create LUT");
    await sleep(12000);
    await clickText("Continue to preview").catch(() => null);
    await sleep(4000);
    await shot("studio-image-preview.png");

    await goto("/studio?source=pair", "Before — ungraded");
    await setFiles('input[type="file"]', [ref("00_before.png"), ref("03_cliff.png")]);
    await sleep(1200);
    await shot("studio-pair.png");

    await clickText("Continue to refine");
    await sleep(8000);
    await shot("studio-pair-refine.png");

    await clickText("Create LUT");
    await sleep(12000);
    await clickText("Continue to preview").catch(() => null);
    await sleep(4000);
    await shot("studio-pair-preview.png");

    // Dashboard was merged into the signed-in Home
    await goto("/", "Saved LUTs");
    await shot("home-desk.png");

    await goto("/analyze", "Analyze");
    const inputs = await setFiles('input[type="file"]', [ref("lut_03_cliff_33.cube")]);
    if (inputs) {
      await sleep(3500);
      await shot("analyze.png");
    }

    ws.close();
  } finally {
    edge.kill();
    await sleep(500);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
