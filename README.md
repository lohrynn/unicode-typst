# Typst Unicode

Typst Unicode is a VS Code extension that completes Typst math symbol names into their Unicode characters. Type a symbol name such as `alpha` or `arrow.r` and accept the completion to insert `α` or `→`.

## Features

- Completes common Typst-style math symbol names, including Greek letters, arrows, operators, and set symbols.
- Supports implicit completion inside inline math, such as `$ al| $`, without requiring a trigger character.
- Supports explicit completion outside math with a configurable trigger character, such as `#alpha`.
- Re-registers the completion provider when the trigger character or target language configuration changes.
- Handles escaped dollar signs when detecting math mode, so `\$` does not start or end math.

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

When enabled, completions are available without the trigger character while the cursor is inside inline math delimited by unescaped `$` characters.

### `typstUnicode.triggerCharacter`

Default:

```json
"#"
```

The single character required to request completions outside math mode. For example, with the default setting, typing `#arrow.r` can complete to `→`.

## Usage

Inside math mode:

```typst
$ alpha + beta $
```

Start typing `al` or `alpha`, then accept the completion for `alpha` to insert `α`.

Outside math mode:

```typst
#alpha
```

Accept the completion for `alpha` and the full text `#alpha` is replaced with `α`.

## Build From Source

Install dependencies and compile the extension:

```sh
npm install
npm run compile
```

Create a VSIX package:

```sh
npm run package
```

Install the generated package:

```sh
code --install-extension typst-unicode-0.1.0.vsix
```

## Development

Run the TypeScript compiler in watch mode:

```sh
npm run watch
```

Open the project in VS Code and press `F5` to launch an Extension Development Host. The extension activates for Typst, Markdown, and plaintext files by default. It also activates after startup so custom target language settings can be honored.

## Included Symbols

The symbol table lives in `src/symbols.ts`. Add or change mappings there to extend the completion list.
