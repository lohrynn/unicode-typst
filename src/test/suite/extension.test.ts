import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import {
  isInsideMathModeOnCurrentLine,
  replaceTypstSymbolsInText
} from "../../extension";

suite("Unicode Typst", () => {
  suiteSetup(async () => {
    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update(
        "mathModeLanguages",
        ["*"],
        vscode.ConfigurationTarget.Global
      );
    await waitForConfigurationPropagation();
  });

  suiteTeardown(async () => {
    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update("mathModeLanguages", undefined, vscode.ConfigurationTarget.Global);
    await waitForConfigurationPropagation();
  });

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

    assert.ok(alpha);
    assert.equal(alpha.insertText, "α");
    assertRange(alpha.range, 0, 2, 0, 4);
  });

  test("provides implicit completions inside multiline math", async () => {
    const document = await openDocument("$\n  al", "plaintext");
    const completions = await completionsAt(document, new vscode.Position(1, 4));
    const alpha = findCompletion(completions, "alpha");

    assert.ok(alpha);
    assert.equal(alpha.insertText, "α");
    assertRange(alpha.range, 1, 2, 1, 4);
  });

  test("does not provide implicit completions after a multiline closing delimiter", async () => {
    const document = await openDocument("$\nalpha\n$ al", "plaintext");
    const completions = await completionsAt(document, new vscode.Position(2, 4));

    assert.equal(findCompletion(completions, "alpha"), undefined);
  });

  test("does not provide implicit completions after an escaped dollar", async () => {
    const document = await openDocument("\\$ al", "plaintext");
    const completions = await completionsAt(document, new vscode.Position(0, 5));

    assert.equal(findCompletion(completions, "alpha"), undefined);
  });

  test("tracks escaped dollar delimiters across lines", async () => {
    const escapedOpener = await openDocument("\\$\nal", "plaintext");
    const outsideCompletions = await completionsAt(
      escapedOpener,
      new vscode.Position(1, 2)
    );

    assert.equal(findCompletion(outsideCompletions, "alpha"), undefined);

    const escapedCloser = await openDocument("$\n\\$\nal", "plaintext");
    const insideCompletions = await completionsAt(
      escapedCloser,
      new vscode.Position(2, 2)
    );

    assert.ok(findCompletion(insideCompletions, "alpha"));

    const evenBackslashes = await openDocument("\\\\$\nal", "plaintext");
    const delimiterCompletions = await completionsAt(
      evenBackslashes,
      new vscode.Position(1, 2)
    );

    assert.ok(findCompletion(delimiterCompletions, "alpha"));
  });

  test("invalidates multiline math checkpoints after an edit", async () => {
    const document = await openDocument("$\nal", "plaintext");
    const position = new vscode.Position(1, 2);

    assert.ok(findCompletion(await completionsAt(document, position), "alpha"));

    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(0, 0), "\\");
    assert.equal(await vscode.workspace.applyEdit(edit), true);

    assert.equal(
      findCompletion(await completionsAt(document, position), "alpha"),
      undefined
    );
  });

  test("keeps multiline math checkpoints aligned after inserting a newline", async () => {
    const document = await openDocument("$ al", "plaintext");

    assert.ok(
      findCompletion(
        await completionsAt(document, new vscode.Position(0, 4)),
        "alpha"
      )
    );

    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(0, 1), "\n");
    assert.equal(await vscode.workspace.applyEdit(edit), true);

    assert.ok(
      findCompletion(
        await completionsAt(document, new vscode.Position(1, 3)),
        "alpha"
      )
    );
  });

  test("replaces explicit trigger text with the selected Unicode symbol", async () => {
    const document = await openDocument("#al", "plaintext");
    const completions = await completionsAt(
      document,
      new vscode.Position(0, 3),
      "#"
    );
    const alpha = findCompletion(completions, "alpha");

    assert.ok(alpha);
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

    assert.ok(arrow);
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

    assert.equal(
      replaceTypstSymbolsInText("$\nalpha + beta \\$\ngamma\n$", {
        implicitMathMode: true,
        triggerCharacter: "#"
      }),
      "$\nα + β \\$\nγ\n$"
    );
  });

  test("replaces a selection that starts inside multiline math", async () => {
    const document = await openDocument("$\nalpha\n$", "plaintext");
    const editor = vscode.window.activeTextEditor;

    assert.ok(editor);
    editor.selection = new vscode.Selection(1, 0, 1, 5);
    await vscode.commands.executeCommand("unicode-typst.replaceTypstSymbols");

    assert.equal(document.getText(), "$\nα\n$");
  });

  test("replaces user-defined custom symbols", () => {
    assert.equal(
      replaceTypstSymbolsInText("Heart: #myheart and $ myheart $", {
        implicitMathMode: true,
        triggerCharacter: "#",
        symbols: { myheart: "♥" }
      }),
      "Heart: ♥ and $ ♥ $"
    );
  });

  test("does not provide implicit completions when math mode is disabled for the language", async () => {
    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update(
        "mathModeLanguages",
        ["typst"],
        vscode.ConfigurationTarget.Global
      );
    await waitForConfigurationPropagation();

    const document = await openDocument("$ al", "plaintext");
    const completions = await completionsAt(document, new vscode.Position(0, 4));

    assert.equal(findCompletion(completions, "alpha"), undefined);

    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update("mathModeLanguages", ["*"], vscode.ConfigurationTarget.Global);
    await waitForConfigurationPropagation();
  });

  test("offers a custom symbol as a completion", async () => {
    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update(
        "customSymbols",
        { myheart: "♥" },
        vscode.ConfigurationTarget.Global
      );
    await waitForConfigurationPropagation();

    const document = await openDocument("#myhear", "plaintext");
    const completions = await completionsAt(
      document,
      new vscode.Position(0, 7),
      "#"
    );
    const heart = findCompletion(completions, "myheart");

    assert.ok(heart, "expected myheart completion");
    assert.equal(heart.insertText, "♥");

    await vscode.workspace
      .getConfiguration("typstUnicode")
      .update("customSymbols", undefined, vscode.ConfigurationTarget.Global);
    await waitForConfigurationPropagation();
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
): vscode.CompletionItem | undefined {
  return completions.items.find(
    (item) => item.label === label && item.detail?.startsWith(`${label} -> `)
  );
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
