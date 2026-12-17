// SPDX-License-Identifier: MIT
// Zero-dependency CSS chunk splitter, safe CSS minifier, and lexer-accurate JS compactor
// for building minimal dsh-redline overlay core and lazy chunk bundles.

const CHUNK_START_RE = /^\/\*\s*@rl-chunk:([a-z0-9_-]+)\s*\*\/$/;
const CHUNK_END_RE = /^\/\*\s*@rl-chunk-end\s*\*\/$/;

/**
 * Splits a single-source-of-truth CSS stylesheet annotated with
 * `/* @rl-chunk:<name> *\/` ... `/* @rl-chunk-end *\/` markers into
 * `{ coreCss, chunkCss }`. Validates marker balance and chunk names.
 */
export function splitChunkedCss(rawCss, allowedChunks = null) {
  const allowed = allowedChunks ? new Set(allowedChunks) : null;
  const lines = String(rawCss || "").replace(/\r\n/g, "\n").split("\n");
  const coreLines = [];
  const chunkBuckets = Object.create(null);
  let activeChunk = null;
  let activeStartLine = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const trimmed = line.trim();
    const startMatch = CHUNK_START_RE.exec(trimmed);
    if (startMatch) {
      const name = startMatch[1];
      if (activeChunk !== null) {
        throw new Error(
          `Nested @rl-chunk:${name} at line ${idx + 1} while @rl-chunk:${activeChunk} (line ${activeStartLine}) is still open`
        );
      }
      if (allowed && !allowed.has(name)) {
        throw new Error(`Unknown @rl-chunk:${name} at line ${idx + 1}`);
      }
      activeChunk = name;
      activeStartLine = idx + 1;
      if (!chunkBuckets[name]) chunkBuckets[name] = [];
      continue;
    }

    if (CHUNK_END_RE.test(trimmed)) {
      if (activeChunk === null) {
        throw new Error(`Unexpected @rl-chunk-end at line ${idx + 1} with no open chunk`);
      }
      activeChunk = null;
      activeStartLine = 0;
      continue;
    }

    if (activeChunk !== null) {
      chunkBuckets[activeChunk].push(line);
    } else {
      coreLines.push(line);
    }
  }

  if (activeChunk !== null) {
    throw new Error(`Unclosed @rl-chunk:${activeChunk} opened at line ${activeStartLine}`);
  }

  const chunkCss = Object.create(null);
  for (const name of Object.keys(chunkBuckets)) {
    chunkCss[name] = chunkBuckets[name].join("\n");
  }

  return {
    coreCss: coreLines.join("\n"),
    chunkCss,
  };
}

function isCssIdentChar(ch) {
  return Boolean(ch && /[A-Za-z0-9_%#.-]/.test(ch));
}

/**
 * Safe single-pass CSS minifier:
 * - Strips comments while preserving token separation
 * - Preserves string literals verbatim
 * - Preserves spaces inside calc()/min()/max()/clamp() around + and -
 * - Preserves descendant combinator spaces before `:` in selectors (e.g. `.a :hover`)
 * - Removes redundant whitespace around structural punctuators and trailing `;` before `}`
 */
export function minifyCss(rawCss) {
  const src = String(rawCss || "").replace(/\r\n/g, "\n");
  const len = src.length;
  let out = "";
  let i = 0;
  let pendingSpace = false;

  const stripBefore = new Set(["{", "}", ";", ",", ">", "~", ")"]);
  const stripAfter = new Set(["{", "}", ";", ",", ">", "~", "(", ":"]);

  function lastOutChar() {
    return out.length > 0 ? out[out.length - 1] : "";
  }

  function flushSpace(nextChar) {
    if (!pendingSpace) return;
    pendingSpace = false;
    if (!out.length || !nextChar) return;
    const prev = lastOutChar();
    if (stripAfter.has(prev) || stripBefore.has(nextChar)) return;
    out += " ";
  }

  while (i < len) {
    const ch = src[i];

    // String literal
    if (ch === '"' || ch === "'") {
      flushSpace(ch);
      const quote = ch;
      out += quote;
      i += 1;
      while (i < len) {
        const c = src[i];
        out += c;
        i += 1;
        if (c === "\\" && i < len) {
          out += src[i];
          i += 1;
          continue;
        }
        if (c === quote) break;
      }
      continue;
    }

    // Block comment
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < len && !(src[i] === "*" && src[i + 1] === "/")) {
        i += 1;
      }
      if (i < len) i += 2;
      if (isCssIdentChar(lastOutChar())) {
        pendingSpace = true;
      }
      continue;
    }

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f") {
      while (
        i < len &&
        (src[i] === " " || src[i] === "\t" || src[i] === "\n" || src[i] === "\r" || src[i] === "\f")
      ) {
        i += 1;
      }
      if (out.length > 0) pendingSpace = true;
      continue;
    }

    // Drop trailing semicolon immediately before closing brace
    if (ch === "}" && lastOutChar() === ";") {
      out = out.slice(0, -1);
    }

    flushSpace(ch);
    out += ch;
    i += 1;
  }

  return out.trim();
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "in",
  "instanceof",
  "typeof",
  "void",
  "delete",
  "new",
  "yield",
  "await",
  "of",
  "else",
  "do",
]);

