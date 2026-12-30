#!/usr/bin/env node
// Runs on your own computer. Changes the files in the folder and prints the report. Nothing goes to GitHub.
import { install } from "./blood.mjs";
import { freshblood } from "./freshblood.mjs";
import { openGitHub } from "./github.mjs";

const HELP = "Usage: node src/cli.mjs [folder] [--to 0.0.28] [--no-test]\n\nUpdates the Blood project in the folder and prints the report.\nThe folder has to be a git checkout without uncommitted changes. Nothing goes to GitHub.";
const args = process.argv.slice(2); let version = "latest", test = true, dir = null, odd = null;
for (let i = 0; i < args.length; i++) { if (args[i] === "--to") version = (args[++i] ?? "").replace(/^v/, ""); else if (args[i] === "--no-test") test = false; else if (args[i].startsWith("-") || dir) odd = args[i]; else dir = args[i]; }
if (odd) { console.error(HELP); process.exitCode = /^(-h|--help)$/.test(odd) ? 0 : 2; } else try {
  const r = await freshblood({ dir: dir ?? ".", version, test, dryRun: true, github: openGitHub({ token: process.env.GITHUB_TOKEN }), install, log: (t) => console.error(t) });
  if (r.body) console.log(`# ${r.title}\n\n${r.body}`); process.exitCode = r.result === "broke" || r.result === "already-broken" ? 1 : 0;
} catch (e) { console.error(e.message); process.exitCode = 2; }
