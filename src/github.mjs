// The few things Freshblood does on GitHub. Commits are made through the API, so no token is ever stored in the checkout.
const PUBLIC = "https://api.github.com";
export function openGitHub({ token, repo, api = PUBLIC, bloodApi = PUBLIC }) {
  async function call(method, path, body, { okay = [], at = api, key = token } = {}) {
    const r = await fetch(at + path, { method, headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "freshblood", ...(key && { authorization: `Bearer ${key}` }), ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
    const text = await r.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (!r.ok && !okay.includes(r.status)) throw Object.assign(new Error(`GitHub answered ${r.status} to ${method} ${path.split("?")[0]}: ${json?.message ?? text.slice(0, 200)}`), { status: r.status, detail: json });
    return { status: r.status, json };
  }
  const at = `/repos/${repo}`, owner = repo?.split("/")[0], ref = (branch) => branch.split("/").map(encodeURIComponent).join("/");
  const blood = { at: bloodApi, key: bloodApi === api ? token : null }; // Blood is on github.com. A company's own GitHub keeps its token
  return {
    async releases() { const [list, latest] = await Promise.all([call("GET", "/repos/anomalyco/blood/releases?per_page=50", null, blood), call("GET", "/repos/anomalyco/blood/releases/latest", null, { ...blood, okay: [404] })]); return { list: list.json, latest: latest.json?.tag_name ?? null }; },
    // Our open pull request from this branch, or else the last one.
    async pull(branch) { const { json } = await call("GET", `${at}/pulls?state=all&head=${encodeURIComponent(`${owner}:${branch}`)}&sort=created&direction=desc&per_page=20`); return json.find((p) => p.state === "open") ?? json[0] ?? null; },
    async head(branch) { const { status, json } = await call("GET", `${at}/git/ref/heads/${ref(branch)}`, null, { okay: [404] }); if (status === 404) return null; const c = await call("GET", `${at}/git/commits/${json.object.sha}`); return { sha: json.object.sha, message: c.json.message }; },
    async commit({ branch, base, files, message, exists }) {
      const parent = (await call("GET", `${at}/git/commits/${base}`)).json, tree = [];
      for (const f of files) tree.push(f.content === null ? { path: f.path, mode: "100644", type: "blob", sha: null } : { path: f.path, mode: f.mode, type: "blob", sha: (await call("POST", `${at}/git/blobs`, { content: f.content.toString("base64"), encoding: "base64" })).json.sha });
      const made = (await call("POST", `${at}/git/trees`, { base_tree: parent.tree.sha, tree })).json, c = (await call("POST", `${at}/git/commits`, { message, tree: made.sha, parents: [base] })).json;
      if (exists) await call("PATCH", `${at}/git/refs/heads/${ref(branch)}`, { sha: c.sha, force: true }); else await call("POST", `${at}/git/refs`, { ref: `refs/heads/${branch}`, sha: c.sha }); return c.sha;
    },
    async openPull({ branch, into, title, body, draft }) {
      const make = async (d) => (await call("POST", `${at}/pulls`, { head: branch, base: into, title, body, draft: d })).json;
      try { return await make(draft); } catch (e) {
        if (draft && e.status === 422 && /draft/i.test(JSON.stringify(e.detail))) return make(false); // some private repositories can't have drafts
        if (e.status === 403) throw new Error(`GitHub doesn't let this workflow open a pull request. Turn on "Allow GitHub Actions to create and approve pull requests" under Settings, Actions, General, and give the workflow "pull-requests: write". (${e.message})`); throw e;
      }
    },
    async editPull(number, fields) { return (await call("PATCH", `${at}/pulls/${number}`, fields)).json; },
    // Only the other API can change a draft. Not worth failing for: the title says how the update went.
    async setDraft(pull, draft) { if (Boolean(pull.draft) === draft || !pull.node_id) return; const name = draft ? "convertPullRequestToDraft" : "markPullRequestReadyForReview"; try { await call("POST", "/graphql", { query: `mutation($id: ID!) { ${name}(input: { pullRequestId: $id }) { clientMutationId } }`, variables: { id: pull.node_id } }, { at: api.replace(/\/v3$/, "") }); } catch { /* stays as it is */ } },
  };
}
