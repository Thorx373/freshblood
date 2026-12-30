// Running commands, and installing Blood with its own installer.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isVersion } from "./versions.mjs";

// What a project's tests and packages get to see: nothing of GitHub's, and nothing that looks like a secret.
const HIDDEN = /^(INPUT_|ACTIONS_|GITHUB_|GH_)|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|(^|_)(KEY|PAT|AUTH)$/i;
export const safeEnv = (env = process.env) => ({ ...Object.fromEntries(Object.entries(env).filter(([k]) => !HIDDEN.test(k))), GIT_TERMINAL_PROMPT: "0" });

const plain = (t) => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r\n/g, "\n");
// Never through a shell. `text` is everything it printed, cut to the end, where the errors are. `out` is its bare output.
export function run(command, args, { cwd, env = safeEnv(), minutes = 20, echo = null } = {}) {
  return new Promise((done) => {
    let text = "", out = "", late = false, over = false; const began = Date.now(), child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    const kill = () => { try { process.kill(-child.pid, "SIGKILL"); } catch { try { child.kill("SIGKILL"); } catch { /* gone already */ } } }, timer = setTimeout(() => { late = true; kill(); }, minutes * 60_000);
    const take = (d) => { echo?.(d); text = (text + d).slice(-200_000); };
    child.stdout.setEncoding("utf8").on("data", (d) => { out += d; if (out.length > 50_000_000) out = out.slice(-50_000_000); take(d); }); child.stderr.setEncoding("utf8").on("data", take);
    const end = (code) => { if (over) return; over = true; clearTimeout(timer); done({ code: late ? 124 : code ?? 1, ok: code === 0 && !late, text: plain(text).trim() + (late ? `\nStopped after ${minutes} minutes.` : ""), out, seconds: Math.round((Date.now() - began) / 1000) }); };
    child.on("error", (e) => { text += e.message; end(127); }); child.on("close", end);
    child.on("exit", (code) => setTimeout(() => { if (!over) { kill(); end(code); } }, 5000).unref()); // something it started is still running and would keep us waiting
  });
}

const home = () => process.env.BLOOD_HOME || join(homedir(), ".blood");
export const bloodPath = (version) => join(home(), "toolchains", `v${version}`, "blood");

// The installer of the release itself. It checks the download against the release's checksums.
export async function install(version) {
  if (!isVersion(version)) throw new Error(`"${version}" isn't a Blood version.`);
  const blood = bloodPath(version); if (existsSync(blood)) return blood;
  const url = `https://raw.githubusercontent.com/anomalyco/blood/v${version}/tools/install/install.sh`, r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(r.status === 404 ? `There is no Blood ${version}.` : `Couldn't get the installer of Blood ${version} (${r.status}).`);
  const script = join(mkdtempSync(join(tmpdir(), "freshblood-")), "install.sh"); writeFileSync(script, await r.text());
  const done = await run("sh", [script, "--version", version, "--no-default"], { minutes: 15 });
  if (!done.ok || !existsSync(blood)) throw new Error(`Blood ${version} didn't install:\n${done.text.slice(-1500)}`);
  return blood;
}
