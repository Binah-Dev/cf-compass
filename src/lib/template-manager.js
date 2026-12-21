export function keyFor(item) {
  return item.source === "algorithm"
    ? `algorithm:${item.relativePath}`
    : `vscode:${JSON.stringify([item.fileName, item.name])}`;
}

export function locatorFor({ source, root, revision, relativePath, fileName, name }) {
  return source === "algorithm"
    ? { source, relativePath, revision, root }
    : { source, fileName, name, revision, root };
}

export function splitPrefixes(value) {
  return value.split(/\r?\n/).map((prefix) => prefix.trim()).filter(Boolean);
}

export function templateInput(fields) {
  if (fields.filename !== undefined) return { filename: fields.filename, body: fields.body };
  if (fields.prefixes === undefined) return { body: fields.body };
  const { name, prefixes, scope, description, body } = fields;
  return { name, prefixes: splitPrefixes(prefixes), scope, description, body };
}

export function makeCopyDraft(template) {
  const stem = template.name.normalize("NFKC").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/[. ]+$/g, "").replace(/^\.+/g, "").trim() || "template";
  if (template.source === "vscode") {
    const extensions = { cpp: ".cpp", c: ".c", python: ".py", java: ".java", rust: ".rs", go: ".go", javascript: ".js", typescript: ".ts" };
    const extension = template.languageIds.map((id) => extensions[id]).find(Boolean) || ".cpp";
    return { source: template.source, filename: `${stem}${extension}`, body: template.plainBody };
  }
  return {
    source: template.source,
    name: template.name,
    prefixes: stem,
    scope: template.languageIds[0] || "",
    description: template.description,
    body: template.body,
  };
}
