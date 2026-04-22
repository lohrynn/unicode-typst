#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { request } from "node:https";
import { basename, resolve } from "node:path";

const DEFAULT_SOURCE =
  "https://raw.githubusercontent.com/typst/codex/main/src/modules/sym.txt";
const HEADER = `// Generated from Typst's open-source symbol definitions.
// Source: typst/codex src/modules/sym.txt
// Run \`npm run update-symbols\` to refresh.
`;

const source = process.argv[2] ?? process.env.CODEX_SYM_SOURCE ?? DEFAULT_SOURCE;
const destination = resolve(process.cwd(), "src/symbols.ts");

const text = await loadText(source);
const symbols = parseSymbolModule(text);

const entries = [...symbols.entries()].sort(([left], [right]) =>
  left.localeCompare(right)
);

const body = entries
  .map(([name, value]) => `  ${JSON.stringify(name)}: ${JSON.stringify(value)}`)
  .join(",\n");

await writeFile(
  destination,
  `${HEADER}\nexport const symbols: Record<string, string> = {\n${body}\n};\n`,
  "utf8"
);

console.log(
  `Wrote ${entries.length} Typst symbols from ${formatSourceName(source)} to ${destination}`
);

async function loadText(input) {
  if (input.startsWith("http://") || input.startsWith("https://")) {
    return fetchText(input);
  }

  return readFile(resolve(process.cwd(), input), "utf8");
}

function fetchText(url) {
  return new Promise((resolveText, reject) => {
    request(url, (response) => {
      if (
        response.statusCode &&
        response.statusCode >= 300 &&
        response.statusCode < 400 &&
        response.headers.location
      ) {
        fetchText(new URL(response.headers.location, url).toString())
          .then(resolveText)
          .catch(reject);
        return;
      }

      if (response.statusCode !== 200) {
        reject(new Error(`Request failed for ${url}: ${response.statusCode}`));
        response.resume();
        return;
      }

      response.setEncoding("utf8");
      let body = "";
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => resolveText(body));
    }).on("error", reject).end();
  });
}

function parseSymbolModule(text) {
  const symbols = new Map();
  const moduleStack = [];
  let activeSymbol = undefined;
  let pendingDeprecation = false;

  for (const originalLine of text.split(/\r?\n/u)) {
    const line = stripComment(originalLine).trim();

    if (line.length === 0) {
      continue;
    }

    if (line.startsWith("@deprecated:")) {
      pendingDeprecation = true;
      continue;
    }

    if (line === "}") {
      moduleStack.pop();
      activeSymbol = undefined;
      pendingDeprecation = false;
      continue;
    }

    if (line.endsWith(" {")) {
      const name = line.slice(0, -2).trim();
      moduleStack.push(name);
      activeSymbol = undefined;
      pendingDeprecation = false;
      continue;
    }

    const separatorIndex = line.search(/\s/u);
    const head = separatorIndex === -1 ? line : line.slice(0, separatorIndex);
    const tail = separatorIndex === -1 ? undefined : line.slice(separatorIndex).trim();

    if (head.startsWith(".")) {
      if (!activeSymbol || !tail || pendingDeprecation) {
        pendingDeprecation = false;
        continue;
      }

      symbols.set(
        [...moduleStack, activeSymbol, head.slice(1)].join("."),
        decodeValue(tail)
      );
      pendingDeprecation = false;
      continue;
    }

    activeSymbol = head;

    if (tail && !pendingDeprecation) {
      symbols.set([...moduleStack, head].join("."), decodeValue(tail));
    }

    pendingDeprecation = false;
  }

  return symbols;
}

function stripComment(line) {
  const commentIndex = line.indexOf("//");
  return commentIndex === -1 ? line : line.slice(0, commentIndex);
}

function decodeValue(text) {
  let result = "";
  let rest = text;

  while (rest.length > 0) {
    if (rest.startsWith("\\u{")) {
      const end = rest.indexOf("}");
      if (end === -1) {
        throw new Error(`Unclosed Unicode escape in ${text}`);
      }

      const code = rest.slice(3, end);
      result += String.fromCodePoint(Number.parseInt(code, 16));
      rest = rest.slice(end + 1);
      continue;
    }

    if (rest.startsWith("\\vs{")) {
      const end = rest.indexOf("}");
      if (end === -1) {
        throw new Error(`Unclosed variation selector escape in ${text}`);
      }

      result += variationSelector(rest.slice(4, end));
      rest = rest.slice(end + 1);
      continue;
    }

    if (rest.startsWith("\\")) {
      throw new Error(`Unsupported escape in ${text}`);
    }

    const nextEscape = rest.indexOf("\\");
    if (nextEscape === -1) {
      result += rest;
      break;
    }

    result += rest.slice(0, nextEscape);
    rest = rest.slice(nextEscape);
  }

  return result;
}

function variationSelector(value) {
  if (value === "text" || value === "15") {
    return "\ufe0e";
  }

  if (value === "emoji" || value === "16") {
    return "\ufe0f";
  }

  const number = Number.parseInt(value, 10);
  if (number >= 1 && number <= 14) {
    return String.fromCodePoint(0xfe00 + number - 1);
  }

  throw new Error(`Unsupported variation selector: ${value}`);
}

function formatSourceName(input) {
  return input.startsWith("http://") || input.startsWith("https://")
    ? input
    : basename(input);
}
