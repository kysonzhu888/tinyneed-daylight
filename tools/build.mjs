import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";

const rootDirectory = new URL("../", import.meta.url);
const deployDirectory = new URL("../.deploy/", import.meta.url);

// This allowlist is a security boundary. Source config, tests, package metadata,
// wrangler.toml, and tools must never be copied into the public Pages bundle.
const publicItems = [
  "index.html",
  "404.html",
  "styles.css",
  "script.js",
  "robots.txt",
  "sitemap.xml",
  "ads.txt",
  "_headers",
  "about",
  "contact",
  "privacy",
  "assets",
  "src",
];

await rm(deployDirectory, { recursive: true, force: true });
await mkdir(deployDirectory, { recursive: true });

for (const publicItem of publicItems) {
  const source = new URL(publicItem, rootDirectory);
  if (!existsSync(source)) continue;
  const destination = new URL(publicItem, deployDirectory);
  await cp(source, destination, { recursive: true });
}

console.log("Built .deploy");
