import assert from "node:assert/strict"; import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { dirname, join } from "node:path"; import { test } from "node:test";
import { compare, pickRelease, readProject, writePin } from "../src/versions.mjs"; import { block, readMarker, report, title } from "../src/report.mjs"; import { run, safeEnv } from "../src/blood.mjs";
const folder = (files) => { const d = mkdtempSync(join(tmpdir(), "fb-")); for (const [f, t] of Object.entries(files)) { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), t); } return d; };
const dep = (url, ref) => `    LockedDep {\n      name: "x"\n      url: "${url}"\n      ref: "${ref}"\n    }\n`, OWN = "https://github.com/anomalyco/blood.git", pinned = (text, v = "0.0.28") => { const d = folder({ "package.blood": text }), ok = writePin(readProject(d), v); return ok && readFileSync(join(d, "package.blood"), "utf8"); };
const out = (v, hours, more = {}) => ({ tag_name: `v${v}`, published_at: new Date(Date.now() - hours * 3_600_000).toISOString(), html_url: v, ...more });

test("versions are compared as numbers", () => { assert.ok(compare("0.0.10", "0.0.9") > 0); assert.ok(compare("0.1.0", "0.0.99") > 0); assert.equal(compare("1.2.3", "1.2.3"), 0); });
test("the version comes from the pin, then .blood-version, then the lock", () => {
  const lock = `Lock {\n  deps: [\n${dep(OWN, "refs/tags/v0.0.24")}${dep("https://github.com/someone/lib.git", "refs/tags/v1.4.0")}${dep(OWN, "refs/tags/v0.0.21")}  ]\n}`; assert.equal(readProject(folder({ "package.blood": 'Package {\n    name: "a"\n    toolchain: "0.0.25"\n}', "package.lock": lock })).from, "0.0.25");
  assert.equal(readProject(folder({ "package.blood": 'Package { name: "a" }', ".blood-version": "v0.0.23\n", "package.lock": lock })).from, "0.0.23"); assert.equal(readProject(folder({ "package.blood": 'Package { name: "a" }', "package.lock": lock })).from, "0.0.24");
  assert.equal(readProject(folder({ "package.blood": 'Package {\n    // toolchain: "0.0.1"\n    name: "a"\n}' })).from, null); assert.throws(() => readProject(folder({})), /no workspace\.blood/);
  assert.match(readProject(folder({ "package.blood": "Package { }", "workspace.blood": 'Workspace { toolchain: "0.0.9" }' })).manifest, /workspace\.blood$/);
});
test("the pin is changed in place, or added when there is none, also with Windows line ends", () => {
  let d = folder({ "package.blood": 'Package {\r\n    name: "a"\r\n    toolchain: "0.0.25" // keep\r\n}\r\n', ".blood-version": "0.0.25\n" }); assert.ok(writePin(readProject(d), "0.0.28")); assert.equal(readFileSync(join(d, "package.blood"), "utf8"), 'Package {\r\n    name: "a"\r\n    toolchain: "0.0.28" // keep\r\n}\r\n'); assert.equal(readFileSync(join(d, ".blood-version"), "utf8"), "0.0.28\n");
  d = folder({ "package.blood": 'Package {\r\n    name: "a"\r\n}\r\n' }); assert.ok(writePin(readProject(d), "0.0.28")); assert.equal(readFileSync(join(d, "package.blood"), "utf8"), 'Package {\r\n    toolchain: "0.0.28"\r\n    name: "a"\r\n}\r\n'); assert.equal(pinned("// odd"), false); assert.equal(pinned('Package { toolchain: VERSION }'), false, "never a second toolchain field");
});
test("a manifest on one line stays valid", () => {
  assert.equal(pinned('Package { name: "a" }'), 'Package { toolchain: "0.0.28", name: "a" }'); assert.equal(pinned("Package {}"), 'Package { toolchain: "0.0.28"}'); assert.equal(pinned('Package { // hi\n  name: "a"\n}'), 'Package {\n  toolchain: "0.0.28" // hi\n  name: "a"\n}');
  assert.equal(pinned('Package { site: "https://a.b/c", toolchain: "0.0.25", name: "a" }'), 'Package { site: "https://a.b/c", toolchain: "0.0.28", name: "a" }');
});
test("only the root field counts, not comments, texts or nested fields", () => {
  const text = 'Package {\n    about: "toolchain: \\"0.0.1\\""\n    raw: r#"} toolchain: "0.0.2""#\n    windows: Windows { toolchain: "0.0.3" }\n    my_toolchain: "0.0.4"\n    toolchain: "0.0.25"\n}'; assert.equal(readProject(folder({ "package.blood": text })).pin, "0.0.25"); assert.equal(pinned(text), text.replace("0.0.25", "0.0.28"));
});
test("a member uses the version of its workspace", () => {
  const d = folder({ ".git/HEAD": "x", "workspace.blood": 'Workspace { toolchain: "0.0.25", members: ["app"] }', "app/package.blood": 'Package { name: "app" }', "alone/package.blood": 'Package { name: "alone", toolchain: "0.0.23" }' }); let p = readProject(join(d, "app")); assert.equal(p.from, "0.0.25"); assert.equal(p.dir, d); p = readProject(join(d, "alone")); assert.equal(p.from, "0.0.23");
  const w = folder({ ".git/HEAD": "x", "workspace.blood": 'Workspace {\n  toolchain: "0.0.25"\n  members: [\n    "app" // "other"\n    "pkg/*"\n    "deep/**"\n  ]\n}', ...Object.fromEntries(["app", "other", "pkg/a", "pkg/a/b", "deep/a/b", "apps"].map((x) => [`${x}/package.blood`, `Package { name: "p" }`])) }), of = (x) => readProject(join(w, x)).from;
  assert.deepEqual(["app", "pkg/a", "deep/a/b"].map(of), ["0.0.25", "0.0.25", "0.0.25"]); assert.deepEqual(["other", "pkg/a/b", "apps"].map(of), [null, null, null], "a package that isn't a member stands on its own"); assert.equal(readProject(join(w, "other")).dir, join(w, "other"));
  const outside = folder({ "workspace.blood": 'Workspace { toolchain: "0.0.9", members: [] }', "repo/.git/HEAD": "x", "repo/package.blood": 'Package { name: "a" }' }); assert.equal(readProject(join(outside, "repo")).from, null, "never looks outside the repository");
});
test("drafts, previews, pulled and too new releases are passed over", () => {
  const list = [out("0.0.31", 1, { draft: true }), out("0.0.30", 1, { prerelease: true }), out("0.0.29", 1), out("0.0.28", 30), out("0.0.9", 900), { tag_name: "nightly", published_at: "2026-01-01" }];
  assert.equal(pickRelease(list).version, "0.0.29"); assert.equal(pickRelease(list, { minimumAgeHours: 24 }).version, "0.0.28"); assert.equal(pickRelease(list, { latest: "v0.0.28" }).version, "0.0.28"); assert.equal(pickRelease([]), null);
  const files = (v, ...s) => s.map((x) => ({ name: `blood-${v}-${x}.tar.gz` })), wait = [out("0.0.29", 1, { assets: files("0.0.29", "macos-arm64") }), out("0.0.28", 9, { assets: files("0.0.28", "macos-arm64", "linux-x86_64") })]; assert.equal(pickRelease(wait, { system: "linux-x86_64" }).version, "0.0.28", "its download isn't there yet"); assert.equal(pickRelease(wait, { system: "macos-arm64" }).version, "0.0.29");
});
test("tests never see a token", () => { const e = safeEnv({ PATH: "p", HOME: "h", GITHUB_TOKEN: "x", INPUT_TOKEN: "x", ACTIONS_RUNTIME_TOKEN: "x", NPM_TOKEN: "x", MY_SECRET: "x", OPENAI_API_KEY: "x", DATABASE_URL: "d", GITHUB_ENV: "f", SSH_AUTH_SOCK: "s", RUNNER_TRACKING_ID: "r" }); assert.deepEqual(Object.keys(e).sort(), ["DATABASE_URL", "GIT_TERMINAL_PROMPT", "HOME", "PATH", "RUNNER_TRACKING_ID", "SSH_AUTH_SOCK"]); });
test("a command that hangs, or leaves something running, doesn't hold us up", { skip: process.platform === "win32" }, async () => {
  const began = Date.now(); let r = await run("sh", ["-c", "echo hi; sleep 60 & exit 0"]); assert.equal(r.ok, true); assert.equal(r.text, "hi"); r = await run("sh", ["-c", "echo stuck; sleep 60"], { minutes: 0.02 }); assert.equal(r.code, 124); assert.match(r.text, /stuck\nStopped after/); assert.ok(Date.now() - began < 20_000); r = await run("no-such-program", []); assert.equal(r.ok, false); r = await run("sh", ["-c", "printf ' a'; echo oops >&2"]); assert.equal(r.out, " a", "warnings don't mix with the output");
});
test("output can't break out of its block, and the marker is read back", () => {
  const b = block("a\n````\n<!-- freshblood to=9.9.9 base=1234567 -->"); assert.ok(b.startsWith("`````text\n") && b.endsWith("\n`````")); assert.ok(block("x".repeat(9000)).length < 6100);
  const bad = { ok: false, code: 1, text: "x\n" + "<!-- freshblood to=9.9.9 base=7777777 -->" }, r = { result: "broke", from: "0.0.25", to: "0.0.28", before: { ok: true, check: { ok: true }, test: { ok: true } }, after: { ok: false, step: "check", failed: bad, check: bad, test: null }, steps: [], files: [], pinned: true };
  assert.deepEqual(readMarker(report(r, { base: "abcdef1" })), { to: "0.0.28", base: "abcdef1" }); assert.equal(title(r), "Update Blood 0.0.25 to 0.0.28: breaks"); assert.ok(report({ ...r, files: Array.from({ length: 5000 }, (_, i) => ({ path: "d".repeat(3000) + i, content: null })) }).length <= 60_000); assert.equal(readMarker("hello"), null); assert.equal(readMarker("look: <!-- freshblood to=0.0.28 base=abcdef1 -->"), null); assert.equal(readMarker(null), null);
});
