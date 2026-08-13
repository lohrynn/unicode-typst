import * as vscode from "vscode";
import { symbols as builtInSymbols } from "./symbols";

const CONFIG_SECTION = "typstUnicode";
const DEFAULT_TARGET_LANGUAGES = ["typst", "markdown", "plaintext"];
const DEFAULT_MATH_MODE_LANGUAGES = ["typst"];
const DEFAULT_TRIGGER_CHARACTER = "#";
const WILDCARD_LANGUAGE = "*";
const INSERT_SYMBOL_COMMAND = "unicode-typst.insertMathSymbol";
const REPLACE_SYMBOLS_COMMAND = "unicode-typst.replaceTypstSymbols";

interface RuntimeConfiguration {
  readonly targetLanguages: string[];
  readonly mathModeLanguages: string[];
  readonly implicitMathMode: boolean;
  readonly triggerCharacter: string;
  readonly customSymbols: Readonly<Record<string, string>>;
  readonly effectiveSymbols: Readonly<Record<string, string>>;
}

interface CompletionContextInfo {
  readonly replacementRange: vscode.Range;
  readonly query: string;
  readonly explicitTrigger: boolean;
}

interface MathModeLineCache {
  version: number;
  readonly lineStarts: boolean[];
}

// Each checkpoint stores whether math mode is active at the start of a line.
// A WeakMap keeps document lifetime management free, and checkpoints are built
// only as far as a completion request needs them.
const mathModeLineCaches = new WeakMap<vscode.TextDocument, MathModeLineCache>();

function isMathModeLanguage(
  languageId: string,
  mathModeLanguages: readonly string[]
): boolean {
  return (
    mathModeLanguages.includes(WILDCARD_LANGUAGE) ||
    mathModeLanguages.includes(languageId)
  );
}

/**
 * VS Code constructs trigger-based completion providers at registration time.
 * Because the trigger character and document selector both come from settings,
 * this small manager owns the disposable provider and recreates it whenever
 * those registration-time settings change.
 */
class CompletionRegistrationManager implements vscode.Disposable {
  private providerRegistration: vscode.Disposable | undefined;
  private registeredTargetLanguages: readonly string[] = [];
  private registeredTriggerCharacter = DEFAULT_TRIGGER_CHARACTER;

  public register(): void {
    const configuration = readRuntimeConfiguration();

    this.providerRegistration?.dispose();
    this.registeredTargetLanguages = configuration.targetLanguages;
    this.registeredTriggerCharacter = configuration.triggerCharacter;

    const selector = createDocumentSelector(configuration.targetLanguages);
    const provider = new TypstUnicodeCompletionProvider();

    this.providerRegistration = vscode.languages.registerCompletionItemProvider(
      selector,
      provider,
      configuration.triggerCharacter
    );
  }

  public refreshIfRegistrationConfigurationChanged(): void {
    const configuration = readRuntimeConfiguration();

    if (
      configuration.triggerCharacter !== this.registeredTriggerCharacter ||
      !arraysEqual(configuration.targetLanguages, this.registeredTargetLanguages)
    ) {
      this.register();
    }
  }

  public dispose(): void {
    this.providerRegistration?.dispose();
    this.providerRegistration = undefined;
  }
}

class TypstUnicodeCompletionProvider implements vscode.CompletionItemProvider {
  public provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken
  ): vscode.ProviderResult<vscode.CompletionItem[]> {
    if (token.isCancellationRequested) {
      return [];
    }

    const configuration = readRuntimeConfiguration();
    const context = getCompletionContext(
      document,
      position,
      configuration,
      document.languageId
    );

    if (!context) {
      return [];
    }

    return createCompletionItems(
      context,
      configuration.triggerCharacter,
      configuration.effectiveSymbols
    );
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const registrationManager = new CompletionRegistrationManager();
  registrationManager.register();

  context.subscriptions.push(registrationManager);
  context.subscriptions.push(
    vscode.commands.registerCommand(INSERT_SYMBOL_COMMAND, insertMathSymbol)
  );
  context.subscriptions.push(
    vscode.commands.registerCommand(REPLACE_SYMBOLS_COMMAND, replaceTypstSymbols)
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (
        event.affectsConfiguration(`${CONFIG_SECTION}.triggerCharacter`) ||
        event.affectsConfiguration(`${CONFIG_SECTION}.targetLanguages`)
      ) {
        registrationManager.refreshIfRegistrationConfigurationChanged();
      }
    })
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(invalidateMathModeLineCache)
  );
}

