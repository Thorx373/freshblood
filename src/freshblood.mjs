// From "is there a new release?" to the pull request.
import { readMarker, report, title } from "./report.mjs";
import { headOf, update } from "./update.mjs";
import { compare, isVersion, pickRelease, platform, readProject } from "./versions.mjs";

const OURS = "Freshblood: "; // how our commits start. A branch that ends in any other commit belongs to somebody else
export async function freshblood({ dir = ".", version = "latest", minimumAgeHours = 0, test = true, dryRun = false, branch = "freshblood/update", into = null, github, install, system = platform(), log = console.log, echo = null }) {
  if (!system) throw new Error("Freshblood runs on Linux and on Macs with Apple Silicon, like Blood's downloads. On GitHub, use runs-on: ubuntu-latest.");
  if (version !== "latest" && !isVersion(version)) throw new Error(`"${version}" isn't a Blood version. Use something like 0.0.28, or latest.`);
  if (!dryRun && !into) throw new Error("Freshblood has to run on a branch, not on a tag or a pull request.");
  if (!dryRun && (branch === into || !/^[\w][\w./-]*$/.test(branch))) throw new Error(`"${branch}" can't be the branch for the pull request. Use something like freshblood/update.`);
  const { from } = readProject(dir), skipped = (why, more = {}) => { log(why); return { result: "skipped", from, why, ...more }; };

  let to = version, release;
  if (version === "latest") { const { list, latest } = await github.releases(), r = pickRelease(list, { latest, minimumAgeHours, system }); if (!r) return skipped("No Blood release is ready and old enough yet."); to = r.version; release = r.url; }
  if (from && compare(from, to) >= 0) { log(`Already on Blood ${from}. Nothing to do.`); return { result: "fresh", from, to }; } // never backwards

  const base = await headOf(dir); let pull = null, head = null;
  if (!dryRun) {
    pull = await github.pull(branch); const open = pull?.state === "open", seen = readMarker(pull?.body), url = pull?.html_url;
    if (open && pull.base?.ref && pull.base.ref !== into) return skipped(`${branch} already has a pull request into ${pull.base.ref}.`, { to, url });
    if (seen?.to === to && open && seen.base === base) return skipped(`The pull request for Blood ${to} is already open.`, { to, url });
    if (seen?.to === to && pull && !open && !pull.merged_at) return skipped(`You closed the pull request for Blood ${to}, so it stays closed.`, { to, url });
    head = await github.head(branch); if (head && !head.message.startsWith(OURS) && !pull?.merged_at) return skipped(`${branch} has commits that aren't Freshblood's, so it is left alone.`, { to, url });
  }

  log(from ? `Updating from Blood ${from} to ${to}` : `The project doesn't say which Blood it uses. Trying ${to}`);
  const [newBlood, oldBlood] = await Promise.all([install(to), from ? install(from).catch((e) => { log(`Can't compare with Blood ${from}: ${e.message.split("\n")[0]}`); return null; }) : null]);
  const r = await update({ dir, from, to, oldBlood, newBlood, test, echo, log }); r.title = title(r); r.body = report(r, { base, release });
  if (dryRun) return r; if (!r.files.length) return skipped("The update changed no files.", { to });

  const now = await github.head(branch); if (now?.sha !== head?.sha) return skipped(`Somebody pushed to ${branch} in the meantime, so it is left alone.`, { to, url: pull?.html_url }); // testing can take a while
  await github.commit({ branch, base, files: r.files, message: `${OURS}${r.title}`, exists: Boolean(head) }); const draft = r.result !== "safe"; let p;
  if (pull?.state === "open") { p = await github.editPull(pull.number, { title: r.title, body: r.body }); await github.setDraft(p, draft); } else p = await github.openPull({ branch, into, title: r.title, body: r.body, draft });
  r.url = p.html_url; log(`${r.title}\n${r.url}`); return r;
}
