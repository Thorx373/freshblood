// Runs as a GitHub Action.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { install } from "./blood.mjs";
import { freshblood } from "./freshblood.mjs";
import { openGitHub } from "./github.mjs";

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] ?? "").trim(), yes = (name) => input(name).toLowerCase() === "true";
const write = (file, text) => { if (process.env[file]) appendFileSync(process.env[file], `${text}\n`); };
const resume = randomUUID(); let failed = null; console.log(`::stop-commands::${resume}`); // what a test prints is never a command for GitHub
try {
  const hours = Number(input("minimum-age-hours") || 0); if (!(hours >= 0)) throw new Error("minimum-age-hours has to be a number.");
  const onBranch = process.env.GITHUB_REF_TYPE === "branch" && !process.env.GITHUB_HEAD_REF ? process.env.GITHUB_REF_NAME : null;
  const r = await freshblood({
    dir: resolve(process.env.GITHUB_WORKSPACE || ".", input("directory") || "."), version: (input("version") || "latest").replace(/^v/, ""), minimumAgeHours: hours, test: input("test").toLowerCase() !== "false", dryRun: yes("dry-run"),
    branch: input("branch") || "freshblood/update", into: onBranch, github: openGitHub({ token: input("token"), repo: process.env.GITHUB_REPOSITORY, api: process.env.GITHUB_API_URL || undefined }), install, echo: (d) => process.stdout.write(d),
  });
  for (const [k, v] of Object.entries({ result: r.result, from: r.from ?? "", to: r.to ?? "", "pull-request": r.url ?? "" })) write("GITHUB_OUTPUT", `${k}=${v}`);
  write("GITHUB_STEP_SUMMARY", r.body ?? r.why ?? `Already on Blood ${r.from}. Nothing to do.`);
} catch (e) { failed = e; }
console.log(`\n::${resume}::`);
if (failed) { console.log(`::error title=Freshblood::${failed.message.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`); process.exitCode = 1; }
