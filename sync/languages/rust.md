# Rust standards

The rules for this project's Rust code, beside the generic ones. Each rule sharpens a rule in [code-standards.md](../code-standards.md), [performance-standards.md](../performance-standards.md), or [data-standards.md](../data-standards.md), which it names, and a finding cites the Rust rule. It never loosens the rule it sharpens.

Each review pass reads only its own section here, and only for the files `review.languages.rust` matches.

## Structure

- **RS-ERR.** Sharpens CS-ERR. No `unwrap`, `expect`, `panic!`, or `todo!` outside tests and build scripts, except for a startup invariant whose message says why it holds.
  - A library crate returns its own error type, such as one made with `thiserror`. An app's top layer may use `anyhow`, with context added where a `?` crosses a boundary.
- **RS-LINT.** Sharpens CS-FMT. The check runs `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings`. An `#[allow(...)]` sits on the narrowest item, with a comment on why.
- **RS-TEST.** Sharpens CS-TEST. Cases of one shape are one `rstest` or `test-case` table; a rule for every input is one `proptest`. A private item's tests sit in the file's `#[cfg(test)] mod tests`, and a crate's public behavior in `tests/`.
  - Where the project prunes with mutation, it runs `cargo-mutants` on the changed files. Changed-line coverage is `cargo-llvm-cov` with `diff-cover`.
- **RS-TYPES.** Sharpens CS-TYPES. A feature's shared types go in `types.rs` in its module's folder. An ID or a unit that could be mixed up with another value of the same type is a newtype.
- **RS-PUB.** Sharpens CS-DEAD. An item is as private as it can be: `pub(crate)` before `pub`. A crate's `pub` items are what another crate uses, and an unused one is dead code.
- **RS-CMT.** Sharpens CS-CMT. A public item's comment is a `///` doc comment. A one-line trait method or a plain getter is exempt.

## Security

- **RS-UNSAFE.** Sharpens SEC-PARSE. No `unsafe` block without a `// SAFETY:` comment that says why each of its conditions holds. A crate that needs none says `#![forbid(unsafe_code)]`.
- **RS-DEP.** Sharpens SEC-DEP. The deps scans run `cargo deny check` or `cargo audit` on `Cargo.lock`. A git dependency is pinned to a `rev`.
- **RS-CMD.** Sharpens SEC-INJECT. A `std::process::Command` gets each argument with `.arg` or `.args`, never a string handed to `sh -c` or `cmd /C`.
- **RS-SECRET.** Sharpens SEC-SECRET. A type that holds a secret does not derive `Debug` or `Display` that prints it: it wraps the value, such as with `secrecy`, or writes a `Debug` that hides it.
- **RS-SQL.** Sharpens SEC-INJECT. A query's values are bound parameters, such as `rusqlite::params!` or `sqlx::query!`, never formatted into the SQL with `format!`.

## Performance

- **RS-ASYNC.** Sharpens PERF-BLOCK. Async code never blocks: file and process I/O, `std::thread::sleep`, and heavy work go through the runtime's async API or `spawn_blocking`.
  - A `std::sync::Mutex` guard is never held across an `.await`.
- **RS-ALLOC.** Sharpens PERF-ALLOC. On a hot path, no `clone`, `to_string`, or `collect` in a loop where a borrow or an iterator does. A `Vec` or `String` whose size is known is made `with_capacity`.
- **RS-IO.** Sharpens PERF-BOUND. Reads and writes in small pieces go through `BufReader` or `BufWriter`. A large file is read in pieces, not with `read_to_string`, on a path where its size grows.

## This project's

Rules this project adds for its Rust code, such as a crate's own boundary. One here never repeats a kit rule's ID.

<!-- wf:local rust -->

## Sources

- [The Rust API Guidelines](https://rust-lang.github.io/api-guidelines/), [the Clippy lints](https://rust-lang.github.io/rust-clippy/master/index.html), and the Rustonomicon on [working with unsafe](https://doc.rust-lang.org/nomicon/working-with-unsafe.html).
- Tokio on [shared state](https://tokio.rs/tokio/tutorial/shared-state) and [spawn_blocking](https://docs.rs/tokio/latest/tokio/task/fn.spawn_blocking.html), and [the Rust performance book](https://nnethercote.github.io/perf-book/).
- [cargo-deny](https://embarkstudios.github.io/cargo-deny/), [cargo-mutants](https://mutants.rs/), and [secrecy](https://docs.rs/secrecy).
