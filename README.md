# 🩸 Freshblood

Keeps your [Blood](https://blood-lang.org) project up to date.

Blood ships a new version almost every day, and new versions can break your code. When one comes out, Freshblood:

1. tries your project on the version you use now
2. updates your packages, and fixes renamed code with `blood rewrite`
3. runs `blood check` and `blood test` on the new version
4. opens a pull request that says **safe** or **this broke, here's where**

## Add it to your project

Create `.github/workflows/freshblood.yml`:

```yaml
name: Freshblood
on:
  schedule:
    - cron: "17 */6 * * *" # every 6 hours
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write

concurrency: freshblood

jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: Thorx373/freshblood@v1
```

Then allow pull requests once: **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**.

That's all. To try it right away, open the **Actions** tab, pick **Freshblood** and press **Run workflow**.

## What the pull request says

| Title | Meaning |
|---|---|
| `Update Blood 0.0.25 to 0.0.28: safe` | It checks, and all your tests pass |
| `Update Blood 0.0.25 to 0.0.28: breaks` | It worked before and fails now. A draft, with the error |
| `Update Blood 0.0.25 to 0.0.28: was already failing` | It failed on your old version too, so it may not be the update |

Safe means your own tests pass, no more than that. The better your tests, the more it means.

- One pull request at a time. When a newer Blood comes out, the open one moves to it.
- Fix a broken update on its branch. Once you add commits, Freshblood leaves that branch alone.
- Close the pull request, and it won't come back for that version.

## Which version you use

Freshblood reads `toolchain: "0.0.25"` from `workspace.blood` or `package.blood`, then `.blood-version`, then `package.lock`. In a workspace, the workspace decides. If your project has no `toolchain` line, the pull request adds one.

## Settings

| Input | Default | |
|---|---|---|
| `directory` | `.` | Folder with your `workspace.blood` or `package.blood` |
| `version` | `latest` | A version such as `0.0.28` |
| `minimum-age-hours` | `0` | Wait until a release is this old. Fixes sometimes follow within hours |
| `test` | `true` | `false` only runs `blood check` |
| `branch` | `freshblood/update` | Branch of the pull request |
| `dry-run` | `false` | `true` only writes the report |
| `token` | the workflow's | See below |

Outputs: `result` (`fresh`, `safe`, `broke`, `already-broken`, `skipped`), `from`, `to` and `pull-request`.

Your other workflows don't start by themselves on a pull request made with the workflow's own token: they wait for your approval. Freshblood has run your tests already. If you want your other checks to start by themselves too, pass a GitHub App token or a personal access token as `token`.

## Try it on your computer

You need Node.js 20 or newer, git and Clang 16 or newer, on Linux or a Mac with Apple Silicon.

```sh
git clone https://github.com/Thorx373/freshblood
node freshblood/src/cli.mjs path/to/your/project
```

It changes the files in your project and prints the report. Commit your changes first. Nothing goes to GitHub.

## Safety

- The token isn't passed to your tests or packages, and isn't stored in the checkout. Environment variables that look like secrets aren't passed on either.
- Still, your tests and packages run in the same job. As in any workflow, code that means harm could find the token there, so give the job no more than the two permissions above.
- The pull request holds only what the update changed. Files your tests write are left out.
- Blood is installed with its own installer, which checks the download against the release's checksums.
- No dependencies: only the code in [`src/`](src/).

Freshblood is a community project and isn't part of Blood. Blood is early pre-alpha, and so is this.

## License

[MIT](LICENSE)
