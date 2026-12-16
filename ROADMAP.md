# Roadmap

What the kit means to build, with no dates. What each release changed is in [CHANGELOG.md](CHANGELOG.md); this lists what is not built yet.

## Later

### Feature switches

Each feature gets its own switch, so a project turns off what it does not use, and nothing left on still asks for it. The audit behind it, with the options weighed, is [feature-switches.md](docs/design/feature-switches.md).

- **Why.** A plugin switch reaches only Claude Code's skills, agents, and hook, and `wf ai:sync`. The CLI, `wf docs sync`, `doc:check`, and the track gates ignore it: without the review plugin, `wf done chunk` never passes, and the synced AGENTS.md still names the review and design skills.
- **Proposed.** A registry in `lib/features.mjs` lists each feature's commands, docs, gates, skills, and agents, and what it requires. A `features` key in `.workflow/config.json` switches each, `auto` by default: on when its plugin is enabled or its config is set, so an upgrade changes nothing.
- **What off does.** Docs sync drops the feature's blocks, its commands and gates skip with a reason, and the doctor fails a feature left on without one it requires. A test fails any command, doc, skill, or gate that belongs to no feature.
- **After that.** The board and ask pages move out of `core`, and each blind agent's guard policy moves to the plugin that ships the agent.
- **Never switched.** The guard and the secret deny rules stay on; `hooks.blindness` leaves the config for a variable only the kit's tests set.
- **Open.** The approach: this registry, plugins as the only switch, a plugin per feature, or plugins that own their code. Then which features get a switch, and whether an off feature's doc blocks are dropped or marked.
