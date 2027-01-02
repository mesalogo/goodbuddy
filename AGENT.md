# Repository Agent Guidance

## Unreleased feature contracts

GoodBuddy features that have not been formally released may change their public and
persistent parameters, IPC contracts, schemas, and UI controls directly. Do not add
compatibility aliases, migration code, or legacy storage handling solely to protect
unreleased behavior. Update the implementation, tests, and documentation together.

Once a feature is formally released, preserve existing contracts unless the task
explicitly calls for a migration or breaking change.

## Desktop release candidate order

For a desktop release candidate, update the version in `package.json` and both
root `package-lock.json` version fields in the exact candidate commit. Verify
the bilingual release notes, push that commit to both `main` remotes, and wait
for main-branch source validation and the production bundle to pass. Only after
the user approves that exact commit and notes should the release create a new
annotated `v<version>` tag and push it to both remotes. Never move, delete,
recreate, or reuse a release tag. LoongArch is separate and requires explicit
authorization for that release.
