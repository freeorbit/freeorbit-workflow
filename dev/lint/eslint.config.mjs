// ESLint's config for the kit's lint, which dev/lint.mjs runs: the recommended rules and typescript-eslint's promise rules.
// Its packages are dev/lint/package.json's, never the kit's: the kit itself installs nothing.
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default [
  // The ask page's browser scripts are pieces of one script, joined when a page is built, so a piece alone does not parse.
  { ignores: ["**/*.js", "**/.venv/**"] },
  { files: ["**/*.mjs"], ...js.configs.recommended },
  {
    files: ["**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.node },
      parser: tseslint.parser,
      parserOptions: { project: "./tsconfig.json", tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      // TS-ERR: every promise is awaited, returned, or handled. node:test's test() and describe() return a promise
      // the runner itself waits on, so a test file's top-level calls are not floating.
      "@typescript-eslint/no-floating-promises": [
        "error",
        { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "it", "describe", "suite"] }] },
      ],
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/return-await": ["error", "in-try-catch"],
      // TS-ERR: only Error objects are thrown or rejected.
      "@typescript-eslint/only-throw-error": "error",
      "@typescript-eslint/prefer-promise-reject-errors": "error",
      // Off: tsc's check of the same files reports a name that is not defined (TS2304), and knows the browser's names, which
      // the design checks' functions use, run in the page.
      "no-undef": "off",
      // Off: the kit's patterns match control characters on purpose, to strip them from text shown in a terminal or a page.
      "no-control-regex": "off",
      // Off: a test's pattern for aligned columns reads plainer with its spaces than with a count, such as / {2}/.
      "no-regex-spaces": "off",
      // An empty catch is how the kit says a failure there changes nothing, such as a file that may be gone; other empty blocks are errors.
      "no-empty": ["error", { allowEmptyCatch: true }],
      // A test's template may hold a byte-order mark or a no-break space on purpose, as input to the code under test.
      "no-irregular-whitespace": ["error", { skipTemplates: true }],
      // A name that starts with _, or a property left out of a rest copy, is unused on purpose.
      "no-unused-vars": ["error", { ignoreRestSiblings: true, argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
    },
  },
];
