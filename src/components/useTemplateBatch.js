import { useEffect, useState } from "react";
import {
  copyManagedTemplate, deleteManagedTemplate, loadVsCodeSnippetLibrary, readManagedTemplate, refreshTemplateLibrary,
} from "../lib/templates";
import { keyFor, locatorFor, makeCopyDraft, templateInput } from "../lib/template-manager";

async function checkedDocument(item) {
  const document = await readManagedTemplate(locatorFor(item));
  // Select-all can include source files that have never been opened in the editor.
  const changed = item.revision ? item.revision !== document.revision : item.fileStamp !== document.fileStamp;
  if (changed) throw new Error("模板已发生变化，请重新载入后再操作。");
  return document;
}

async function refreshBatch(sources) {
  const result = {};
  await Promise.all([...sources].map(async (source) => {
    try {
      if (source === "algorithm") result.library = await refreshTemplateLibrary();
      else result.vsCodeLibrary = await loadVsCodeSnippetLibrary();
    } catch {
      result.refreshWarning = "文件已更新，列表刷新失败，请手动刷新模板。";
    }
  }));
  return result;
}

function showSummary(onToast, action, succeeded, failed, warnings) {
  if (failed) {
    const operation = action === "delete" ? "批量删除" : "批量复制";
    onToast?.("error", `${operation}完成，成功 ${succeeded} 个，失败 ${failed} 个，请查看列表中的错误`);
    return;
  }
  const message = action === "delete" ? `已删除 ${succeeded} 个模板` : `批量复制完成，成功 ${succeeded} 个模板`;
  if (warnings) onToast?.("info", `${message}，其中 ${warnings} 个有提示，请查看列表`);
  else onToast?.("success", message);
}

export default function useTemplateBatch(byKey, roots, onUpdated, onToast) {
  const [batchMode, setBatchMode] = useState(false);
  const [selection, setSelection] = useState(() => new Map());
  const [batchResults, setBatchResults] = useState({});
  const [batchProgress, setBatchProgress] = useState(null);
  const [batchDeleteConfirm, setBatchDeleteConfirm] = useState(false);

  useEffect(() => {
    setSelection((current) => {
      if (!current.size) return current;
      return new Map([...current].filter(([key]) => byKey.has(key)));
    });
  }, [byKey]);

  function changeBatchMode(enabled) {
    setSelection(new Map());
    setBatchDeleteConfirm(false);
    setBatchResults({});
    setBatchMode(enabled);
  }

  function toggleSelection(entries, remove) {
    const next = new Map(selection);
    const results = { ...batchResults };
    for (const entry of entries) {
      const key = keyFor(entry);
      if (remove) next.delete(key);
      else if (!next.has(key)) next.set(key, entry);
      delete results[key];
    }
    setBatchDeleteConfirm(false);
    setSelection(next);
    setBatchResults(results);
  }

  function rememberPreview(document) {
    setSelection((current) => {
      const key = keyFor(document);
      const item = current.get(key);
      if (!item || item.revision === document.revision) return current;
      return new Map(current).set(key, { ...item, revision: document.revision });
    });
  }

  function replaceSelection(key, saved) {
    setSelection((current) => {
      if (!current.has(key)) return current;
      const next = new Map(current);
      next.delete(key);
      if (saved) next.set(keyFor(saved), saved);
      return next;
    });
  }

  async function runBatch(action) {
    const failed = new Map();
    const changedSources = new Set();
    const deleting = action === "delete";
    let completed = 0;
    let warnings = 0;
    setBatchDeleteConfirm(false);
    for (const [key, item] of selection) {
      setBatchProgress({ action, completed: ++completed, total: selection.size, current: item.name });
      setBatchResults((current) => ({ ...current, [key]: { status: "working", action } }));
      let outcome;
      try {
        let message;
        if (deleting) {
          const snapshot = item.revision ? item : await checkedDocument(item);
          const result = await deleteManagedTemplate({ ...locatorFor(snapshot), deferRefresh: true });
          changedSources.add(item.source);
          message = result.warning;
        } else {
          const source = await checkedDocument(item);
          const target = source.source === "algorithm" ? "vscode" : "algorithm";
          await copyManagedTemplate({
            ...locatorFor(source), targetRoot: roots[target], input: templateInput(makeCopyDraft(source)), deferRefresh: true,
          });
          changedSources.add(target);
          if (source.conversionWarnings?.length) message = `已复制。${source.conversionWarnings.join(" ")}`;
        }
        if (message) warnings += 1;
        outcome = { status: message ? "warning" : deleting ? "deleted" : "success", message };
      } catch (error) {
        failed.set(key, item);
        outcome = { status: "error", message: error.message };
      }
      setBatchResults((current) => ({ ...current, [key]: outcome }));
    }
    const result = await refreshBatch(changedSources);
    setSelection(failed);
    setBatchProgress(null);
    onUpdated?.(result);
    if (result.refreshWarning) onToast?.("info", result.refreshWarning);
    else showSummary(onToast, action, selection.size - failed.size, failed.size, warnings);
  }

  return {
    batchMode, selection, batchResults, batchProgress, batchDeleteConfirm, setBatchDeleteConfirm,
    changeBatchMode, toggleSelection, runBatch, rememberPreview, replaceSelection,
  };
}
