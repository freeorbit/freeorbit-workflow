# React standards

The rules for this project's React code, beside the generic ones and the [TypeScript rubric](typescript.md), which React files are under too. Each rule sharpens a rule in [code-standards.md](../code-standards.md) or [performance-standards.md](../performance-standards.md), which it names, and a finding cites the React rule. It never loosens the rule it sharpens.

Each review pass reads only its own section here, and only for the files `review.languages.react` matches.

## Structure

- **REACT-SIZE.** Sharpens CS-FUNC. A component counts its whole body. One that loads data, holds state, and draws a large tree is split: a hook for the data, and smaller components for the parts.
- **REACT-HOOKS.** Sharpens CS-STATE. Hooks follow React's rules: called at the top level, never in a condition or a loop. The linter's hooks rules are on, and a dependency left out of a list says why.
- **REACT-EFFECT.** Sharpens CS-STATE. An effect keeps the component in step with something outside React, and cleans up what it starts. A value worked out from props or state is worked out while rendering, not copied into state by an effect.
- **REACT-STATE.** Sharpens CS-STATE. Each value has one source. A prop is not copied into state, and data from the server lives in the project's one cache for it, not again in each component.
- **REACT-KEY.** Sharpens CS-STATE. A list's keys are stable IDs from the data, never the index of a list that can reorder, filter, or grow in the middle.
- **REACT-TEST.** Sharpens CS-TEST. A component is tested as the user meets it, by role and visible text with Testing Library, not by its state, its props, or its markup.

## Security

- **REACT-HTML.** Sharpens SEC-INJECT. No `dangerouslySetInnerHTML` with text from outside, unless it is cleaned with a sanitizer such as DOMPurify in the same place. A link or a source from outside is checked to be `https:` or `http:`, never `javascript:`.
- **REACT-SECRET.** Sharpens SEC-SECRET. Client code holds no secret, and nor does a variable the build puts in the bundle, such as one named `VITE_` or `NEXT_PUBLIC_`: anyone can read what ships.
- **REACT-TOKEN.** A guideline, not a hard rule. Sharpens SEC-STORE. A session token is kept in an `HttpOnly` cookie, not in `localStorage` or `sessionStorage`, where any script on the page can read it.

## Performance

- **REACT-MEMO.** Sharpens PERF-RENDER. `memo`, `useMemo`, and `useCallback` are used where a cost is measured or plain, such as a large list's rows, not by habit. A context whose value changes often is split, so a change does not redraw every reader.
- **REACT-LIST.** Sharpens PERF-RENDER. A list that can grow past a few hundred rows draws only what is in view, through a virtual list.
- **REACT-LAZY.** Sharpens PERF-START. A route or a heavy screen loads with `lazy` when it is opened, with a `Suspense` fallback that keeps its space.

## This project's

Rules this project adds for its React code. One here never repeats a kit rule's ID.

<!-- wf:local react -->

## Sources

- React on [the rules of hooks](https://react.dev/reference/rules/rules-of-hooks), [you might not need an effect](https://react.dev/learn/you-might-not-need-an-effect), [keys](https://react.dev/learn/rendering-lists), [memo](https://react.dev/reference/react/memo), [lazy](https://react.dev/reference/react/lazy), and [dangerouslySetInnerHTML](https://react.dev/reference/react-dom/components/common#dangerously-setting-the-inner-html).
- [Testing Library's guiding principles](https://testing-library.com/docs/guiding-principles), [DOMPurify](https://github.com/cure53/DOMPurify), and OWASP on [HTML5 storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage).
