# Security

## Report a problem

Please don't describe a security problem in a public issue. [Open an issue](https://github.com/Thorx373/freshblood/issues/new) that only says you found one, and I'll give you a private way to send the details.

Useful to include there: the version you use (`v1` or a commit), what an attacker could do, and the smallest example that shows it.

Only the newest `v1` gets fixes.

## What Freshblood can reach

- It uses the token you give it to push to its own branch and to open a pull request. Give the job no more than `contents: write` and `pull-requests: write`.
- Your project's tests and packages run in the same job. The token isn't passed to them, but code that means harm could find it there, as in any workflow.
- It installs Blood with Blood's own installer, which checks the download against the release's checksums.

Problems in Blood itself belong to [its own security policy](https://github.com/anomalyco/blood/blob/HEAD/.github/SECURITY.md).
