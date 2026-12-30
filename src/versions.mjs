// Blood versions: reading the one a project uses, and finding the newest release.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
export const isVersion = (v) => typeof v === "string" && VERSION.test(v);
export function compare(a, b) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

// Reads a manifest without being fooled by comments, strings or nested fields.
// `open` is where the first field goes, `pin` the version of the root `toolchain` field, `odd` a toolchain we can't read,
// `members` the folders of a workspace.
function scan(text) {
  let depth = 0, i = 0, open = null, pin = null, odd = false, members = null, listing = false;
  const past = (end, from) => { const at = text.indexOf(end, from); return at < 0 ? text.length : at + end.length; };
  while (i < text.length) {
    const before = text[i - 1] ?? "", raw = /\w/.test(before) ? null : /^r(#*)"/.exec(text.slice(i, i + 12));
    if (text.startsWith("//", i)) { const n = text.indexOf("\n", i); i = n < 0 ? text.length : n; continue; }
    if (raw) { i = past(`"${raw[1]}`, i + raw[0].length); continue; }
    if (text.startsWith('"""', i)) { i = past('"""', i + 3); continue; }
    if (text[i] === '"') { const start = ++i; for (; i < text.length && text[i] !== '"' && text[i] !== "\n"; i++) if (text[i] === "\\") i++; if (listing && depth === 2) members.push(text.slice(start, i)); i++; continue; }
    if (text[i] === "{" || text[i] === "[") { if (depth === 0 && text[i] === "{") open ??= i + 1; depth++; }
    else if (text[i] === "}" || text[i] === "]") { depth--; if (depth < 2) listing = false; }
    else if (depth === 1 && !/[\w.]/.test(before) && /^members\s*:/.test(text.slice(i, i + 40))) { members = []; listing = true; i += 7; continue; }
    else if (depth === 1 && !/[\w.]/.test(before) && /^toolchain\s*:/.test(text.slice(i, i + 40))) {
      const m = /^(toolchain\s*:\s*")(\d+\.\d+\.\d+)"/.exec(text.slice(i, i + 80));
      if (m) pin ??= { version: m[2], at: i + m[1].length }; else odd = true; i += 9; continue;
    }
    i++;
  }
  return { open, pin, odd, members };
}

// Whether the workspace names this folder: "app", "pkg/*" for one level or "pkg/**" for all.
function isMember(workspace, dir) {
  const { members } = scan(readFileSync(workspace, "utf8")), path = relative(dirname(workspace), dir).split(sep).join("/"); if (!members) return true;
  const part = (p) => (p === "**" ? ".+" : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"));
  return members.some((m) => new RegExp(`^${m.replace(/^\.\//, "").replace(/\/+$/, "").split("/").map(part).join("/")}$`).test(path));
}

// The manifest that decides the version. For a member of a workspace that is the workspace, because a member can't have its own.
function findManifest(dir) {
  const own = join(dir, "package.blood"), mine = existsSync(own), here = join(dir, "workspace.blood");
  if (existsSync(here)) return here; if (mine && scan(readFileSync(own, "utf8")).pin) return own;
  for (let at = dir; !existsSync(join(at, ".git")) && dirname(at) !== at; ) { at = dirname(at); const up = join(at, "workspace.blood"); if (existsSync(up)) { if (!mine || isMember(up, dir)) return up; break; } }
  if (mine) return own;
  throw new Error(`There is no workspace.blood or package.blood in ${dir}. Set "directory" to the folder that has one.`);
}

// Blood's own packages are locked to the tag of the release they came with. Other people's packages have tags of their own.
function lockedVersion(text) {
  return [...text.matchAll(/LockedDep\s*\{([^{}]*)\}/g)].map((m) => m[1]).filter((dep) => /url:\s*"https:\/\/github\.com\/anomalyco\/blood(?:\.git)?"/.test(dep))
    .map((dep) => /ref:\s*"refs\/tags\/v(\d+\.\d+\.\d+)"/.exec(dep)?.[1]).filter(Boolean).sort(compare).at(-1) ?? null;
}

// Where the project says which Blood it uses. `from` is null when it doesn't say.
export function readProject(start) {
  const manifest = findManifest(resolve(start)), dir = dirname(manifest), lock = join(dir, "package.lock"), file = join(dir, ".blood-version");
  const pin = scan(readFileSync(manifest, "utf8")).pin?.version ?? null, written = existsSync(file) ? readFileSync(file, "utf8").trim().replace(/^v/, "") : null, locked = existsSync(lock) ? lockedVersion(readFileSync(lock, "utf8")) : null;
  return { dir, manifest, lock: existsSync(lock) ? lock : null, file: isVersion(written) ? file : null, pin, from: pin ?? (isVersion(written) ? written : null) ?? locked };
}

// Writes the version into the manifest, and into .blood-version if the project has one. False when it can't be done safely.
export function writePin(project, version) {
  const text = readFileSync(project.manifest, "utf8"), { open, pin, odd } = scan(text); let next;
  if (pin) next = text.slice(0, pin.at) + version + text.slice(pin.at + pin.version.length);
  else if (odd || open === null) return false;
  else {
    const rest = text.slice(open), line = /^[^\r\n]*/.exec(rest)[0].trim(), eol = /\r?\n/.exec(rest)?.[0] ?? "\n", indent = /\n([ \t]+)\S/.exec(rest)?.[1] ?? "    ";
    // On a line of its own, or in front of the other fields when they share the line.
    next = text.slice(0, open) + (!line || line.startsWith("//") ? `${eol}${indent}toolchain: "${version}"` : ` toolchain: "${version}"${line.startsWith("}") ? "" : ","}`) + rest;
  }
  if (next !== text) writeFileSync(project.manifest, next);
  if (project.file) writeFileSync(project.file, readFileSync(project.file, "utf8").replace(/\d+\.\d+\.\d+/, version));
  return true;
}

// The name Blood's downloads use for this computer, or null when there is no download for it.
export const platform = (os = process.platform, cpu = process.arch) => ({ "linux x64": "linux-x86_64", "linux arm64": "linux-arm64", "darwin arm64": "macos-arm64" })[`${os} ${cpu}`] ?? null;

// The newest release that is really out: no drafts or previews, not newer than the one marked latest, old enough, and
// with its download in place (files are added a little after a release appears).
export function pickRelease(releases, { latest = null, minimumAgeHours = 0, now = Date.now(), system = platform() } = {}) {
  const top = latest?.replace(/^v/, "") ?? null;
  return releases
    .filter((r) => !r.draft && !r.prerelease && isVersion(r.tag_name?.replace(/^v/, "")))
    .map((r) => ({ version: r.tag_name.replace(/^v/, ""), published: Date.parse(r.published_at), url: r.html_url, files: r.assets?.map((a) => a.name) }))
    .filter((r) => (!top || compare(r.version, top) <= 0) && now - r.published >= minimumAgeHours * 3_600_000 && (!r.files || r.files.includes(`blood-${r.version}-${system}.tar.gz`)))
    .sort((a, b) => compare(b.version, a.version))[0] ?? null;
}
