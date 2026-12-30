// The update itself. Works on a clean checkout, changes the files, and says how it went. Knows nothing about GitHub.
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { run, safeEnv } from "./blood.mjs";
import { readProject, writePin } from "./versions.mjs";

const bloodEnv = () => ({ ...safeEnv(), BLOOD_TOOLCHAIN: "local", NO_COLOR: "1" }); // "local": this Blood, whatever version the project asks for

// Does the project check and pass its tests with this Blood? `failed` is the command that didn't work.
export async function examine(blood, dir, { test = true, echo } = {}) {
  const go = (...args) => run(blood, args, { cwd: dir, env: bloodEnv(), echo }), r = { ok: false, step: null, failed: null, fetch: null, check: null, test: null, count: null }, fail = (step, failed) => Object.assign(r, { step, failed });
  if (existsSync(join(dir, "package.lock"))) { r.fetch = await go("pkg", "fetch"); if (!r.fetch.ok) return fail("pkg fetch", r.fetch); }
  r.check = await go("check"); if (!r.check.ok) return fail("check", r.check);
  if (test) {
    const t = await go("test"), picked = /\bpicked=(\d+)/.exec(t.text)?.[1]; r.count = picked === undefined ? null : Number(picked);
    // Only "I found no tests" counts as having none. Every other failure is a failure.
    const none = t.code === 2 && r.count === 0 && /no matching tests/.test(t.text); r.test = { ...t, none }; if (!t.ok && !none) return fail("test", t);
  }
  r.ok = true; return r;
}

const git = async (dir, ...args) => { const r = await run("git", ["-c", "safe.directory=*", ...args], { cwd: dir }); if (!r.ok) throw new Error(`git ${args.find((a) => !a.startsWith("-") && !a.includes("="))}: ${r.text.slice(-400)}`); return r.out; };
const status = (root) => git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--ignore-submodules=all");
export const headOf = async (dir) => (await git(dir, "rev-parse", "HEAD")).trim();

// Every file the update touched, read before any test runs, so nothing a test does ends up in the pull request.
async function changes(root) {
  const files = []; for (const line of (await status(root)).split("\0").filter(Boolean)) { // two letters, a space, the path
    const path = line.slice(3), full = join(root, path); if (/(^|\/)\.blood\//.test(path)) continue; // the cache of older versions
    const now = lstatSync(full, { throwIfNoEntry: false }); if (!now) { files.push({ path, content: null }); continue; } if (!now.isFile()) continue; // links and folders are never part of an update
    files.push({ path, content: readFileSync(full), mode: (await git(root, "ls-files", "-s", "--", path)).startsWith("100755") ? "100755" : "100644" });
  } return files;
}

export async function update({ dir, from, to, oldBlood, newBlood, test = true, echo = null, log = console.log }) {
  dir = resolve(dir); const root = resolve(dir, (await git(dir, "rev-parse", "--show-toplevel")).trim());
  if (await status(root)) throw new Error("The checkout has changes that aren't committed. Freshblood needs a clean one.");
  const project = readProject(dir), steps = []; let before = null; dir = project.dir;
  if (oldBlood) {
    log(`Trying the project on Blood ${from} first`); before = await examine(oldBlood, dir, { test, echo });
    if (await status(root)) { await git(root, "stash", "push", "--include-untracked", "--quiet", "--message", "Files the tests left behind (Freshblood)"); log("The tests left files behind. They are put away with git stash."); }
  }
  const step = async (name, ...args) => { const command = `blood ${args.join(" ")}`; log(command); steps.push({ name, command, ...(await run(newBlood, args, { cwd: dir, env: bloodEnv(), echo })) }); };
  if (project.lock) await step("packages", "pkg", "update");
  if (from) await step("rewrite", "rewrite", "--to", to, "--from", from, "--apply", "--allow-dirty");
  if (!writePin(project, to)) steps.push({ name: "pin", command: `toolchain: "${to}"`, ok: false, text: "Freshblood couldn't write this into the manifest. Please add it yourself." });
  const files = await changes(root); log(`Trying the project on Blood ${to}`);
  const after = await examine(newBlood, dir, { test, echo });
  return { result: after.ok ? "safe" : before && !before.ok ? "already-broken" : "broke", from, to, before, after, steps, files, pinned: Boolean(project.pin) };
}