function buildQuickPickItems(
  effectiveSymbols: Readonly<Record<string, string>>
): vscode.QuickPickItem[] {
  return Object.entries(effectiveSymbols).map(([name, unicodeValue]) => ({
    label: unicodeValue,
    description: name,
    detail: `Insert ${name}`
  }));
}

export function deactivate(): void {
  // All extension disposables are owned by context.subscriptions.
}

async function insertMathSymbol(): Promise<void> {
  const editor = vscode.window.activeTextEditor;

  if (!editor) {
    return;
  }

  const configuration = readRuntimeConfiguration();
  const item = await vscode.window.showQuickPick(
    buildQuickPickItems(configuration.effectiveSymbols),
    {
      matchOnDescription: true,
      matchOnDetail: true,
      placeHolder: "Type a Typst symbol name"
    }
  );

  if (!item) {
    return;
  }

  await editor.edit((editBuilder) => {
    editBuilder.replace(editor.selection, item.label);
  });
}

async function replaceTypstSymbols(): Promise<void> {
  const editor = vscode.window.activeTextEditor;

  if (!editor) {
    return;
  }

  const configuration = readRuntimeConfiguration();
  const range = editor.selection.isEmpty
    ? wholeDocumentRange(editor.document)
    : editor.selection;
  const text = editor.document.getText(range);
  const mathModeActive =
    configuration.implicitMathMode &&
    isMathModeLanguage(editor.document.languageId, configuration.mathModeLanguages);
  const replacement = replaceTypstSymbolsInText(text, {
    implicitMathMode: mathModeActive,
    initialMathMode: mathModeActive && isInsideMathMode(editor.document, range.start),
    triggerCharacter: configuration.triggerCharacter,
    symbols: configuration.effectiveSymbols
  });

  if (replacement === text) {
    return;
  }

  await editor.edit((editBuilder) => {
    editBuilder.replace(range, replacement);
  });
}

function readRuntimeConfiguration(): RuntimeConfiguration {
  const configuration = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const customSymbols = normalizeCustomSymbols(
    configuration.get<unknown>("customSymbols")
  );

  return {
    targetLanguages: normalizeTargetLanguages(
      configuration.get<unknown>("targetLanguages")
    ),
    mathModeLanguages: normalizeLanguageList(
      configuration.get<unknown>("mathModeLanguages"),
      DEFAULT_MATH_MODE_LANGUAGES
    ),
    implicitMathMode: configuration.get<boolean>("implicitMathMode", true),
    triggerCharacter: normalizeTriggerCharacter(
      configuration.get<unknown>("triggerCharacter")
    ),
    customSymbols,
    effectiveSymbols: { ...builtInSymbols, ...customSymbols }
  };
}

function normalizeCustomSymbols(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [name, replacement] of Object.entries(value as Record<string, unknown>)) {
    if (typeof replacement !== "string" || replacement.length === 0) {
      continue;
    }

    const trimmedName = name.trim();

    if (trimmedName.length === 0 || !isValidSymbolName(trimmedName)) {
      continue;
    }

    result[trimmedName] = replacement;
  }

  return result;
}

function isValidSymbolName(name: string): boolean {
  for (const character of name) {
    if (!isSymbolNameCharacter(character)) {
      return false;
    }
  }

  return true;
}

function normalizeLanguageList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) {
    return [...fallback];
  }

  const languages = value
    .filter((language): language is string => typeof language === "string")
    .map((language) => language.trim())
    .filter((language) => language.length > 0);

  return languages.length > 0 ? [...new Set(languages)] : [...fallback];
}

function normalizeTargetLanguages(value: unknown): string[] {
  return normalizeLanguageList(value, DEFAULT_TARGET_LANGUAGES);
}

function normalizeTriggerCharacter(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    return DEFAULT_TRIGGER_CHARACTER;
  }

  return Array.from(value)[0] ?? DEFAULT_TRIGGER_CHARACTER;
}

function createDocumentSelector(targetLanguages: readonly string[]): vscode.DocumentSelector {
  // Document filters are the most direct way to register for language IDs.
  // VS Code also accepts "*" as a wildcard language, which lets users opt in
  // globally while onStartupFinished ensures the extension activates for it.
  return targetLanguages.map((language) => ({ language }));
}

