## What this changes

## Why

## Checks

- [ ] Every commit has a `Signed-off-by` line (`git commit -s`), and I agree to the Developer Certificate of Origin in CONTRIBUTING.md, including that the project owner may relicense my contribution.
- [ ] This only touches the open parts of the repository (no engine code, tests, fixtures or data).
- [ ] I ran `scripts/audit-public.sh`.
- [ ] If this touches the launcher: `npm test` in `packages/saer-cli` passes, and no verification check, key or telemetry opt-out was weakened.
