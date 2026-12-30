// The words of the pull request.
// Output goes into a code block that it can't close by itself. `keep` says which end matters when it is too long.
export function block(text, limit = 6000, keep = "end") {
  const cut = text.length <= limit ? text : keep === "end" ? `...\n${text.slice(-limit)}` : `${text.slice(0, limit)}\n...`, longest = Math.max(2, ...[...cut.matchAll(/`+/g)].map((m) => m[0].length)), fence = "`".repeat(longest + 1);
  return `${fence}text\n${cut || "(no output)"}\n${fence}`;
}
const HEAD = { safe: "Safe to update", broke: "This update breaks the project", "already-broken": "The project was already failing before the update" }, END = { safe: "safe", broke: "breaks", "already-broken": "was already failing" };
const mark = (r) => (!r ? "not run" : r.none ? "no tests" : r.ok ? "passed" : r.code === 124 ? "took too long" : "failed"), many = (n) => (n === 1 ? "1 test" : `${n} tests`);
export const title = (r) => `${r.from ? `Update Blood ${r.from} to ${r.to}` : `Use Blood ${r.to}`}: ${END[r.result]}`;
export const marker = (r, base) => `<!-- freshblood to=${r.to} base=${base} -->`;
export const readMarker = (body) => { const m = /^<!-- freshblood to=(\d+\.\d+\.\d+) base=([0-9a-f]{7,64}) -->/.exec(body ?? ""); return m ? { to: m[1], base: m[2] } : null; };

export function report(r, { base = "0000000", release = `https://github.com/anomalyco/blood/releases/tag/v${r.to}` } = {}) {
  const { before, after } = r, out = [marker(r, base), `## ${HEAD[r.result]}`, ""], both = (a, b) => `${before ? ` ${a} |` : ""} ${b} |`, row = (name, key) => `| ${name} |${both(mark(before?.[key]), mark(after[key]))}`;
  if (r.result === "safe") out.push(after.test?.none ? `The project checks on Blood ${r.to}. It has no tests, so nothing was run.` : after.test ? `The project checks on Blood ${r.to}, and ${after.count ? `all of its tests pass (${after.count})` : "all of its tests pass"}.` : `The project checks on Blood ${r.to}. Its tests were not run.`);
  else if (r.result === "already-broken") out.push(`\`blood ${before.step}\` fails on Blood ${r.from} too, so this update may not be the cause.`);
  else out.push(before ? `The project works on Blood ${r.from}, and \`blood ${after.step}\` fails on ${r.to}. You can fix it on this branch: Freshblood won't overwrite your commits.` : `\`blood ${after.step}\` fails on Blood ${r.to}. Freshblood couldn't try the version before, so it can't tell if the update is the cause.`);
  // Tests that quietly disappear would make a bad update look good.
  if (after.test && before?.count > (after.count ?? 0) && after.ok) out.push("", `**Look at this:** Blood ${r.from} found ${many(before.count)} and Blood ${r.to} found ${many(after.count ?? 0)}.`);
  out.push("", `| |${both(`Blood ${r.from}`, `Blood ${r.to}`)}`, `|---|${before ? "---|" : ""}---|`, ...([before, after].some((x) => x?.fetch && !x.fetch.ok) ? [row("blood pkg fetch", "fetch")] : []), row("blood check", "check"), row("blood test", "test"), "");
  if (!after.ok) out.push(`### What fails on ${r.to}`, "", block(after.failed.text), "");
  if (r.files.length) { out.push("### What changed", "", ...r.files.slice(0, 40).map((f) => `- \`${f.path.replace(/[`\r\n]/g, "").slice(0, 200)}\`${f.content === null ? " (removed)" : ""}`)); if (r.files.length > 40) out.push(`- and ${r.files.length - 40} more`); out.push(""); }
  if (!r.pinned && !r.steps.some((s) => s.name === "pin")) out.push(`The project didn't pin a Blood version. This adds \`toolchain: "${r.to}"\`, so everyone who builds it uses the same one.`, "");
  for (const s of r.steps.filter((x) => !x.ok)) out.push(`### \`${s.command}\` didn't work`, "", block(s.text, 2500), "");
  const notes = (r.steps.find((s) => s.name === "rewrite" && s.ok)?.text ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !/^\d+ files? changed/.test(l) && !/^(no changes|nothing to)/i.test(l));
  if (notes.length) out.push("### Blood's notes for this update", "", block(notes.join("\n"), 4000, "start"), "");
  out.push(`[Release notes of Blood ${r.to}](${release})`, "", "<sub>Made by [Freshblood](https://github.com/Thorx373/freshblood). Safe means your own tests pass, no more than that.</sub>");
  return out.join("\n").slice(0, 60_000); // GitHub takes 65,536 characters
}