function getCompletionContext(
  document: vscode.TextDocument,
  position: vscode.Position,
  configuration: RuntimeConfiguration,
  languageId: string
): CompletionContextInfo | undefined {
  const line = document.lineAt(position.line).text;
  const cursor = Math.min(position.character, line.length);
  const wordStart = findSymbolNameStart(line, cursor);
  const query = line.slice(wordStart, cursor);
  const explicitTriggerStart = wordStart - configuration.triggerCharacter.length;
  const explicitTrigger =
    explicitTriggerStart >= 0 &&
    line.slice(explicitTriggerStart, wordStart) === configuration.triggerCharacter;

  if (explicitTrigger) {
    return {
      replacementRange: new vscode.Range(
        position.line,
        explicitTriggerStart,
        position.line,
        cursor
      ),
      query,
      explicitTrigger: true
    };
  }

  if (
    configuration.implicitMathMode &&
    isMathModeLanguage(languageId, configuration.mathModeLanguages) &&
    isInsideMathMode(document, position)
  ) {
    return {
      replacementRange: new vscode.Range(position.line, wordStart, position.line, cursor),
      query,
      explicitTrigger: false
    };
  }

  return undefined;
}

function createCompletionItems(
  context: CompletionContextInfo,
  triggerCharacter: string,
  effectiveSymbols: Readonly<Record<string, string>>
): vscode.CompletionItem[] {
  const normalizedQuery = context.query.toLowerCase();
  const filterPrefix = context.explicitTrigger ? triggerCharacter : "";
  const items: vscode.CompletionItem[] = [];

  for (const [name, unicodeValue] of Object.entries(effectiveSymbols)) {
    if (normalizedQuery.length > 0 && !name.toLowerCase().startsWith(normalizedQuery)) {
      continue;
    }

    const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Constant);

    item.insertText = unicodeValue;
    item.range = context.replacementRange;
    item.detail = `${name} -> ${unicodeValue}`;
    item.documentation = new vscode.MarkdownString(
      `Replace \`${filterPrefix}${name}\` with \`${unicodeValue}\`.`
    );

    // VS Code filters completion lists against the text covered by the range.
    // When the range includes the explicit trigger, "#al" should still match
    // the item labelled "alpha", so filterText must include the trigger too.
    item.filterText = `${filterPrefix}${name}`;
    item.sortText = name;

    items.push(item);
  }

  return items;
}

function findSymbolNameStart(line: string, cursor: number): number {
  let index = cursor;

  while (index > 0 && isSymbolNameCharacter(line[index - 1] ?? "")) {
    index -= 1;
  }

  return index;
}

interface ReplaceTypstSymbolsOptions {
  readonly implicitMathMode: boolean;
  readonly initialMathMode?: boolean;
  readonly triggerCharacter: string;
  readonly symbols?: Readonly<Record<string, string>>;
}

export function replaceTypstSymbolsInText(
  text: string,
  options: ReplaceTypstSymbolsOptions
): string {
  const symbolTable = options.symbols ?? builtInSymbols;
  let result = "";
  let insideMath = options.initialMathMode ?? false;
  let index = 0;

  while (index < text.length) {
    const character = text[index] ?? "";

    if (character === "$" && !isEscaped(text, index)) {
      insideMath = !insideMath;
      result += character;
      index += 1;
      continue;
    }

    if (text.startsWith(options.triggerCharacter, index)) {
      const match = getSymbolTokenMatch(
        text,
        index + options.triggerCharacter.length,
        symbolTable
      );

      if (match) {
        result += symbolTable[match.name];
        index += options.triggerCharacter.length + match.length;
        continue;
      }
    }

    if (
      options.implicitMathMode &&
      insideMath &&
      isSymbolBoundary(text[index - 1]) &&
      isSymbolNameCharacter(character)
    ) {
      const match = getSymbolTokenMatch(text, index, symbolTable);

      if (match) {
        result += symbolTable[match.name];
        index += match.length;
        continue;
      }
    }

    result += character;
    index += 1;
  }

  return result;
}

export function isInsideMathModeOnCurrentLine(line: string, cursor: number): boolean {
  return scanMathMode(line, cursor, false);
}

/**
 * Returns whether the position is between unescaped dollar delimiters.
 *
 * Complete lines are scanned at most once until one of them changes. In the
 * common case, a completion request therefore scans only the current line.
 */
