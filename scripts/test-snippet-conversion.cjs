const assert = require("node:assert/strict");
const { test } = require("node:test");
const { escapeSnippetBody, expandSnippetBody } = require("../electron/services/snippet-conversion.cjs");

test("escaping and then expanding source code preserves literal dollar signs and backslashes", () => {
  const original = [
    String.raw`#include <bits/stdc++.h>`,
    "using namespace std; // $1 is a literal in this comment",
    String.raw`const char* pattern = "\\d+\\s*";`,
    "const string js = \"${TM_FILENAME}\";",
    String.raw`cout << "$100" << '\\';`,
    "",
  ].join("\n");
  const escaped = escapeSnippetBody(original);
  const result = expandSnippetBody(escaped);

  assert.equal(result.body, original);
  assert.deepEqual(result.warnings, []);
});

test("expands nested placeholder defaults and mirrors their value", () => {
  const result = expandSnippetBody("auto ${1:name} = ${2:${3:source}}; ${1} ${2} ${3} $0");

  assert.equal(result.body, "auto name = source; name source source ");
  assert.match(result.warnings.join(" "), /占位符/);
  assert.match(result.warnings.join(" "), /占位符 \$1.*"name"/);
});

test("uses the first choice and decodes escaped commas, pipes, and slashes", () => {
  const choice = "${1|left\\, right,other\\|choice,C:\\\\temp|}";
  const result = expandSnippetBody(choice);

  assert.equal(result.body, "left, right");
  assert.match(result.warnings.join(" "), /第一项 "left, right"/);
});

test("preserves environment-dependent variables and regex transforms with warnings", () => {
  const source = "file ${TM_FILENAME} ${TM_SELECTED_TEXT:default} ${TM_FILENAME/(.*)/${1:/upcase}/}";
  const result = expandSnippetBody(source);

  assert.equal(result.body, "file ${TM_FILENAME} default ${TM_FILENAME/(.*)/${1:/upcase}/}");
  assert.match(result.warnings.join(" "), /TM_FILENAME/);
  assert.match(result.warnings.join(" "), /正则转换/);
  assert.match(result.warnings.join(" "), /默认值 "default"/);
});

test("warns for bare VS Code variables and preserves escaped bare variables literally", () => {
  const variable = expandSnippetBody("$TM_FILENAME $CLIPBOARD");
  assert.equal(variable.body, "$TM_FILENAME $CLIPBOARD");
  assert.match(variable.warnings.join(" "), /TM_FILENAME/);
  assert.match(variable.warnings.join(" "), /CLIPBOARD/);

  const escaped = expandSnippetBody("\\$TM_FILENAME");
  assert.equal(escaped.body, "$TM_FILENAME");
  assert.deepEqual(escaped.warnings, []);
});

test("keeps malformed snippet expressions intact", () => {
  const source = "valid text ${1:unfinished";
  const result = expandSnippetBody(source);

  assert.equal(result.body, source);
  assert.match(result.warnings.join(" "), /无法解析/);
});

test("caps expansion when many mirrors would produce an oversized body", () => {
  const source = "${1:" + "x".repeat(39_000) + "}" + " $1".repeat(20_000);
  const result = expandSnippetBody(source);

  assert.equal(result.body, source);
  assert.match(result.warnings.join(" "), /长度限制/);
});

test("rejects bodies beyond the supported snippet size", () => {
  assert.throws(() => escapeSnippetBody("x".repeat(100_001)), RangeError);
  assert.throws(() => expandSnippetBody("x".repeat(100_001)), RangeError);
});