const CONDITION_KEYWORDS = new Set(["if", "while", "for", "with"]);

function isJsIdentStart(ch) {
  return Boolean(ch && /[A-Za-z_$]/.test(ch));
}

function isJsIdentPart(ch) {
  return Boolean(ch && /[A-Za-z0-9_$]/.test(ch));
}

function isJsDigit(ch) {
  return Boolean(ch && ch >= "0" && ch <= "9");
}

function isWordLikeChar(ch) {
  return Boolean(ch && /[A-Za-z0-9_$]/.test(ch));
}

/**
 * Lexer-accurate zero-dependency JavaScript compactor:
 * - Strips single-line (`//`) and multi-line (`/* ... *\/`) comments
 * - Preserves string literals, template literals (with nested `${...}` expressions), and regex literals
 * - Preserves newline boundaries between statements so ASI is never altered
 * - Removes indentation, blank lines, and redundant horizontal whitespace around operators/punctuators
 *   while preserving mandatory token separations (`+ +`, `- -`, `/ /`, `/ *`, keywords/identifiers/numbers)
 */
export function compactJs(source) {
  const src = String(source || "").replace(/\r\n/g, "\n");
  const len = src.length;
  let i = 0;

  let out = "";
  let pendingSpace = false;
  let pendingNewline = false;

  let prevTokBeforeSemi = null;

  function canDropTrailingSemi() {
    if (!out.endsWith(";") || lastTok.kind !== "punct" || lastTok.value !== ";") return false;
    const prev = prevTokBeforeSemi;
    if (!prev) return false;
    if (
      prev.kind === "number" ||
      prev.kind === "string" ||
      prev.kind === "regex" ||
      prev.kind === "paren-close" ||
      prev.kind === "brace-close"
    ) {
      return true;
    }
    if (prev.kind === "ident") {
      return prev.value !== "else" && prev.value !== "do";
    }
    return prev.kind === "punct" && (prev.value === "]" || prev.value === "++" || prev.value === "--");
  }
  // kind: "start" | "ident" | "number" | "string" | "regex" | "punct" | "paren-cond-close" | "paren-close" | "brace-close"
  let lastTok = { kind: "start", value: "" };
  const parenStack = []; // boolean: true if `(` belongs to if/while/for/with condition
  const templateBraceStack = []; // number: brace depth inside active `${...}` expressions

  function canStartRegex() {
    if (lastTok.kind === "start") return true;
    if (lastTok.kind === "paren-cond-close" || lastTok.kind === "brace-close") return true;
    if (lastTok.kind === "ident") return REGEX_PRECEDING_KEYWORDS.has(lastTok.value);
    if (lastTok.kind === "punct") {
      const v = lastTok.value;
      return v !== "]" && v !== "++" && v !== "--";
    }
    return false;
  }

  function needsSpaceBetween(prevChar, nextChar, nextFirstTwo) {
    if (!prevChar || !nextChar) return false;
    // Word / identifier / number / keyword adjacency
    if (isWordLikeChar(prevChar) && isWordLikeChar(nextChar)) return true;
    // Number followed by dot or dot followed by digit (e.g. `10 .toString()` or `return .5`)
    if (isJsDigit(prevChar) && nextChar === ".") return true;
    // Avoid forming `++` or `--` across separate tokens (`a + +b`, `a++ + b`, `a - -b`)
    if (prevChar === "+" && nextChar === "+") return true;
    if (prevChar === "-" && nextChar === "-") return true;
    // Avoid forming `//` or `/*` from division + regex/unary
    if (prevChar === "/" && (nextChar === "/" || nextChar === "*")) return true;
    // Avoid merging `</` or `<!--` or `-->`
    if (prevChar === "<" && nextChar === "!") return true;
    if (prevChar === "!" && nextFirstTwo === "--") return true;
    // Preserve space between regex literal and identifier/word
    if (lastTok.kind === "regex" && isWordLikeChar(nextChar)) return true;
    // Preserve space after keyword before regex/template/number/paren? Only needed if word-word, handled above,
    // except `in` / `of` / `return` before `/` or `...` or `+` is fine without space, while `return /a/` is fine,
    // wait: `return/a/` is valid JS, `return+x` is valid JS, `typeof!x` is valid JS, `else{` is valid JS.
    // Keep space after `return`/`throw`/`yield`/`await`/`case`/`typeof`/`void`/`delete`/`new`/`in`/`of`/`instanceof`
    // only when next char is `/` just for clean readability? No, `return /re/` - keep space if lastTok is keyword and nextChar === '/'
    if (lastTok.kind === "ident" && REGEX_PRECEDING_KEYWORDS.has(lastTok.value) && nextChar === "/") {
      return true;
    }
    return false;
  }

  function flushWhitespace(nextText) {
    if (!out.length) {
      pendingSpace = false;
      pendingNewline = false;
      return;
    }
    if (pendingNewline) {
      const prevChar = out[out.length - 1];
      const nextChar = nextText[0] || "";
      const prevVal = lastTok.value;
      const safeAfterPrev =
        prevChar === ";" ||
        prevChar === "{" ||
        prevChar === "," ||
        prevChar === "(" ||
        prevChar === "[" ||
        prevChar === "=" ||
        prevChar === "?" ||
        prevChar === ":" ||
        prevChar === "&" ||
        prevChar === "|" ||
        (lastTok.kind === "punct" &&
          prevVal !== "]" &&
          prevVal !== "++" &&
          prevVal !== "--") ||
        (lastTok.kind === "brace-close" &&
          (nextText === "else" || nextText === "catch" || nextText === "finally")) ||
        (lastTok.kind === "paren-cond-close" && nextChar === "{");
      const nextTwo = nextText.slice(0, 2);
      const safeBeforeNext =
        nextChar === "}" ||
        nextChar === ")" ||
        nextChar === "]" ||
        nextChar === "?" ||
        nextChar === ":" ||
        (nextChar === "." && !isJsDigit(prevChar) && nextTwo !== "..") ||
        nextTwo === "&&" ||
        nextTwo === "||" ||
        nextTwo === "??";
      if (!safeAfterPrev && !safeBeforeNext) {
        out += "\n";
      } else if (needsSpaceBetween(prevChar, nextChar, nextTwo)) {
        out += " ";
      }
      pendingNewline = false;
      pendingSpace = false;
      return;
    }
    if (pendingSpace) {
      const prevChar = out[out.length - 1];
      const nextChar = nextText[0] || "";
      const nextTwo = nextText.slice(0, 2);
      if (needsSpaceBetween(prevChar, nextChar, nextTwo)) {
        out += " ";
      }
      pendingSpace = false;
    }
  }

  function readTemplateTail() {
    // Assumes current char is `\` or `}` resuming a template literal
    let buf = src[i];
    i += 1;
    while (i < len) {
      const c = src[i];
      if (c === "\\") {
        buf += src.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (c === "`") {
        buf += "`";
        i += 1;
        return { text: buf, closed: true };
      }
      if (c === "$" && src[i + 1] === "{") {
        buf += "${";
        i += 2;
        templateBraceStack.push(0);
        return { text: buf, closed: false };
      }
      buf += c;
      i += 1;
    }
    return { text: buf, closed: true };
  }

  while (i < len) {
    const ch = src[i];

    // Newlines: preserve line break boundary (collapsing multiple blank lines into one `\n`)
    if (ch === "\n") {
      if (out.length > 0) pendingNewline = true;
      i += 1;
      continue;
    }

    // Horizontal whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\f" || ch === "\v") {
      while (
        i < len &&
        (src[i] === " " || src[i] === "\t" || src[i] === "\r" || src[i] === "\f" || src[i] === "\v")
      ) {
        i += 1;
      }
      if (out.length > 0) pendingSpace = true;
      continue;
    }

    // Single-line comment
    if (ch === "/" && src[i + 1] === "/") {
      i += 2;
      while (i < len && src[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    // Multi-line block comment
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      let hadNewline = false;
      while (i < len && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") hadNewline = true;
        i += 1;
      }
      if (i < len) i += 2;
      if (out.length > 0) {
        if (hadNewline) pendingNewline = true;
        else pendingSpace = true;
      }
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let buf = quote;
      i += 1;
      while (i < len) {
        const c = src[i];
        if (c === "\\") {
          buf += src.slice(i, i + 2);
          i += 2;
          continue;
        }
        buf += c;
        i += 1;
        if (c === quote) break;
      }
      flushWhitespace(buf);
      out += buf;
      lastTok = { kind: "string", value: buf };
      continue;
    }

    // Template literal start
    if (ch === "`") {
      const part = readTemplateTail();
      flushWhitespace(part.text);
      out += part.text;
      lastTok = part.closed ? { kind: "string", value: "`" } : { kind: "punct", value: "${" };
      continue;
    }

    // Closing brace: check if it closes a template `${...}` interpolation
    if (ch === "}") {
      if (templateBraceStack.length > 0) {
        const top = templateBraceStack[templateBraceStack.length - 1];
        if (top === 0) {
          templateBraceStack.pop();
          const part = readTemplateTail();
          flushWhitespace(part.text);
          out += part.text;
          lastTok = part.closed ? { kind: "string", value: "`" } : { kind: "punct", value: "${" };
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1] = top - 1;
      }
      if (canDropTrailingSemi()) {
        out = out.slice(0, -1);
      }
      flushWhitespace("}");
      out += "}";
      i += 1;
      lastTok = { kind: "brace-close", value: "}" };
      continue;
    }

    // Opening brace
    if (ch === "{") {
      if (templateBraceStack.length > 0) {
        templateBraceStack[templateBraceStack.length - 1] += 1;
      }
      flushWhitespace("{");
      out += "{";
      i += 1;
      lastTok = { kind: "punct", value: "{" };
      continue;
    }

    // Regex literal vs division operator
    if (ch === "/" && canStartRegex()) {
      let buf = "/";
      i += 1;
      let inClass = false;
      while (i < len) {
        const c = src[i];
        if (c === "\\") {
          buf += src.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        buf += c;
        i += 1;
        if (c === "/" && !inClass) break;
      }
      while (i < len && /[a-z]/i.test(src[i])) {
        buf += src[i];
        i += 1;
      }
      flushWhitespace(buf);
      out += buf;
      lastTok = { kind: "regex", value: buf };
      continue;
    }

    // Identifier / keyword
    if (isJsIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < len && isJsIdentPart(src[i])) {
        i += 1;
      }
      const word = src.slice(start, i);
      flushWhitespace(word);
      out += word;
      lastTok = { kind: "ident", value: word };
      continue;
    }

    // Numeric literal (decimal, hex, binary, octal, scientific, BigInt, separators)
    if (isJsDigit(ch) || (ch === "." && isJsDigit(src[i + 1]))) {
      const start = i;
      i += 1;
      while (i < len && /[0-9a-fA-FxXoObBn._]/.test(src[i])) {
        if ((src[i] === "e" || src[i] === "E") && (src[i + 1] === "+" || src[i + 1] === "-")) {
          i += 2;
          continue;
        }
        i += 1;
      }
      const num = src.slice(start, i);
      flushWhitespace(num);
      out += num;
      lastTok = { kind: "number", value: num };
      continue;
    }

    // Parentheses (track condition headers for regex-after-`)` accuracy)
    if (ch === "(") {
      const isCond = lastTok.kind === "ident" && CONDITION_KEYWORDS.has(lastTok.value);
      parenStack.push(isCond);
      flushWhitespace("(");
      out += "(";
      i += 1;
      lastTok = { kind: "punct", value: "(" };
      continue;
    }
    if (ch === ")") {
      const wasCond = parenStack.length > 0 ? parenStack.pop() : false;
      flushWhitespace(")");
      out += ")";
      i += 1;
      lastTok = { kind: wasCond ? "paren-cond-close" : "paren-close", value: ")" };
      continue;
    }

    // Multi-char operators / punctuators
    const four = src.slice(i, i + 4);
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    let op = ch;
    if (four === ">>>=") {
      op = four;
    } else if (
      three === "===" ||
      three === "!==" ||
      three === ">>>" ||
      three === "..." ||
      three === "**=" ||
      three === "<<=" ||
      three === ">>=" ||
      three === "&&=" ||
      three === "||=" ||
      three === "??="
    ) {
      op = three;
    } else if (
      two === "=>" ||
      two === "==" ||
      two === "!=" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||" ||
      two === "??" ||
      two === "?." ||
      two === "++" ||
      two === "--" ||
      two === "**" ||
      two === "<<" ||
      two === ">>" ||
      two === "+=" ||
      two === "-=" ||
      two === "*=" ||
      two === "/=" ||
      two === "%=" ||
      two === "&=" ||
      two === "|=" ||
      two === "^="
    ) {
      op = two;
    }

    flushWhitespace(op);
    out += op;
    i += op.length;
    prevTokBeforeSemi = op === ";" ? lastTok : null;
    lastTok = { kind: "punct", value: op };
  }

  return `${out.trim()}\n`;
}
