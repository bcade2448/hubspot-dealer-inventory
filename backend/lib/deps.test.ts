import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const BACKEND = `${ROOT}/backend`;

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = `${dir}/${e}`;
    if (e === "node_modules") return [];
    if (statSync(p).isDirectory()) return tsFiles(p);
    return e.endsWith(".ts") && !e.endsWith(".test.ts") ? [p] : [];
  });
}

const IMPORT_RE = /^\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/gm;

function importsOf(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(IMPORT_RE)].map((m) => m[1]);
}

/** Resolve a relative `./x.js` specifier back to the `.ts` source it came from. */
function resolveLocal(from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const p = resolve(dirname(from), spec).replace(/\.js$/, ".ts");
  return existsSync(p) ? p : null;
}

/**
 * The deployed bundle has node_modules only under backend/. Node resolves packages by walking
 * up from the importing file, so a bare import inside sync/src looks for /var/task/node_modules
 * — which does not exist — and the function dies at module load with ERR_MODULE_NOT_FOUND,
 * taking down the settings panel and every dealer's hourly sync at once. Code needing an npm
 * package belongs in backend/lib. This has happened; the guard is cheaper than the next outage.
 *
 * Only files actually reachable from backend matter — sync's own CLI entry points run locally
 * against sync/node_modules and are free to import whatever they like.
 */
test("no sync/src file reachable from backend imports an npm package", () => {
  const seen = new Set<string>();
  const queue = tsFiles(BACKEND);
  const offenders: string[] = [];

  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const inSync = file.includes("/sync/src/");
    for (const spec of importsOf(file)) {
      const local = resolveLocal(file, spec);
      if (local) { queue.push(local); continue; }
      if (inSync && !spec.startsWith("node:")) {
        offenders.push(`${file.replace(ROOT + "/", "")} → ${spec}`);
      }
    }
  }

  assert.deepEqual(offenders, [],
    `these will not resolve in the deployed bundle; move the code to backend/lib:\n${offenders.join("\n")}`);
});
