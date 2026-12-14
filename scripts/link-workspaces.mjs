#!/usr/bin/env node
/* link-workspaces.mjs — make `@drsamonline/*` resolve, without a registry.
 *
 * Why this exists: `package.json` has pointed `npm run link` at this file for a
 * long time and **the file did not exist**. On a fresh clone that left the suite
 * red in a way that reads like 69 broken tests: every test importing
 * `@drsamonline/telemetry` (or any other workspace package) died with
 * ERR_MODULE_NOT_FOUND, because nothing had put the packages where node looks.
 * Measured 2026-12-14, before `npm install`: 158 tests, 89 pass, 69 fail. After:
 * 656 tests, 656 pass, 0 fail — the 69 were one missing link, not 69 defects.
 *
 *   npm run link            # symlink every packages/* into node_modules/@drsamonline
 *   npm run link -- --check # exit 1 if any workspace package does not resolve
 *
 * A symlink and not a copy: a copy is a second version of the package that
 * drifts from the one under test the first time somebody edits it.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCOPE = "@drsamonline";
const checkOnly = process.argv.includes("--check");

/** Every workspace package, by name and directory. */
export function workspaces(root = ROOT) {
  const out = [];
  const base = path.join(root, "packages");
  if (!fs.existsSync(base)) return out;
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifest = path.join(base, entry.name, "package.json");
    if (!fs.existsSync(manifest)) continue;
    let name;
    try {
      name = JSON.parse(fs.readFileSync(manifest, "utf8")).name;
    } catch (error) {
      console.error(`link-workspaces: ${entry.name}/package.json is not JSON — ${error.message}`);
      process.exit(2);
    }
    if (!name) {
      console.error(`link-workspaces: ${entry.name}/package.json has no name`);
      process.exit(2);
    }
    out.push({ name, dir: path.join(base, entry.name), short: entry.name });
  }
  return out;
}

function link(scopeDir, pkg) {
  const target = path.join(scopeDir, pkg.name.slice(SCOPE.length + 1));
  let current = null;
  try {
    current = fs.readlinkSync(target);
  } catch {
    current = null;
  }
  if (current && path.resolve(scopeDir, current) === pkg.dir) return "already";
  fs.rmSync(target, { recursive: true, force: true });
  fs.symlinkSync(path.relative(scopeDir, pkg.dir), target, "dir");
  return "linked";
}

function resolves(scopeDir, pkg) {
  try {
    return fs.realpathSync(path.join(scopeDir, pkg.name.slice(SCOPE.length + 1))) === fs.realpathSync(pkg.dir);
  } catch {
    return false;
  }
}

function main() {
  const pkgs = workspaces();
  if (!pkgs.length) {
    console.error("link-workspaces: no packages/* with a package.json — nothing to link");
    return 2;
  }
  const scopeDir = path.join(ROOT, "node_modules", SCOPE);

  if (checkOnly) {
    const missing = pkgs.filter((p) => !resolves(scopeDir, p));
    for (const p of pkgs) {
      console.log(`${missing.includes(p) ? "MISSING" : "ok     "}  ${p.name}`);
    }
    if (missing.length) {
      console.error(
        `\n${missing.length} of ${pkgs.length} workspace packages do not resolve. ` +
          "Run `npm run link` (or `npm install`, which links workspaces itself)."
      );
      return 1;
    }
    console.log(`\nall ${pkgs.length} workspace packages resolve`);
    return 0;
  }

  fs.mkdirSync(scopeDir, { recursive: true });
  let linked = 0;
  for (const pkg of pkgs) {
    const state = link(scopeDir, pkg);
    if (state === "linked") linked++;
    console.log(`${state.padEnd(7)}  ${pkg.name} -> ${path.relative(ROOT, pkg.dir)}`);
  }
  console.log(`\n${pkgs.length} packages, ${linked} newly linked, ${pkgs.length - linked} already in place`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main());
}
