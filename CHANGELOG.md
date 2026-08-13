# Changelog

All notable changes to Unicode Typst are documented in this file.

## 0.2.0

- Recognize multiline math for implicit completions and selected replacements using lazily cached per-line state, including escaped dollar signs and incremental cache invalidation after edits.
- Add `typstUnicode.mathModeLanguages` setting to restrict implicit math-mode parsing to selected language IDs. Default is `["typst"]`.
- Add `typstUnicode.customSymbols` setting so users can define additional symbol-name to replacement-string mappings. Custom entries override built-in entries with the same name and participate in both completion and the replace-symbols command.

## 0.1.1

- Add Marketplace icon.

## 0.1.0

- Initial release.
- Add Typst symbol-name completions for configured languages.
- Support implicit completions inside inline math delimited by unescaped `$`.
- Support explicit completions with a configurable trigger character.
- Add commands to insert a symbol or replace Typst symbol names in the current selection or document.
- Generate the bundled symbol table from Typst's open-source `typst/codex` symbol definitions.
