import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

const debuggerBase = process.env.CHROME_DEBUGGER ?? "http://127.0.0.1:9225";
const siteBase = (process.env.SITE_URL ?? "http://127.0.0.1:4175").replace(/\/$/, "");
const outputDirectory = process.argv[2];

if (!outputDirectory) {
  throw new Error("Usage: node tools/browser-smoke.mjs <screenshot-directory>");
}

class CdpClient {
  constructor(url) {
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.socket = new WebSocket(url);
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.socket.addEventListener("open", resolve, { once: true });
      this.socket.addEventListener("error", reject, { once: true });
    });

    this.socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const handler = this.pending.get(message.id);
        if (!handler) return;
        this.pending.delete(message.id);
        if (message.error) handler.reject(new Error(message.error.message));
        else handler.resolve(message.result);
        return;
      }

      const handlers = this.listeners.get(message.method) ?? [];
      this.listeners.delete(message.method);
      handlers.forEach((resolve) => resolve(message.params));
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  nextEvent(method) {
    return new Promise((resolve) => {
      const handlers = this.listeners.get(method) ?? [];
      handlers.push(resolve);
      this.listeners.set(method, handlers);
    });
  }

  close() {
    this.socket.close();
  }
}

async function evaluate(client, expression) {
  const response = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.text);
  }
  return response.result.value;
}

async function waitFor(client, expression, timeoutMilliseconds = 5000) {
  const deadline = Date.now() + timeoutMilliseconds;
  while (Date.now() < deadline) {
    if (await evaluate(client, expression)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for: ${expression}`);
}

async function navigate(client, url) {
  const loaded = client.nextEvent("Page.loadEventFired");
  await client.send("Page.navigate", { url });
  await loaded;
  await waitFor(
    client,
    "document.querySelectorAll('[data-scenario-grid] .scenario-card').length === 3",
  );
}

async function saveScreenshot(client, fileName) {
  const { data } = await client.send("Page.captureScreenshot", {
    captureBeyondViewport: false,
    format: "png",
    fromSurface: true,
  });
  await writeFile(`${outputDirectory}/${fileName}`, Buffer.from(data, "base64"));
}

await mkdir(outputDirectory, { recursive: true });

const target = await fetch(`${debuggerBase}/json/new?about:blank`, { method: "PUT" });
assert.equal(target.ok, true, `Could not create Chrome target: ${target.status}`);
const { webSocketDebuggerUrl } = await target.json();
const client = new CdpClient(webSocketDebuggerUrl);
await client.open();
await client.send("Page.enable");
await client.send("Runtime.enable");

await client.send("Emulation.setDeviceMetricsOverride", {
  deviceScaleFactor: 1,
  height: 1200,
  mobile: true,
  width: 390,
});
await navigate(client, `${siteBase}/?city=seattle`);

const mobile = await evaluate(
  client,
  `(() => {
    const heading = document.querySelector('h1').getBoundingClientRect();
    return {
      city: document.querySelector('[data-city-select]').value,
      headingRight: Math.round(heading.right),
      innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      summary: document.querySelector('[data-result-summary]').textContent,
    };
  })()`,
);
assert.equal(mobile.city, "seattle");
assert.ok(mobile.scrollWidth <= mobile.innerWidth, JSON.stringify(mobile));
assert.ok(mobile.headingRight <= mobile.innerWidth, JSON.stringify(mobile));
await saveScreenshot(client, "daylight-mobile.png");
await evaluate(
  client,
  "document.documentElement.style.scrollBehavior = 'auto'; document.querySelector('#calculator').scrollIntoView({ block: 'start' }); true",
);
const mobileAnchor = await evaluate(
  client,
  `({
    sectionTop: Math.round(document.querySelector('#calculator').getBoundingClientRect().top),
    topbarBottom: Math.round(document.querySelector('.topbar').getBoundingClientRect().bottom),
  })`,
);
assert.ok(mobileAnchor.sectionTop >= mobileAnchor.topbarBottom, JSON.stringify(mobileAnchor));
await saveScreenshot(client, "daylight-mobile-calculator.png");
await evaluate(
  client,
  "window.scrollTo(0, document.querySelector('.chart-section').offsetTop - 72); true",
);
await saveScreenshot(client, "daylight-mobile-chart.png");

await evaluate(
  client,
  `(() => {
    const select = document.querySelector('[data-city-select]');
    select.value = 'phoenix';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`,
);
await waitFor(client, "new URLSearchParams(location.search).get('city') === 'phoenix'");
const phoenix = await evaluate(
  client,
  `({
    city: document.querySelector('[data-city-select]').value,
    headline: document.querySelector('[data-result-headline]').textContent,
    summary: document.querySelector('[data-result-summary]').textContent,
    url: location.href,
  })`,
);
assert.equal(phoenix.city, "phoenix");
assert.match(phoenix.headline, /already avoids seasonal clock changes/);
assert.match(phoenix.summary, /no simulated clock shift/);

await client.send("Emulation.setDeviceMetricsOverride", {
  deviceScaleFactor: 1,
  height: 1200,
  mobile: false,
  width: 1440,
});
await navigate(client, `${siteBase}/?city=seattle`);
const desktop = await evaluate(
  client,
  `({
    innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    city: document.querySelector('[data-city-select]').value,
  })`,
);
assert.equal(desktop.city, "seattle");
assert.ok(desktop.scrollWidth <= desktop.innerWidth, JSON.stringify(desktop));
await saveScreenshot(client, "daylight-desktop.png");
await evaluate(
  client,
  "document.documentElement.style.scrollBehavior = 'auto'; document.querySelector('#calculator').scrollIntoView({ block: 'start' }); true",
);
const desktopAnchor = await evaluate(
  client,
  `({
    sectionTop: Math.round(document.querySelector('#calculator').getBoundingClientRect().top),
    topbarBottom: Math.round(document.querySelector('.topbar').getBoundingClientRect().bottom),
  })`,
);
assert.ok(desktopAnchor.sectionTop >= desktopAnchor.topbarBottom, JSON.stringify(desktopAnchor));
await saveScreenshot(client, "daylight-desktop-calculator.png");
await evaluate(
  client,
  "window.scrollTo(0, document.querySelector('.chart-section').offsetTop - 80); true",
);
await saveScreenshot(client, "daylight-desktop-chart.png");

console.log(JSON.stringify({ desktop, mobile, phoenix, siteBase }, null, 2));
client.close();
