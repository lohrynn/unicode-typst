import * as vscode from "vscode";
import { symbols } from "./symbols";

const CONFIG_SECTION = "typstUnicode";
const DEFAULT_TARGET_LANGUAGES = ["typst", "markdown", "plaintext"];
const DEFAULT_TRIGGER_CHARACTER = "#";

interface RuntimeConfiguration {
  readonly targetLanguages: string[];
  readonly implicitMathMode: boolean;
  readonly triggerCharacter: string;
}

interface CompletionContextInfo {
  readonly replacementRange: vscode.Range;
  readonly query: string;
  readonly explicitTrigger: boolean;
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
    const context = getCompletionContext(document, position, configuration);

    if (!context) {
      return [];
    }

    return createCompletionItems(context, configuration.triggerCharacter);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const registrationManager = new CompletionRegistrationManager();
  registrationManager.register();

  context.subscriptions.push(registrationManager);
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
}

export function deactivate(): void {
  // All extension disposables are owned by context.subscriptions.
}

function readRuntimeConfiguration(): RuntimeConfiguration {
  const configuration = vscode.workspace.getConfiguration(CONFIG_SECTION);

  return {
    targetLanguages: normalizeTargetLanguages(
      configuration.get<unknown>("targetLanguages")
    ),
    implicitMathMode: configuration.get<boolean>("implicitMathMode", true),
    triggerCharacter: normalizeTriggerCharacter(
      configuration.get<unknown>("triggerCharacter")
    )
  };
}

function normalizeTargetLanguages(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return DEFAULT_TARGET_LANGUAGES;
  }

  const languages = value
    .filter((language): language is string => typeof language === "string")
    .map((language) => language.trim())
    .filter((language) => language.length > 0);

  return languages.length > 0 ? [...new Set(languages)] : DEFAULT_TARGET_LANGUAGES;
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
  configuration: RuntimeConfiguration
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
    isInsideMathModeOnCurrentLine(line, cursor)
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
  triggerCharacter: string
): vscode.CompletionItem[] {
  const normalizedQuery = context.query.toLowerCase();
  const filterPrefix = context.explicitTrigger ? triggerCharacter : "";
  const items: vscode.CompletionItem[] = [];

  for (const [name, unicodeValue] of Object.entries(symbols)) {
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

function isSymbolNameCharacter(character: string): boolean {
  return (
    (character >= "a" && character <= "z") ||
    (character >= "A" && character <= "Z") ||
    (character >= "0" && character <= "9") ||
    character === "." ||
    character === "_"
  );
}

function isInsideMathModeOnCurrentLine(line: string, cursor: number): boolean {
  let unescapedDollarCount = 0;

  // Scan backward from the cursor to the start of the line. A cursor is inside
  // inline Typst math when an odd number of unescaped "$" delimiters appears
  // before it. Escaped dollars such as "\$" are text, not math delimiters.
  for (let index = Math.min(cursor, line.length) - 1; index >= 0; index -= 1) {
    if (line[index] === "$" && !isEscaped(line, index)) {
      unescapedDollarCount += 1;
    }
  }

  return unescapedDollarCount % 2 === 1;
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

function arraysEqual(
  left: readonly string[],
  right: readonly string[]
): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((value, index) => value === right[index]);
}
