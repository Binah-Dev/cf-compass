import { useEffect, useMemo, useState } from "react";
import { readManagedTemplate, saveManagedTemplate } from "../lib/templates";
import { keyFor, locatorFor, templateInput } from "../lib/template-manager";

function fieldsFor(document) {
  if (document.source === "algorithm") return { body: document.body };
  return {
    name: document.name,
    prefixes: document.prefixes.join("\n"),
    scope: document.scopes.join(", "),
    description: document.description,
    body: document.body,
  };
}

function differs(fields, baseline) {
  return Object.keys(fields).some((field) => fields[field] !== baseline[field]);
}

export default function useTemplateDrafts(key, items) {
  const [loaded, setLoaded] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(null);
  const reload = Boolean(key && key === reloadKey);
  const draft = drafts[key];
  const item = items.get(key) || draft?.base;
  const { source, relativePath, fileName, name, root } = item || {};
  const matching = loaded && keyFor(loaded) === key && loaded.root === root;
  const document = matching ? loaded : draft?.base;
  const baseline = useMemo(() => document && fieldsFor(document), [document]);
  const currentFields = draft?.fields || baseline;

  useEffect(() => {
    if (!reload) setReloadKey(null);
    if (!source) {
      setLoaded(null);
      setLoading(false);
      setError("");
      return;
    }
    if (matching && !reload) {
      setLoading(false);
      return;
    }
    let active = true;
    if (!matching) setLoaded(null);
    setLoading(true);
    setError("");
    readManagedTemplate({ source, relativePath, fileName, name, root }).then((result) => {
      if (!active) return;
      setLoaded(result);
      if (reload) discardDraft(key);
    }).catch((readError) => {
      if (!active) return;
      setError(readError.message || "模板读取失败，请刷新后重试。");
    }).finally(() => {
      if (active) {
        setReloadKey(null);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [key, source, relativePath, fileName, name, root, reload]);

  function discardDraft(draftKey) {
    setDrafts((current) => {
      const next = { ...current };
      delete next[draftKey];
      return next;
    });
  }

  function updateField(field, value) {
    setDrafts((current) => {
      const fields = { ...(current[key]?.fields || baseline), [field]: value };
      const base = current[key]?.base || document;
      const next = { ...current };
      if (differs(fields, baseline)) next[key] = { base, fields };
      else delete next[key];
      return next;
    });
    setError("");
  }

  async function saveDraft() {
    const result = await saveManagedTemplate({ ...locatorFor(document), input: templateInput(currentFields) });
    const saved = { ...document, ...result.saved };
    setLoaded(saved);
    setDrafts((current) => {
      const next = { ...current };
      const latest = current[key]?.fields || baseline;
      delete next[key];
      // Keep keystrokes after Ctrl+S, even if the user reverted to the original text during the write.
      const savedFields = fieldsFor(saved);
      const fields = { ...savedFields };
      for (const field of Object.keys(latest)) {
        if (latest[field] !== currentFields[field]) fields[field] = latest[field];
      }
      if (differs(fields, savedFields)) next[keyFor(saved)] = { fields, base: saved };
      return next;
    });
    return result;
  }

  return {
    selectedItem: item, document, drafts, currentFields, currentDirty: Boolean(draft),
    fieldsConflict: Boolean(draft && !loading && (!matching || draft.base.revision !== loaded.revision || draft.base.root !== loaded.root)),
    error, setError, loading, updateField, saveDraft, discardDraft, reloadDraft: () => setReloadKey(key),
  };
}
