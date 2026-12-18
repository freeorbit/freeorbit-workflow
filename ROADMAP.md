# Roadmap

What the kit means to build, with no dates. What each release changed is in [CHANGELOG.md](CHANGELOG.md); this lists what is not built yet.

## Later

### A layout by feature

The kit's files move so each feature's parts sit in one folder: `features/<id>/` for its code, commands, skills, agents, and tests, `shared/` for code no feature owns, and `sync/` for what `wf docs sync` writes. The feature switches (v1.60.0 to v1.63.0) and the one `wf` plugin (v2.0.0) are built; this is what is left of [restructure-plan.md](docs/design/restructure-plan.md).

- **Step 4.** `shared/`, a one-line purpose at the top of every file, a generated `MAP.md`, the kit's own `AGENTS.md`, and the import rule as a warning.
- **Step 5.** One feature at a time into `features/<id>/`, leaves first, each on a quiet `main`.
- **Step 6.** The import and owner rules fail rather than warn; the old folders go.
- **Contracts.** Research first, in `docs/design/contracts.md`: where one feature reads another's output, and how each format stays open to more.
