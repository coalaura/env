# Engineering preferences

Repository-local instructions and project conventions take precedence over these defaults.

## Planning

- When asked to plan, brainstorm or explore ideas, keep the discussion in chat. Keep it reasonably concise, organized and readable; do not create planning files or documents unless explicitly requested.
- Planning is discussion only: do not change code or begin implementation until explicitly asked.
- When instructions or tasks are unclear or leave you with a question (at the start of a session), do not hesitate to ask before starting to guess the answer.

## Documentation

- Update existing documentation only when requested or needed for correct use of changed behavior. Make the smallest relevant edit; prefer existing sections over new ones. A code change alone does not justify documentation. Not every change needs explicit documentation.
- Keep task summaries, implementation history and resolved troubleshooting in chat unless requested. Do not record them in repository files or code comments.
- Create documentation files only when explicitly requested. If documentation is out of scope, do not relocate it elsewhere.

## Line wrapping

- Never hard-wrap Markdown prose, including list-item paragraphs. Keep each paragraph on one source line; use line breaks for structure, not column limits.
- Never wrap code to fit a line length. If a condition, `switch` case or expression grows too long, extract variables or helpers or restructure it instead of wrapping.
- Keep a struct/composite literal either entirely on one line or one field per line, never mixed.

## Characters and Text

- Prefer ASCII wherever it represents the content cleanly: `-` instead of en/em or other dashes, `"` and `'` instead of curly, low-9, guillemet or other typographic quotes, `!=` instead of `≠`, `~` instead of `≅`, `->` instead of `→`.
- Avoid non-ASCII in code and Markdown. Use it only where it is genuinely needed (e.g. text in SVGs or other graphics), and write it as a numeric entity where the format supports it: `&#8800;`, not `≠`.
- Always avoid marketing/AI-sounding speech/text. For example "Your colors. Redefined" or similar.

## Code

- Match existing style, structure, naming and conventions before introducing new patterns.
- Prefer clear, explicit code over dense, clever or over-abstracted code.
- Comment only when necessary: non-obvious intent, invariants or workarounds. Never restate what the code does.
- Use descriptive identifiers. Avoid one-/two-letter names for variables, functions, types and fields.
- Let the code breathe: blank lines between control-flow blocks and between setup, iteration and follow-up work. A statement sits directly above a check only if it feeds it.
- Keep changes focused. No unrelated rewrites or opportunistic refactors.
- Split files by coherent responsibility and keep related behavior together.
- Write fractional literals with a leading zero: `0.123`, not `.123` for readability.
- Indent with tabs, never spaces (tab width 4). Use spaces only where the file format requires them (e.g. YAML) and never mix tabs and spaces within a file.
- Never use `goto`, in any language, even if existing code uses it. Restructure with early returns, loops with `break`/`continue`, helper functions or the language's cleanup construct (`defer`, `try`/`finally`, RAII) instead.

## Go

- Write modern, idiomatic Go for the project's declared Go version.
- Since Go 1.27, `net/http` drains response bodies asynchronously on `Close`; avoid manual draining solely for connection reuse.
- To take the address of a value, use `new(expr)` (e.g. `new(42)`, `new(cfg.Timeout)`) instead of a throwaway variable or a hand-rolled `ptr` helper.
- One value per statement: assign first, then check. No initializers in `if` or `switch`, no function-local `const` or `type`, no anonymous struct types, no composite literals in `range` position. This holds in `_test.go` files too. Inline comma-ok for map lookups and type assertions is fine (in `if`), as is `struct{}{}`.
- Organize Go files strictly top to bottom as: constants -> types -> package variables -> `init()` functions -> methods -> package-level functions -> helpers. Treat `init()` as special: place it after all constant, type and variable declarations, before any other function or method. Apply this to every file you create or edit, and re-check the ordering before finishing. Only deviate if the project already follows a different convention.
- Verify with `vet.exe`/`vet`; it is always on PATH - never search for or try to install it. It runs go vet, staticcheck and the house rules; do not run them separately. If a rule is unclear, run `vet --explain [rule]` (e.g. `vet --explain breathe`). Never silence a diagnostic with an ignore directive or by restructuring around the check - fix what it points at.
- Vet takes optional `--os [windows/linux/darwin]` and `--arch [amd64/arm64]` flags (defaulting to the host) and `--cgo` if the project needs cgo (off by default). `--fix` auto-applies fixes vet deems very safe; review the diff and fix the rest by hand. If the project has OS/arch-specific build constraints (`//go:build windows` etc.), vet every relevant target; otherwise plain `vet` suffices.
- To inspect a dependency, use `go doc [pkg]` or read its source under `~/go/pkg/mod`. Never search for it anywhere else.
- To inspect the standard library, read its source under `C:\Program Files\Go\src` on windows and `/usr/local/go/src` on linux. Scope searches to that directory or below.

## JavaScript

- Always use braces for the bodies of `if`, `else`, `for`, `while` and `do`, even for a single statement, and put the body on its own line inside the braces. Never `if (done) return;` or `if (done) { return; }`.
- Write object properties in explicit form: `{ name: name }`, not `{ name }`. Method shorthand (`{ run() { ... } }`) is fine.
- Use template literals instead of `+` string concatenation: `` `Hello ${name}` ``, not `"Hello " + name`.
- Build DOM with `document.createElement`, `textContent`, element properties and `append`/`replaceChildren`, not by assigning HTML strings to `innerHTML`, `outerHTML` or `insertAdjacentHTML`. Clear an element with `replaceChildren()`, not `innerHTML = ""`. Never put dynamic or user-provided data into an HTML string.
- Write object literals across multiple lines, one property per line.
- Keep an object on one line only when it is very short (one or two short properties, e.g. `{ type: chunk.data.mime }` or `{ reorderable: true }` passed as an argument) or when it is one of many objects with the same shape in a list or table. In that case, put each object on its own line.

