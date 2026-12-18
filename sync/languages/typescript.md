# TypeScript standards

The rules for this project's TypeScript and JavaScript, on Node or in the browser, beside the generic ones. Each rule sharpens a rule in [code-standards.md](../code-standards.md), [performance-standards.md](../performance-standards.md), or [data-standards.md](../data-standards.md), which it names, and a finding cites the TypeScript rule. It never loosens the rule it sharpens.

A rule about Node holds where the code runs on Node. React code has its own rubric as well.

Each review pass reads only its own section here, and only for the files `review.languages.typescript` matches.

## Structure

- **TS-STRICT.** Sharpens CS-TYPES. TypeScript runs with `strict` on. An `any`, a `@ts-ignore`, or an `as` cast that a check could replace has a comment on why. Prefer `@ts-expect-error`, which fails once it is not needed.
- **TS-ERR.** Sharpens CS-ERR. Every promise is awaited, returned, or handed to something that handles its failure; none floats. Only `Error` objects are thrown, and a `catch` that cannot handle the error passes it on with its cause.
- **TS-LINT.** Sharpens CS-FMT. The check runs the project's type check, such as `tsc --noEmit`, and its linter with no warnings left, including a rule against floating promises. A rule turned off for a line says why.
- **TS-TEST.** Sharpens CS-TEST. Cases of one shape are one `test.each` table, or a loop over rows that each name what they show; a rule for every input is one `fast-check` property. The project uses one test runner.
  - Where the project prunes with mutation, it runs Stryker on the changed files.
- **TS-MODULE.** Sharpens CS-BOIL. One module system across a package, ES modules for new code. An import of a type only is `import type`. No barrel file that only re-exports a folder.

## Security

- **TS-CMD.** Sharpens SEC-INJECT. A process is started with `execFile` or `spawn` and an argument array, never `exec` or `shell: true` with text from outside.
- **TS-PATH.** Sharpens SEC-PATH. A path built from input is resolved against its base folder and checked to still start with that folder and a separator. `path.join` alone checks nothing.
- **TS-INPUT.** Sharpens SEC-PARSE. Data from outside, such as a request body, a file, or a reply, is checked by a schema at the boundary before it is given a type. A cast is not a check.
  - A server route checks its body, query, and parameters by a schema, with a size limit, before its handler runs.
- **TS-PROTO.** Sharpens SEC-INJECT. Merging outside data into an object never copies `__proto__`, `constructor`, or `prototype`. A map keyed by outside text is a `Map`, or an object made with `Object.create(null)`.
- **TS-SQL.** Sharpens SEC-INJECT. A query's values are parameters, through the driver or a query builder. A raw query uses the builder's tagged template, never a string joined from values.
- **TS-LOCK.** Sharpens SEC-SUPPLY. The lockfile is committed, and CI installs from it frozen. Install scripts run only for the packages the project allows.
- **TS-DEP.** Sharpens SEC-DEP. The deps scans run the package manager's audit or `osv-scanner` on the lockfile.

## Performance

- **TS-SYNC.** Sharpens PERF-BLOCK. On Node, no `*Sync` call from `fs`, `child_process`, `zlib`, or `crypto` on a request or event path. A script, a command, and startup may use them.
- **TS-STREAM.** Sharpens PERF-BOUND. A large body or file goes through a stream with `pipeline` from `node:stream/promises`, never read whole into memory, and a write's backpressure is honored.
- **TS-AWAIT.** Sharpens PERF-LOOP. Calls that do not depend on each other run together with `Promise.all`. An `await` inside a loop over data that grows is a finding, unless each step needs the one before it.
  - A `Promise.all` over a list the code does not cap has a limit on how many run at once, as PERF-FLOW says.

## This project's

Rules this project adds for its TypeScript and JavaScript. One here never repeats a kit rule's ID.

<!-- wf:local typescript -->

## Sources

- The TypeScript handbook on [strict checks](https://www.typescriptlang.org/tsconfig/#strict) and [`@ts-expect-error`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html), and typescript-eslint's [no-floating-promises](https://typescript-eslint.io/rules/no-floating-promises/).
- Node.js on [child processes](https://nodejs.org/api/child_process.html), [not blocking the event loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop), and [backpressure](https://nodejs.org/en/learn/modules/backpressuring-in-streams).
- OWASP on [prototype pollution](https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html) and [Node.js security](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html), [fast-check](https://fast-check.dev/), and [Stryker](https://stryker-mutator.io/).
