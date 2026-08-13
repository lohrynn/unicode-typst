# Math-Mode Detection: Design Notes

The original implementation (`isInsideMathModeOnCurrentLine` in `src/extension.ts`) decided whether the cursor was inside math by counting unescaped `$` characters on the current line. It was fast and allocation-free, but could not recognize math that crossed a line boundary.

The implemented detector uses Approach B below: it lazily caches math state at line boundaries and invalidates only checkpoints affected by an edit. Its delimiter scan also handles consecutive backslashes by parity, so `\$` is literal while a dollar after an even backslash run remains active.

This document compares approaches we could take to improve fidelity. References: <https://typst.app/docs/reference/math/>.

## What Typst actually says

- Math is delimited by `$ ... $`. There is no separate `$$` token.
- Whether math is **inline** or **display** depends on whitespace next to the delimiters: a `$` immediately followed by whitespace (and the closing `$` immediately preceded by whitespace) is display math. The two forms span multiple lines. So math is fundamentally **multi-line**.
- Inside math, identifiers like `alpha`, `arrow.r`, and `sum` are evaluated as symbols. Outside math the same names are plain text.
- Math can be **escaped out of** with `#` (e.g. `$ x = #value $`) and code mode can re-enter math via `$...$` literals.
- Code mode (`#{ ... }`, `#let ...`) is itself nested inside markup. A `$` inside a string literal `"$"` or a line comment `// $` is not a math delimiter.
- `\$` escapes a literal dollar sign in markup.

The implemented detector handles multiline delimiter state and escaped dollars. The richer Typst grammar cases above remain outside this lightweight heuristic.

## Goals for an improved detector

1. **Multi-line awareness** — recognize that an opening `$` on one line stays open across following lines.
2. **String / comment awareness** — ignore `$` inside `"..."`, `// ...`, and `/* ... */` when scanning a Typst document.
3. **Code-mode awareness** — understand that `#identifier`, `#{ ... }`, and `#( ... )` switch into code mode where bare `$` is not a delimiter unless inside a code-level string that re-enters markup.
4. **Cheap to run on every keystroke** — completion providers are called frequently; full re-parsing per keystroke is unacceptable for large files.
5. **Configurable strictness** — Markdown and plaintext users want a permissive detector; Typst users want a faithful one.

## Approach A — Keep the line-local heuristic (previous implementation)

**How:** count unescaped `$` on the current line up to the cursor.

**Pros**
- O(line length); zero allocations beyond the line text.
- Trivial to reason about; current test suite covers it.
- Works well for the common case of short inline math.

**Cons**
- Wrong for any multi-line `$ ... $` block.
- Wrong inside strings, comments, and raw blocks.
- Will silently turn `alpha` into `α` inside contexts that look like math but are not.

**When it suffices:** Markdown/plaintext users where false positives are an annoyance, not a correctness bug.

## Approach B — Document-prefix scan with caching

**How:** scan from the start of the document up to the cursor, toggling an `insideMath` flag on every unescaped `$`. Cache the resulting parity per line so subsequent keystrokes only rescan from the most recent unchanged checkpoint.

**Pros**
- Fixes multi-line math without a real parser.
- Easy to extend with cheap state for `\$`, `// ...` line comments, and `"..."` strings.
- Cache invalidation is simple: on `onDidChangeTextDocument`, drop checkpoints at or after the first changed line.

**Cons**
- Still a heuristic — nested code mode and raw blocks (` ```...``` `) need extra ad-hoc rules.
- Cache requires per-document state, increasing memory footprint slightly.
- Edge cases (e.g. multi-line strings) need careful testing.

**When it shines:** the right next step for the Typst language. Cheap, mostly-correct, and incremental.

## Approach C — Tokenizer-lite state machine

**How:** write a small hand-rolled tokenizer that tracks `markup`, `math`, `code`, `string`, and `comment` states with a stack. Run it from the last cached checkpoint to the cursor.

**Pros**
- Handles `#identifier`, `#{}`, `\$`, `"..."`, `// ...`, `/* ... */`, and the `$ … $` whitespace rule for display math correctly.
- Predictable performance; still streaming and incremental.
- Gives us a foundation for related features (e.g. "do not autocomplete inside strings" universally).

**Cons**
- Several hundred lines of code to maintain.
- Needs its own test corpus, including snippets from the Typst docs.
- Risk of subtle drift from Typst's actual grammar across versions.

**When it shines:** when we are willing to take ownership of a small Typst-flavored lexer; this is what most editor extensions converge to.

## Approach D — Reuse Typst's own parser via WASM

**How:** ship Typst's parser (or its `syntax` crate) compiled to WASM and ask it for the syntax kind at the cursor offset.

**Pros**
- Always matches Typst's behavior, including future syntax additions.
- No heuristics; no drift.

**Cons**
- Significant binary size for a small extension.
- Adds a build step and a compile-time coupling to a Typst version.
- Synchronous WASM calls on every keystroke are feasible but require care.
- Marketplace policy review and licensing review needed.

**When it shines:** if the extension grows into a full Typst language server.

## Approach E — Defer to the existing Typst language server (tinymist)

**How:** detect whether the user has a Typst LSP active (e.g. tinymist) and ask it via `vscode.executeDocumentHighlights` / semantic-tokens APIs whether the cursor is in a math token. Fall back to Approach A or B otherwise.

**Pros**
- Reuses a maintained parser without bundling it.
- Zero extra binary size when the LSP is present.
- Naturally degrades to the heuristic for users without an LSP.

**Cons**
- LSP responses are async and rate-limited; completion providers expect synchronous decisions.
- Hard dependency on a third-party extension being installed and healthy.
- Requires negotiating which LSP to integrate with and handling version skew.

**When it shines:** as an *enhancement* layered on top of B or C, not a replacement.

## Implementation decision

Use **Approach B**: document-prefix scanning with lazy per-line checkpoints and escaped-dollar awareness. This:

- Closes the "multi-line math is misclassified" bug for real Typst documents.
- Stays cheap enough for keystroke-time completions.
- Leaves a clear upgrade path to Approach C if we later need code-mode and raw-block accuracy.

String, comment, raw-block, and nested code-mode awareness remain follow-ups because implementing only some of those modes would introduce its own false positives in valid Typst markup.

Keep the current `mathModeLanguages` setting so non-Typst targets (Markdown, plaintext) can opt in or out independently — they will likely never need Approach C.

## Out-of-scope follow-ups

- Display math (`$ ... $` with surrounding whitespace) is structurally identical to inline math for completion purposes; we do not need to distinguish them for symbol replacement.
- Raw blocks (` ``` ... ``` `) and HTML-style comments in Markdown documents are a separate axis — handle them only if user reports come in.
- A "show math overlay" feature (highlight active math regions) would naturally reuse whatever detector lands here.
