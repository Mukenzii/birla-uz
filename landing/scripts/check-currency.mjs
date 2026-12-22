import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
for (const file of readdirSync(src, { recursive: true })) {
  if (!/\.(tsx?|json)$/.test(file)) continue;
  if (/\bUZS\b/.test(readFileSync(join(src, file), "utf8"))) {
    throw new Error(`${file}: English prices must use "500 000 sum"`);
  }
}