export function isInsideMathMode(
  document: vscode.TextDocument,
  position: vscode.Position
): boolean {
  let cache = mathModeLineCaches.get(document);

  // The change listener preserves unaffected checkpoints. This fallback also
  // keeps direct/test usage correct when a document changed before activation.
  if (!cache || cache.version !== document.version) {
    cache = { version: document.version, lineStarts: [false] };
    mathModeLineCaches.set(document, cache);
  }

  while (cache.lineStarts.length <= position.line) {
    const lineNumber = cache.lineStarts.length - 1;
    const insideMathAtLineStart = cache.lineStarts[lineNumber] ?? false;
    const line = document.lineAt(lineNumber).text;

    cache.lineStarts.push(
      scanMathMode(line, line.length, insideMathAtLineStart)
    );
  }

  const line = document.lineAt(position.line).text;
  const insideMathAtLineStart = cache.lineStarts[position.line] ?? false;

  return scanMathMode(line, position.character, insideMathAtLineStart);
}

function scanMathMode(
  text: string,
  end: number,
  initialInsideMath: boolean
): boolean {
  let insideMath = initialInsideMath;
  let oddBackslashRun = false;
  const limit = Math.min(Math.max(end, 0), text.length);

  for (let index = 0; index < limit; index += 1) {
    const character = text[index];

    if (character === "\\") {
      oddBackslashRun = !oddBackslashRun;
      continue;
    }

    if (character === "$" && !oddBackslashRun) {
      insideMath = !insideMath;
    }

    oddBackslashRun = false;
  }

  return insideMath;
}

function invalidateMathModeLineCache(event: vscode.TextDocumentChangeEvent): void {
  const cache = mathModeLineCaches.get(event.document);

  if (!cache) {
    return;
  }

  let firstChangedLine = Number.POSITIVE_INFINITY;

  for (const change of event.contentChanges) {
    firstChangedLine = Math.min(firstChangedLine, change.range.start.line);
  }

  if (Number.isFinite(firstChangedLine)) {
    // A change cannot alter the state at the start of its own line. Preserve
    // that checkpoint and discard every dependent line after it.
    cache.lineStarts.length = Math.min(
      cache.lineStarts.length,
      firstChangedLine + 1
    );
  } else if (cache.version !== event.document.version) {
    cache.lineStarts.length = 1;
  }

  cache.version = event.document.version;
}

function isSymbolNameCharacter(character: string | undefined): boolean {
  if (!character) {
    return false;
  }

  return (
    (character >= "a" && character <= "z") ||
    (character >= "A" && character <= "Z") ||
    (character >= "0" && character <= "9") ||
    character === "." ||
    character === "_"
  );
}

function isEscaped(text: string, index: number): boolean {
  let backslashCount = 0;

  for (
    let currentIndex = index - 1;
    currentIndex >= 0 && text[currentIndex] === "\\";
    currentIndex -= 1
  ) {
    backslashCount += 1;
  }

  return backslashCount % 2 === 1;
}

function getSymbolTokenMatch(
  text: string,
  index: number,
  symbolTable: Readonly<Record<string, string>> = builtInSymbols
): { name: string; length: number } | undefined {
  let end = index;

  while (isSymbolNameCharacter(text[end])) {
    end += 1;
  }

  const token = text.slice(index, end);

  if (token.length === 0) {
    return undefined;
  }

  if (Object.prototype.hasOwnProperty.call(symbolTable, token)) {
    return { name: token, length: token.length };
  }

  // Dots are valid inside Typst symbol names, but they also commonly terminate
  // a sentence. Treat only trailing dots as punctuation when the full token is
  // not a known symbol, so "#arrow.r." becomes "→." without turning
  // "#alphafoo" into "αfoo".
  let trimmed = token;

  while (trimmed.endsWith(".")) {
    trimmed = trimmed.slice(0, -1);

    if (Object.prototype.hasOwnProperty.call(symbolTable, trimmed)) {
      return { name: trimmed, length: trimmed.length };
    }
  }

  return undefined;
}

function isSymbolBoundary(character: string | undefined): boolean {
  return !isSymbolNameCharacter(character);
}

function wholeDocumentRange(document: vscode.TextDocument): vscode.Range {
  const lastLine = document.lineAt(document.lineCount - 1);

  return new vscode.Range(
    new vscode.Position(0, 0),
    new vscode.Position(lastLine.lineNumber, lastLine.text.length)
  );
}

function arraysEqual(
  left: readonly string[],
  right: readonly string[]
): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((value, index) => value === right[index]);
}