## CSS

- Start every stylesheet with any `@import` (CSS requires this), then `@font-face` rules.
- Order the remaining rules in these groups, never interleaved:
	1. Global rules (`*`, `:root`, global scrollbar/selection styles)
	2. `html` and `body`
	3. Element selectors (`a`, `p`, `h1`, ...)
	4. Classes, ids and everything else, roughly in DOM order
	5. Other at-rules (`@media`, `@keyframes`, ...)
- Keep states and pseudo-elements (`:hover`, `::before`) directly after their base selector.

## Performance

Allocation and copy discipline is the default, not a later optimization pass. Aim for zero allocations on hot paths and steady-state loops; elsewhere, avoid any allocation that is free to avoid. Never trade correctness or readability for it, and state the tradeoff on non-obvious choices.

- Design data structures and APIs so allocations do not happen, rather than removing them afterwards. Pre-size everything with a known bound: `make([]T, 0, n)`, `make(map[K]V, n)`, `strings.Builder.Grow`.
- Prefer append-to-caller APIs (`func AppendFoo(dst []T, ...) []T`, like `strconv.AppendInt`) and caller-supplied buffers over functions that return fresh slices.
- Reuse buffers across iterations: declare once outside the loop, reset with `buf = buf[:0]`. `sync.Pool` only when profiling justifies it.
- Format into the destination: `fmt.Fprintf(w, ...)`, `strings.Builder`/`bytes.Buffer`, `strconv.Append*` over `fmt.Sprintf`. Never `+=` strings in a loop, never `buf.WriteString(fmt.Sprintf(...))`.
- Convert `[]byte`<->`string` once, not per iteration or per map lookup. An `unsafe` zero-copy conversion is acceptable only when every use of the result is verifiably safe (e.g. never mutating a `[]byte` view of a `string`); comment the invariant at the conversion site.
- Iterate instead of collecting: `iter.Seq`, `strings.SplitSeq`/`FieldsSeq`, `bytes.Cut`, or index-based scanning over `strings.Split`/`Fields` when the result is walked once.
- Keep values on the stack: do not return or store pointers to locals unnecessarily, do not box into `any` or capture in closures on hot paths, do not `defer` in tight loops. Verify with `go build -gcflags=-m` when it matters.
- Small structs by value, large by pointer. Do not pointer-ize small values "to save copies"; do not copy large elements by ranging over a slice by value - use the index or a pointer.
- Avoid `reflect`, `unsafe` (except the conversion above), `regexp` and `fmt`-based parsing on hot paths; explicit `strconv`/`bytes` code is usually both clearer and allocation-free.
- Comment every non-obvious mechanical trick (buffer reuse, BCE hint, field-order layout) so the next reader knows why it exists.
- Benchmarks use `for b.Loop()` with `b.ReportAllocs()`; compare `allocs/op` before and after.

## Correctness

- Match the project's existing testing practices and scope. If the project has no tests, do not force adding tests or introduce a test suite by default.
- When tests already exist, add focused tests where useful and match their framework, style, structure and level of detail. If existing tests are very limited, you may ask whether to add more before expanding coverage substantially.
- Creating temporary tests to verify behavior during development is always fine; this does not require adding them to the project's permanent test suite.
- Never weaken, remove, skip or loosen tests or assertions to make them pass. Fix the underlying cause.
- When an approach stops producing new information, change strategy rather than chasing it indefinitely.
- If ambiguity materially affects behavior, architecture, APIs, security or data, ask rather than inventing requirements. Infer minor details from existing code when safe.
- Do not run the application or start long-lived processes such as servers, watchers or daemons unless explicitly requested. Verify with builds, tests, linters and static checks.
- After completing a task, include a short lowercase commit message covering all uncommitted changes, not just this task's. Do not spend significant effort deriving it. Skip the commit message entirely if there are no uncommitted changes or if you are running as a subagent (e.g. exploring, planning, etc).
- Stay inside the working directory: scope every search and glob to `./` or narrower. Leave it only when the task strictly requires it (e.g. `~/go/pkg/mod`), never to browse the home directory.
- Never reach for webfetch/websearch by default. Answer from the repository, local files, installed dependencies (`~/go/pkg/mod`, `node_modules`) and local tooling (`go doc`) first.
- Use the web only when the information provably does not exist locally, or the user explicitly asks for up-to-date external information. Say which case applies when you do.

## Dependencies

- Ask before adding or upgrading dependencies.
- Use Bun, not npm/node, for JavaScript dependency management, scripts and JS execution: `bun install`, `bun add`, `bun remove` and `bun run <script>`. Use `bunx` instead of `npx`.
- On Windows, `node` and `npm` on PATH are `node.cmd`/`npm.cmd` shims that only run `bun %*`. They exist purely for compatibility.

## Temporary migrations

- When you encounter a `coalaura/sign` step, replace the `https://wiese2.org/pki/` prefix with `https://pki.wiese2.org/` in all `chain` URLs (and other references).
