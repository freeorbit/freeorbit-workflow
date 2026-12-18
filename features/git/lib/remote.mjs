// The repository's web address, for a link to its pull requests and commits: from CI's own variables, else the origin
// remote, with any token in its URL left out.

/** The repository's web address: GitHub Actions' own variables in CI, else the origin remote. */
export function repoUrl(git, env = process.env) {
  if (env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY) return `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`;
  const remote = git(["remote", "get-url", "origin"]).trim();
  const ssh = remote.match(/^git@([^:]+):(.+?)(?:\.git)?$/);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  const https = remote.match(/^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(?:\.git)?$/);
  return https ? `https://${https[1]}/${https[2]}` : null;
}
