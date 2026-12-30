// The whole way with a pretend GitHub and a pretend Blood. The pretend Blood reads what to do from a file `blood.json`.
import assert from "node:assert/strict"; import { execFileSync } from "node:child_process"; import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"; import http from "node:http"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { test } from "node:test";
import { freshblood } from "../src/freshblood.mjs"; import { openGitHub } from "../src/github.mjs";
const quiet = { log() {} }, skip = process.platform === "win32" && "needs a Unix shell";
const FAKE = `#!/usr/bin/env node
const fs = require("fs"), v = require("path").basename(__dirname), a = process.argv.slice(2), say = (t, c = 0) => { console.log(t); process.exit(c); }, src = fs.readFileSync("main.blood", "utf8"), plan = JSON.parse(fs.readFileSync("blood.json", "utf8"));
if (process.env.GITHUB_TOKEN || process.env.INPUT_TOKEN) say("TOKEN SEEN", 1); if ((plan.fetch ?? []).includes(v) && a[1] === "fetch") say("package not found", 1);
if (a[0] === "pkg") { if (a[1] === "update") fs.writeFileSync("package.lock", fs.readFileSync("package.lock", "utf8").replace(/v0\\.0\\.\\d+/, "v" + v)); say("packages"); }
if (a[0] === "rewrite") { fs.writeFileSync("main.blood", src.replaceAll("OldName", "NewName")); fs.mkdirSync(".blood", { recursive: true }); fs.writeFileSync(".blood/cache", "x"); say("  std.gone: removed; use std.new\\n1 file changed, 1 note."); }
if (a[0] === "check") (plan.check ?? []).includes(v) || (v === "0.0.28" && src.includes("OldName")) ? say("rejected unbound_name", 1) : say("ok: check");
if (a[0] === "test") { fs.writeFileSync("left-by-test.txt", "x"); fs.writeFileSync("main.blood", src + "// touched by a test\\n"); (plan.test ?? []).includes(v) ? say("assertion_failed: 0 < 1", 1) : (plan.none ?? []).includes(v) ? say("refused : no matching tests\\nlisted=0 picked=0 refused=1", 2) : (plan.refused ?? []).includes(v) ? say("refused : unbound_name\\nlisted=0 picked=3 refused=1", 2) : say("ok listed=0 picked=" + (plan.count?.[v] ?? 2) + " passed=2"); }
say("?", 9);
`;
const LOCK = 'Lock { deps: [ LockedDep { name: "csv" url: "https://github.com/anomalyco/blood.git" ref: "refs/tags/v0.0.25" } ] }';
function project({ pin = "0.0.25", plan = {}, lock = true } = {}) {
  const d = mkdtempSync(join(tmpdir(), "fb-")), git = (...a) => execFileSync("git", a, { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  writeFileSync(join(d, "package.blood"), `Package {\n    name: "a"\n${pin ? `    toolchain: "${pin}"\n` : ""}}\n`); writeFileSync(join(d, "main.blood"), "use OldName\n"); writeFileSync(join(d, "blood.json"), JSON.stringify(plan)); if (lock) writeFileSync(join(d, "package.lock"), LOCK);
  git("init", "-q", "-b", "main"); git("add", "-A"); git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "one"); return { d, git, base: git("rev-parse", "HEAD") };
}
const tools = mkdtempSync(join(tmpdir(), "fb-tools-")); for (const v of ["0.0.25", "0.0.28"]) { execFileSync("mkdir", ["-p", join(tools, v)]); writeFileSync(join(tools, v, "blood"), FAKE); chmodSync(join(tools, v, "blood"), 0o755); }
const install = async (v) => { if (!existsSync(join(tools, v))) throw new Error("no such release"); return join(tools, v, "blood"); };
async function pretend({ pulls = [], heads = {}, releases, forbid = false, noDraft = false } = {}) {
  const g = { drafts: [], pulls, heads, blobs: {}, trees: [], commits: {}, calls: [], n: 0 }, sha = () => (++g.n).toString(16).padStart(40, "a");
  const server = http.createServer(async (q, r) => {
    let b = ""; for await (const d of q) b += d; const body = b ? JSON.parse(b) : null, url = new URL(q.url, "http://x"), p = url.pathname.replace("/repos/me/app", ""), send = (v, s = 200) => { r.writeHead(s, { "content-type": "application/json" }); r.end(JSON.stringify(v)); }; g.calls.push(`${q.method} ${p}`);
    if (p.endsWith("/releases/latest")) return send({ tag_name: "v0.0.28" }); if (p.endsWith("/releases")) return send(releases ?? [{ tag_name: "v0.0.28", published_at: "2026-12-30T09:29:24Z", html_url: "https://example.test/28" }, { tag_name: "v0.0.25", published_at: "2026-12-27T06:47:00Z" }]);
    if (q.headers.authorization !== "Bearer tok") return send({ message: "no" }, 401);
    if (p === "/pulls" && q.method === "GET") { assert.equal(url.searchParams.get("head"), "me:freshblood/update"); return send(g.pulls); }
    if (p === "/pulls") { if (forbid) return send({ message: "GitHub Actions is not permitted to create or approve pull requests." }, 403); if (noDraft && body.draft) return send({ message: "Validation Failed", errors: [{ message: "Draft pull requests are not supported" }] }, 422); const x = { number: 7, state: "open", node_id: "PR_7", html_url: "https://example.test/pull/7", ...body, base: { ref: body.base } }; g.pulls.unshift(x); return send(x, 201); }
    if (p === "/graphql") { g.drafts.push(/^mutation\(\$id: ID!\) \{ (\w+)/.exec(body.query)[1]); return send({ data: {} }); }
    if (p.startsWith("/pulls/")) { Object.assign(g.pulls.find((x) => x.number === Number(p.slice(7))), body); return send(g.pulls.find((x) => x.number === Number(p.slice(7)))); }
    if (p.startsWith("/git/ref/heads/")) { const h = g.heads[p.slice(15)]; return h ? send({ object: { sha: h } }) : send({ message: "Not Found" }, 404); }
    if (p.startsWith("/git/commits/")) return send(g.commits[p.slice(13)] ?? { message: "one", tree: { sha: "t0" } });
    if (p === "/git/blobs") { const s = sha(); g.blobs[s] = Buffer.from(body.content, "base64").toString(); return send({ sha: s }, 201); } if (p === "/git/trees") { g.trees.push(body); return send({ sha: sha() }, 201); }
    if (p === "/git/commits") { const s = sha(); g.commits[s] = { ...body, tree: { sha: body.tree } }; return send({ sha: s }, 201); } if (p === "/git/refs") { g.heads[body.ref.slice(11)] = body.sha; return send({}, 201); } if (p.startsWith("/git/refs/heads/")) { assert.equal(body.force, true); g.heads[p.slice(16)] = body.sha; return send({}); } send({ message: "?" }, 404);
  }); await new Promise((d) => server.listen(0, "127.0.0.1", d)); g.github = openGitHub({ token: "tok", repo: "me/app", api: `http://127.0.0.1:${server.address().port}`, bloodApi: `http://127.0.0.1:${server.address().port}` }); g.stop = () => { server.closeAllConnections(); server.close(); }; g.files = () => Object.fromEntries((g.trees.at(-1)?.tree ?? []).map((f) => [f.path, f.sha && g.blobs[f.sha]])); return g;
}
const go = (p, g, more = {}) => freshblood({ dir: p.d, into: "main", github: g.github, install, system: "linux-x86_64", ...quiet, ...more });

test("a good update becomes a pull request with only the update in it", { skip }, async () => {
  process.env.GITHUB_TOKEN = "x"; process.env.INPUT_TOKEN = "x"; const p = project(), g = await pretend(), r = await go(p, g); assert.equal(r.result, "safe"); assert.equal(r.url, "https://example.test/pull/7"); const pr = g.pulls[0]; assert.equal(pr.title, "Update Blood 0.0.25 to 0.0.28: safe"); assert.equal(pr.draft, false); assert.equal(pr.base.ref, "main"); assert.equal(pr.head, "freshblood/update");
  assert.deepEqual(g.files(), { "main.blood": "use NewName\n", "package.blood": 'Package {\n    name: "a"\n    toolchain: "0.0.28"\n}\n', "package.lock": LOCK.replace("0.0.25", "0.0.28") }, "nothing a test left behind, and no cache"); assert.match(pr.body, /std\.gone: removed; use std\.new/); assert.doesNotMatch(pr.body, /1 file changed/); assert.match(pr.body, /all of its tests pass \(2\)/); assert.match(pr.body, /example\.test\/28/); const c = g.commits[g.heads["freshblood/update"]]; assert.deepEqual(c.parents, [p.base]); assert.match(c.message, /^Freshblood: /);
  const calls = g.calls.length, again = await go(project2(p), g); assert.equal(again.result, "skipped"); assert.ok(!g.calls.slice(calls).some((x) => /^(POST|PATCH)/.test(x)), "a second run changes nothing"); g.stop();
});
const project2 = (p) => { p.git("checkout", "-q", "--", "."); p.git("clean", "-fdq"); return p; };
test("a breaking update is a draft that shows the error", { skip }, async () => { const g = await pretend(), r = await go(project({ plan: { test: ["0.0.28"] } }), g); assert.equal(r.result, "broke"); assert.equal(g.pulls[0].draft, true); assert.match(g.pulls[0].body, /assertion_failed: 0 < 1/); assert.match(g.pulls[0].body, /\| blood test \| passed \| failed \|/); g.stop(); });
test("a project that failed before isn't blamed on the update", { skip }, async () => { const g = await pretend({ noDraft: true }), r = await go(project({ plan: { test: ["0.0.25", "0.0.28"] } }), g); assert.equal(r.result, "already-broken"); assert.equal(g.pulls[0].draft, false, "private repositories without drafts work too"); assert.match(g.pulls[0].body, /may not be the cause/); g.stop(); });
test("an update that repairs the project is safe", { skip }, async () => { const g = await pretend(), r = await go(project({ plan: { test: ["0.0.25"] } }), g); assert.equal(r.result, "safe"); g.stop(); });
test("no tests, no pin, and an old release that is gone", { skip }, async () => {
  let g = await pretend(), r = await go(project({ plan: { none: ["0.0.25", "0.0.28"] } }), g); assert.equal(r.result, "safe"); assert.match(r.body, /has no tests/); g.stop();
  g = await pretend(); const p = project({ pin: null, lock: false }); writeFileSync(join(p.d, "main.blood"), "use NewName\n"); p.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "two"); r = await go(p, g); assert.equal(r.title, "Use Blood 0.0.28: safe"); assert.equal(g.files()["package.blood"], 'Package {\n    toolchain: "0.0.28"\n    name: "a"\n}\n'); assert.match(r.body, /didn't pin/); g.stop();
  g = await pretend(); r = await go(project({ pin: "0.0.20", plan: { check: ["0.0.28"] } }), g); assert.equal(r.result, "broke"); assert.match(r.body, /can't tell if the update is the cause/); g.stop();
});
test("nothing to do, a closed pull request and somebody's commits are respected", { skip }, async () => {
  let g = await pretend(), r = await go(project({ pin: "0.0.28" }), g); assert.equal(r.result, "fresh"); g.stop();
  g = await pretend({ pulls: [{ number: 3, state: "closed", merged_at: null, body: "<!-- freshblood to=0.0.28 base=abcdef1 -->", html_url: "u" }] }); r = await go(project(), g); assert.match(r.why, /You closed/); g.stop();
  g = await pretend({ pulls: [{ number: 3, state: "open", body: "<!-- freshblood to=0.0.27 base=abcdef1 -->", html_url: "u" }], heads: { "freshblood/update": "ff" } }); r = await go(project(), g); assert.match(r.why, /aren't Freshblood's/); assert.equal(g.heads["freshblood/update"], "ff");
  g.commits.ff = { message: "Freshblood: Update Blood 0.0.25 to 0.0.27: safe", tree: { sha: "t" } }; r = await go(project(), g); assert.equal(r.result, "safe"); assert.equal(g.pulls.length, 1); assert.equal(g.pulls[0].title, "Update Blood 0.0.25 to 0.0.28: safe", "the open one moves to the newer release"); assert.notEqual(g.heads["freshblood/update"], "ff"); g.stop();
});
test("a dry run writes nothing, and a missing permission is explained", { skip }, async () => {
  let g = await pretend(), r = await go(project(), g, { dryRun: true, into: null }); assert.equal(r.result, "safe"); assert.ok(g.calls.every((c) => /releases/.test(c))); g.stop();
  g = await pretend({ forbid: true }); await assert.rejects(go(project(), g), /Allow GitHub Actions to create and approve/); g.stop(); g = await pretend(); await assert.rejects(go(project(), g, { into: null }), /has to run on a branch/); await assert.rejects(go(project(), g, { version: "0.0.28; rm" }), /isn't a Blood version/);
  const p = project(); writeFileSync(join(p.d, "main.blood"), "mine"); await assert.rejects(go(p, g), /aren't committed/); assert.equal(readFileSync(join(p.d, "main.blood"), "utf8"), "mine"); g.stop();
});
test("tests that didn't run are never called safe", { skip }, async () => {
  let g = await pretend(), r = await go(project({ plan: { refused: ["0.0.28"] } }), g); assert.equal(r.result, "broke"); assert.match(r.body, /refused : unbound_name/); g.stop(); g = await pretend(); r = await go(project({ plan: { fetch: ["0.0.28"] } }), g); assert.equal(r.result, "broke"); assert.match(r.body, /blood pkg fetch \| passed \| failed/); assert.match(r.body, /blood check \| passed \| not run/); g.stop();
  g = await pretend(); r = await go(project({ plan: { count: { "0.0.25": 12, "0.0.28": 3 } } }), g); assert.match(r.body, /Look at this:\*\* Blood 0\.0\.25 found 12 tests and Blood 0\.0\.28 found 3 tests/); g.stop(); g = await pretend(); r = await go(project({ plan: { none: ["0.0.28"] } }), g); assert.match(r.body, /found 2 tests and Blood 0\.0\.28 found 0 tests/); g.stop();
});
test("commits of somebody else are never overwritten, also not after closing or during the tests", { skip }, async () => {
  const theirs = { "freshblood/update": "ee" }, closed = { number: 3, state: "closed", merged_at: null, body: "<!-- freshblood to=0.0.27 base=abcdef1 -->", html_url: "u" }; let g = await pretend({ pulls: [closed], heads: { ...theirs } }), r = await go(project(), g); assert.equal(r.result, "skipped"); assert.equal(g.heads["freshblood/update"], "ee"); g.stop();
  g = await pretend({ heads: { ...theirs } }); r = await go(project(), g); assert.equal(r.result, "skipped", "a branch of that name without a pull request"); g.stop(); g = await pretend({ pulls: [{ ...closed, merged_at: "2026-12-29" }], heads: { ...theirs } }); r = await go(project(), g); assert.equal(r.result, "safe", "merged work is safe on the main branch"); g.stop();
  g = await pretend(); r = await go(project(), g, { install: async (v) => { g.heads["freshblood/update"] = "dd"; return install(v); } }); assert.match(r.why, /in the meantime/); assert.equal(g.heads["freshblood/update"], "dd"); g.stop();
  g = await pretend(); await assert.rejects(go(project(), g, { branch: "main" }), /can't be the branch/); assert.equal(g.calls.length, 0); g.stop(); g = await pretend({ pulls: [{ number: 4, state: "open", base: { ref: "next" }, body: "", html_url: "u" }] }); r = await go(project(), g); assert.match(r.why, /into next/); g.stop();
});
test("a draft is made ready when a newer release works, and the other way round", { skip }, async () => {
  const pull = { number: 7, node_id: "PR_7", state: "open", draft: true, base: { ref: "main" }, body: "<!-- freshblood to=0.0.27 base=abcdef1 -->", html_url: "u" }, ours = async (g) => { g.commits.ff = { message: "Freshblood: x", tree: { sha: "t" } }; return g; }; let g = await ours(await pretend({ pulls: [{ ...pull }], heads: { "freshblood/update": "ff" } })); await go(project(), g); assert.deepEqual(g.drafts, ["markPullRequestReadyForReview"]); g.stop();
  g = await ours(await pretend({ pulls: [{ ...pull, draft: false }], heads: { "freshblood/update": "ff" } })); await go(project({ plan: { test: ["0.0.28"] } }), g); assert.deepEqual(g.drafts, ["convertPullRequestToDraft"]); g.stop();
});
test("never backwards, and never on a computer Blood has no download for", { skip }, async () => {
  let g = await pretend(), p = project({ pin: null }); writeFileSync(join(p.d, "package.lock"), LOCK.replace("0.0.25", "0.0.30")); p.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "two"); let r = await go(p, g); assert.equal(r.result, "fresh"); await assert.rejects(go(project(), g, { system: null }), /runs on Linux/); g.stop();
});
test("a project in a folder, in a workspace, with odd file names and no git name set", { skip }, async () => {
  const p = project({ pin: null, lock: false }); mkdirSync(join(p.d, "app dir")); for (const f of ["package.blood", "main.blood", "blood.json"]) p.git("mv", f, `app dir/${f}`); writeFileSync(join(p.d, "workspace.blood"), 'Workspace { members: ["app dir"], toolchain: "0.0.25" }\n'); for (const f of ["main.blood", "blood.json"]) writeFileSync(join(p.d, f), readFileSync(join(p.d, "app dir", f))); p.git("add", "-A"); p.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "two");
  const keep = { HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME }; process.env.HOME = mkdtempSync(join(tmpdir(), "fb-home-")); delete process.env.XDG_CONFIG_HOME; const g = await pretend(); let r; try { r = await go(p, g, { dir: join(p.d, "app dir") }); } finally { for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v); }
  assert.equal(r.result, "safe"); assert.equal(g.files()["workspace.blood"], 'Workspace { members: ["app dir"], toolchain: "0.0.28" }\n'); assert.ok(!("app dir/package.blood" in g.files()), "a member can't have a version"); g.stop();
});
