<!-- The title is the commit subject: "<scope>: <what changed>", with ", vX.Y.Z" when it is a release, such as "review: a Terraform rubric for the code review, v1.54.0". -->
<!-- The body is the commit body: one bullet per topic, grouped under the fixed labels (Breaking:, Decisions:, Features:, Changes:, Security:, Performance:, Fixes:, Refactors:, Tests:, Docs:, Tooling:, Other:) as plugins/core/skills/commit/message-format.md says. -->

- <what changed and why>

<!-- Before you ask for a review:
- npm test passes, and node scripts/smoke.mjs for a change to the CLI or the hooks.
- A change a project sees has its entry at the top of CHANGELOG.md, and the version is bumped in package.json, each plugin's plugin.json, and .claude-plugin/marketplace.json.
- Each commit is signed off (git commit -s), as CONTRIBUTING.md says.
-->
