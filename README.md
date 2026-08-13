# Unicode Typst

Unicode Typst is a VS Code extension that completes Typst math symbol names into their Unicode characters. Type a symbol name such as `alpha` or `arrow.r` and accept the completion to insert `α` or `→`.

The extension follows the naming convention of Unicode Latex: the package name is `unicode-typst` and the display name is `Unicode Typst`.

## Features

- Completes Typst-style symbol names from Typst's open-source `typst/codex` symbol definitions.
- Supports dotted symbol variants such as `arrow.r.double`, `lt.eq.slant`, and `plus.minus`.
- Supports implicit completion inside single-line and multiline math without requiring a trigger character.
- Supports explicit completion outside math with a configurable trigger character, such as `#alpha`.
- Re-registers the completion provider when the trigger character or target language configuration changes.
- Handles escaped dollar signs when detecting math mode, so `\$` does not start or end math.
- Provides commands for quick-pick insertion and replacing symbol names in the current selection or document.

## Commands

### `Unicode: Insert Typst Math Symbol`

Opens a searchable quick pick. Select a symbol to insert it at the current selection.

### `Unicode: Replace Typst Symbols`

Replaces symbol names in the selected text. If no text is selected, it acts on the whole document.

Explicit forms such as `#alpha` are replaced everywhere. When `typstUnicode.implicitMathMode` is enabled, bare names inside math are also replaced, such as `$ alpha + beta $`.

## Configuration

The extension contributes these settings:

### `typstUnicode.targetLanguages`

Default:

```json
["typst", "markdown", "plaintext"]
```

Language IDs where completions should be registered. Add another language ID if you want completions in that language. Use `"*"` to register completions globally.

### `typstUnicode.implicitMathMode`

Default:

```json
true
```

When enabled, completions are available without the trigger character while the cursor is inside math delimited by unescaped `$` characters, including math that spans multiple lines. The implicit math-mode parser is only consulted for languages listed in `typstUnicode.mathModeLanguages`.

### `typstUnicode.mathModeLanguages`

Default:

```json
["typst"]
```

Language IDs for which the math-mode parser (`$...$`) is active. Only documents whose language ID appears here get implicit completions and implicit replacement inside math. Use `"*"` to enable math-mode parsing for every target language.

### `typstUnicode.triggerCharacter`

Default:

```json
"#"
```

The single character required to request completions outside math mode. For example, with the default setting, typing `#arrow.r` can complete to `→`.

### `typstUnicode.customSymbols`

Default:

```json
{}
```

User-defined symbol names mapped to their replacement strings. Custom entries are merged with the bundled Typst symbols and override built-ins with the same name. They show up in completions, the quick-pick command, and the replace command.

Example:

```json
{
  "typstUnicode.customSymbols": {
    "myheart": "♥",
    "arrow.zigzag": "↯"
  }
}
```

Symbol names must consist only of ASCII letters, digits, `_`, and `.` (the same character class Typst itself accepts).

## Usage

Inside math mode:

```typst
$ alpha + beta $
```

Start typing `al` or `alpha`, then accept the completion for `alpha` to insert `α`.

Multiline math works the same way:

```typst
$
  alpha + beta
$
```

An odd number of consecutive backslashes escapes a dollar sign, so `\$` is
treated as text. An even number leaves the dollar active as a delimiter.

Outside math mode:

```typst
#alpha
```

Accept the completion for `alpha` and the full text `#alpha` is replaced with `α`.

## Build From Source

Building and running the Extension Host tests requires Node.js 22 or newer.

Install dependencies and compile the extension:

```sh
npm install
npm run compile
```

Run Extension Host tests:

```sh
npm test
```

Create a VSIX package:

```sh
npm run package
```

Install the generated package:

```sh
code --install-extension unicode-typst-0.2.0.vsix
```

## Updating Symbols

The symbol table in `src/symbols.ts` is generated from Typst's `typst/codex` `src/modules/sym.txt` file. The committed table was generated from the codex revision pinned by Typst's `Cargo.toml`.

Refresh from the latest upstream file:

```sh
npm run update-symbols
```

Refresh from a local checkout or a pinned file:

```sh
node ./scripts/update-symbols.mjs /path/to/codex/src/modules/sym.txt
```

## Development

Run the TypeScript compiler in watch mode:

```sh
npm run watch
```

Open the project in VS Code and press `F5` to launch an Extension Development Host. The extension activates for Typst, Markdown, and plaintext files by default. It also activates after startup so custom target language settings can be honored.

## Third-Party Data

The generated symbol data is derived from Typst codex, which is licensed under the Apache License 2.0. See `THIRD_PARTY_NOTICES.md`.
