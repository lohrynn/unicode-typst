import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import {
  isInsideMathModeOnCurrentLine,
  replaceTypstSymbolsInText
} from "../../extension";

suite("Unicode Typst", () => {
  test("detects math mode while ignoring escaped dollars", () => {
    assert.equal(isInsideMathModeOnCurrentLine("$ alpha", 7), true);
    assert.equal(isInsideMathModeOnCurrentLine("\\$ alpha", 8), false);
    assert.equal(isInsideMathModeOnCurrentLine("\\\\$ alpha", 9), true);
    assert.equal(isInsideMathModeOnCurrentLine("$ alpha $ beta", 14), false);
  });

  test("provides implicit completions inside math mode", async () => {
    const document = await openDocument("$ al", "plaintext");
    const completions = await completionsAt(document, new vscode.Position(0, 4));
    const alpha = findCompletion(completions, "alpha");

    assert.equal(alpha.insertText, "α");
    assertRange(alpha.range, 0, 2, 0, 4);
  });

  test("does not provide implicit completions after an escaped dollar", async () => {
    const document = await openDocument("\\$ al", "plaintext");
    const completions = await completionsAt(document, new vscode.Position(0, 5));

    assert.equal(findCompletion(completions, "alpha"), undefined);
  });

  test("replaces explicit trigger text with the selected Unicode symbol", async () => {
    const document = await openDocument("#al", "plaintext");
    const completions = await completionsAt(
      document,
      new vscode.Position(0, 3),
      "#"
    );
    const alpha = findCompletion(completions, "alpha");

    assert.equal(alpha.insertText, "α");
    assertRange(alpha.range, 0, 0, 0, 3);
  });

  test("re-registers the provider when the trigger character changes", async () => {
    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update("triggerCharacter", "@", vscode.ConfigurationTarget.Global);
    await waitForConfigurationPropagation();

    const document = await openDocument("@ar", "plaintext");
    const completions = await completionsAt(
      document,
      new vscode.Position(0, 3),
      "@"
    );
    const arrow = findCompletion(completions, "arrow.r");

    assert.equal(arrow.insertText, "→");
    assertRange(arrow.range, 0, 0, 0, 3);

    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update("triggerCharacter", "#", vscode.ConfigurationTarget.Global);
    await waitForConfigurationPropagation();
  });

  test("replaces explicit and implicit symbol names in text", () => {
    assert.equal(
      replaceTypstSymbolsInText("Use #alpha and #arrow.r.", {
        implicitMathMode: true,
        triggerCharacter: "#"
      }),
      "Use α and →."
    );

    assert.equal(
      replaceTypstSymbolsInText("$ alpha + beta $ and alpha", {
        implicitMathMode: true,
        triggerCharacter: "#"
      }),
      "$ α + β $ and alpha"
    );

    assert.equal(
      replaceTypstSymbolsInText("\\$ alpha and $ gamma $", {
        implicitMathMode: true,
        triggerCharacter: "#"
      }),
      "\\$ alpha and $ γ $"
    );
  });
});

async function openDocument(
  content: string,
  language: string
): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument({
    content,
    language
  });

  await vscode.window.showTextDocument(document);
  await vscode.extensions.getExtension("unicode-typst.unicode-typst")?.activate();

  return document;
}

async function completionsAt(
  document: vscode.TextDocument,
  position: vscode.Position,
  triggerCharacter?: string
): Promise<vscode.CompletionList> {
  return vscode.commands.executeCommand<vscode.CompletionList>(
    "vscode.executeCompletionItemProvider",
    document.uri,
    position,
    triggerCharacter
  );
}

function findCompletion(
  completions: vscode.CompletionList,
  label: string
): vscode.CompletionItem {
  return completions.items.find((item) => item.label === label) as vscode.CompletionItem;
}

function assertRange(
  range: vscode.CompletionItem["range"],
  startLine: number,
  startCharacter: number,
  endLine: number,
  endCharacter: number
): void {
  assert.ok(range instanceof vscode.Range);
  assert.equal(range.start.line, startLine);
  assert.equal(range.start.character, startCharacter);
  assert.equal(range.end.line, endLine);
  assert.equal(range.end.character, endCharacter);
}

async function waitForConfigurationPropagation(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 250));
}
