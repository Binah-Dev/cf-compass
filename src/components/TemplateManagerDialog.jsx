import {
  AlertTriangle,
  Check,
  CodeXml,
  Copy,
  FileCode2,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { copyManagedTemplate, deleteManagedTemplate } from "../lib/templates";
import { keyFor, locatorFor, makeCopyDraft, splitPrefixes, templateInput } from "../lib/template-manager";
import useTemplateBatch from "./useTemplateBatch";
import useTemplateDrafts from "./useTemplateDrafts";
import "./template-manager.css";

const HighlightedTemplateCode = lazy(() => import("./HighlightedTemplateCode"));

function TemplateCodeEditor({ body, languageIds, onChange, rows, label }) {
  const textarea = (
    <textarea
      className="template-manager__code-input"
      value={body}
      onChange={(event) => onChange(event.target.value)}
      rows={rows}
      maxLength={100000}
      required
      spellCheck="false"
      aria-label={label}
      data-i18n-preserve
    />
  );

  return (
    <Suspense fallback={<div className="template-manager__code-editor">{textarea}</div>}>
      <HighlightedTemplateCode
        body={body}
        languageIds={languageIds}
        editable
        onChange={onChange}
        rows={rows}
        label={label}
      />
    </Suspense>
  );
}

function listItems(library, vsCodeLibrary) {
  const algorithms = (library?.items || []).map((item) => ({
    ...item,
    root: library.root,
    name: item.title || item.filename,
    source: "algorithm",
  }));
  const snippets = (vsCodeLibrary?.snippets || []).map((item) => ({ ...item, root: vsCodeLibrary.root, source: "vscode" }));
  return [...algorithms, ...snippets];
}

function titleFor(item) {
  return item.source === "algorithm" ? (item.title || item.filename) : item.name;
}

function fileDescription(item) {
  if (!item) return "";
  return item.source === "algorithm" ? item.relativePath : item.fileName;
}

function initialSelection(items, source, locator) {
  if (locator) {
    const match = items.find((item) => item.source === source && (
      source === "algorithm"
        ? item.relativePath === locator.relativePath
        : item.fileName === locator.fileName && item.name === locator.name
    ));
    if (match) return keyFor(match);
  }
  const preferred = items.find((item) => item.source === source);
  return preferred ? keyFor(preferred) : items[0] ? keyFor(items[0]) : "";
}

function destinationFor(targetSource, library, vsCodeLibrary) {
  return targetSource === "algorithm"
    ? (library?.root || "算法源码目录尚未设置")
    : (vsCodeLibrary?.root || "VS Code 模板目录尚未设置");
}

export default function TemplateManagerDialog({
  library,
  vsCodeLibrary,
  initialSource = "algorithm",
  initialLocator = null,
  onClose,
  onUpdated,
  onToast,
  onUnsavedChangesChange,
}) {
  const indexedItems = useMemo(() => listItems(library, vsCodeLibrary), [library, vsCodeLibrary]);
  const byKey = useMemo(() => new Map(indexedItems.map((item) => [keyFor(item), item])), [indexedItems]);
  const [selectedKey, setSelectedKey] = useState(() => initialSelection(indexedItems, initialSource, initialLocator));
  const [sourceFilter, setSourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [copyDraft, setCopyDraft] = useState(null);
  const [operation, setOperation] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [discardAction, setDiscardAction] = useState("");
  const dialogRef = useRef(null);
  const searchRef = useRef(null);
  const closeConfirmRef = useRef(null);
  const saveShortcutRef = useRef(null);
  const openerRef = useRef(typeof window === "undefined" ? null : window.document.activeElement);

  useEffect(() => {
    const opener = openerRef.current;
    searchRef.current?.focus();
    return () => {
      if (opener?.isConnected && typeof opener.focus === "function") opener.focus();
    };
  }, []);

  const roots = { algorithm: library?.root, vscode: vsCodeLibrary?.root };
  const {
    batchMode, selection, batchResults, batchProgress, batchDeleteConfirm, setBatchDeleteConfirm,
    changeBatchMode, toggleSelection, runBatch, rememberPreview, replaceSelection,
  } = useTemplateBatch(byKey, roots, onUpdated, onToast);
  const busy = Boolean(operation || batchProgress);
  const lastSelected = useMemo(() => [...selection.keys()].at(-1), [selection]);
  const currentKey = batchMode ? lastSelected : selectedKey;
  const {
    selectedItem, document, drafts, currentFields, currentDirty, fieldsConflict, error, setError, loading,
    updateField, saveDraft, discardDraft, reloadDraft,
  } = useTemplateDrafts(currentKey, byKey);
  const unsavedItems = Object.values(drafts).map((draft) => draft.base);
  // A template removed outside the app must stay accessible until its draft is discarded.
  const missingItems = unsavedItems.filter((item) => !byKey.has(keyFor(item)));
  const items = missingItems.length ? [...indexedItems, ...missingItems] : indexedItems;
  const visibleItems = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase("zh-CN");
    return items.filter((item) => {
      if (sourceFilter !== "all" && item.source !== sourceFilter) return false;
      if (!normalizedSearch) return true;
      const haystack = item.source === "algorithm"
        ? `${item.title} ${item.filename} ${item.relativePath} ${item.language} ${item.summary || ""}`
        : `${item.name} ${item.fileName} ${(item.prefixes || []).join(" ")} ${(item.languages || []).join(" ")} ${(item.scopes || []).join(" ")} ${item.description || ""}`;
      return haystack.toLocaleLowerCase("zh-CN").includes(normalizedSearch);
    });
  }, [items, search, sourceFilter]);
  const allVisibleSelected = batchMode && visibleItems.length > 0 && visibleItems.every((item) => selection.has(keyFor(item)));
  const anyDirty = Boolean(copyDraft || unsavedItems.length);
  const reloading = discardAction === "reload";
  const closeWarningTitle = unsavedItems.length === 1
    ? `“${titleFor(unsavedItems[0])}”有未保存修改${copyDraft ? "，另有复制草稿" : ""}`
    : unsavedItems.length
      ? `${unsavedItems.length} 个模板有未保存修改${copyDraft ? "，另有复制草稿" : ""}`
      : `“${selectedItem ? titleFor(selectedItem) : "模板"}”的复制草稿尚未保存`;

  useEffect(() => {
    onUnsavedChangesChange?.(anyDirty, closeWarningTitle);
  }, [anyDirty, closeWarningTitle, onUnsavedChangesChange]);

  useEffect(() => () => {
    onUnsavedChangesChange?.(false, "");
  }, [onUnsavedChangesChange]);

  useEffect(() => {
    if (batchMode && document && !currentDirty && !loading && !batchDeleteConfirm) rememberPreview(document);
  }, [batchMode, document, currentDirty, loading, batchDeleteConfirm]);

  useEffect(() => {
    setConfirmDelete(false);
    setBatchDeleteConfirm(false);
  }, [currentKey]);

  useEffect(() => {
    if (batchMode) return;
    if (selectedItem && (sourceFilter === "all" || selectedItem.source === sourceFilter)) return;
    setSelectedKey(initialSelection(visibleItems, initialSource, initialLocator));
  }, [batchMode, selectedItem, visibleItems, sourceFilter, initialSource, initialLocator]);

  function applyResult(result, successMessage) {
    onUpdated?.(result);
    if (result.selected) setSelectedKey(keyFor(result.selected));
    const warning = result.refreshWarning || result.warning;
    if (warning) onToast?.("info", warning);
    else onToast?.("success", successMessage);
  }

  async function handleSave() {
    if (!document || busy || loading || !currentDirty || fieldsConflict || discardAction || copyDraft) return;
    setOperation("save");
    setError("");
    try {
      const result = await saveDraft();
      if (batchMode) replaceSelection(currentKey, { ...document, ...result.saved });
      applyResult(result, "模板已保存");
    } catch (saveError) {
      setError(saveError.message || "模板保存失败。");
    } finally {
      setOperation("");
    }
  }

  useEffect(() => {
    saveShortcutRef.current = handleSave;
  });

  useEffect(() => {
    if (discardAction) closeConfirmRef.current?.focus();
  }, [discardAction]);

  function beginCopy() {
    setCopyDraft(makeCopyDraft(document));
    setConfirmDelete(false);
    setError("");
  }

  function updateCopyField(name, value) {
    setCopyDraft((current) => ({ ...current, [name]: value }));
    setError("");
  }

  async function handleCopy() {
    if (!document || !copyDraft || busy || fieldsConflict) return;
    setOperation("copy");
    setError("");
    try {
      const targetRoot = document.source === "algorithm" ? roots.vscode : roots.algorithm;
      const result = await copyManagedTemplate({ ...locatorFor(document), targetRoot, input: templateInput(copyDraft) });
      applyResult(result, "模板副本已保存到另一来源，原模板仍保留");
      setCopyDraft(null);
    } catch (copyError) {
      setError(copyError.message || "模板复制失败。");
    } finally {
      setOperation("");
    }
  }

  async function handleDelete() {
    if (!document || busy || currentDirty || fieldsConflict) return;
    const index = visibleItems.findIndex((item) => keyFor(item) === currentKey);
    const next = visibleItems[index + 1] || visibleItems[index - 1];
    setOperation("delete");
    setError("");
    try {
      const result = await deleteManagedTemplate(locatorFor(document));
      discardDraft(currentKey);
      replaceSelection(currentKey, null);
      setConfirmDelete(false);
      setSelectedKey(next ? keyFor(next) : "");
      applyResult(result, `“${titleFor(document)}”已删除`);
    } catch (deleteError) {
      setError(deleteError.message || "模板删除失败。");
    } finally {
      setOperation("");
    }
  }

  function reloadSelected() {
    if (busy || loading) return;
    setBatchDeleteConfirm(false);
    setConfirmDelete(false);
    if (currentDirty || copyDraft) setDiscardAction("reload");
    else reloadDraft();
  }

  function handleCloseRequest() {
    if (busy) return;
    if (anyDirty) setDiscardAction("close");
    else onClose?.();
  }

  function confirmDiscard() {
    if (reloading) {
      setCopyDraft(null);
      setDiscardAction("");
      reloadDraft();
    } else onClose?.();
  }

  useEffect(() => {
    function handleKeys(event) {
      if (!dialogRef.current) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveShortcutRef.current?.();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (busy) return;
        if (discardAction) setDiscardAction("");
        else if (batchDeleteConfirm) setBatchDeleteConfirm(false);
        else if (confirmDelete) setConfirmDelete(false);
        else if (anyDirty) setDiscardAction("close");
        else if (batchMode) changeBatchMode(false);
        else if (!busy) onClose?.();
        return;
      }
      if (event.key !== "Tab") return;
      const focusRoot = discardAction
        ? dialogRef.current.querySelector(".template-manager__confirm--close")
        : dialogRef.current;
      const focusable = [...(focusRoot || dialogRef.current).querySelectorAll("button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex='-1'])")]
        .filter((element) => element.getAttribute("aria-hidden") !== "true");
      if (!focusable.length) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (window.document.activeElement === first || !dialogRef.current.contains(window.document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && window.document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.document.addEventListener("keydown", handleKeys);
    return () => window.document.removeEventListener("keydown", handleKeys);
  }, [anyDirty, batchDeleteConfirm, batchMode, busy, confirmDelete, discardAction, onClose]);

  const copyingToAlgorithm = copyDraft?.source === "vscode";

  return (
    <div
      className="template-manager-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleCloseRequest();
      }}
    >
      <section
        className="template-manager"
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-manager-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <header className="template-manager__header">
          <span className="template-manager__icon"><Copy size={21} /></span>
          <div>
            <span>模板库</span>
            <h2 id="template-manager-title">模板管理器</h2>
            <p>编辑或删除模板，也可以复制到另一来源，原模板会保留。</p>
          </div>
          <button type="button" onClick={handleCloseRequest} disabled={busy} aria-label="关闭模板管理器">
            <X size={20} />
          </button>
        </header>

        <div className="template-manager__layout">
          <aside className="template-manager__sidebar" aria-label="模板列表">
            <div className="template-manager__list-heading">
              <strong>模板列表</strong>
              <span>{visibleItems.length}</span>
            </div>
            <label className="template-manager__search">
              <Search size={16} aria-hidden="true" />
              <input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索名称、语言或路径" />
            </label>
            <label className="template-manager__filter">
              <span>来源</span>
              <select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)} disabled={busy || Boolean(copyDraft)}>
                <option value="all">全部来源</option>
                <option value="algorithm">算法源码</option>
                <option value="vscode">VS Code 模板</option>
              </select>
            </label>
            <div className={`template-manager__batch-tools ${batchMode ? "is-active" : ""}`}>
              {batchMode ? (
                <>
                  <button type="button" className="ghost-button" onClick={() => changeBatchMode(false)} disabled={busy || Boolean(copyDraft)}>退出批量处理</button>
                  <button type="button" className="ghost-button" onClick={() => toggleSelection(visibleItems, allVisibleSelected)} disabled={!visibleItems.length || busy || Boolean(copyDraft)}>
                    {allVisibleSelected ? "取消全选" : "全选当前结果"}
                  </button>
                  <span aria-live="polite">已选 {selection.size} 个</span>
                </>
              ) : (
                <button type="button" className="template-manager__batch-entry" onClick={() => changeBatchMode(true)} disabled={!visibleItems.length || busy || anyDirty || Boolean(copyDraft)}>
                  <Copy size={14} /> 批量处理
                </button>
              )}
            </div>
            {anyDirty ? <p className="template-manager__batch-hint">请先保存或取消当前编辑，再进行批量复制。</p> : null}
            <div className="template-manager__items" role="list" aria-label="可管理的模板">
              {visibleItems.map((item) => {
                const key = keyFor(item);
                const isBatchSelected = selection.has(key);
                return (
                  <div className={`template-manager__item-row ${batchMode ? "is-batch-mode" : ""}`} key={key} role="listitem">
                    <button
                      className={`template-manager__item ${batchMode ? (isBatchSelected ? "is-selected" : "") : (key === selectedKey ? "is-active" : "")}`}
                      type="button"
                      aria-current={!batchMode && key === selectedKey ? "true" : undefined}
                      aria-pressed={batchMode ? isBatchSelected : undefined}
                      onClick={() => batchMode ? toggleSelection([item], isBatchSelected) : setSelectedKey(key)}
                      disabled={busy || Boolean(copyDraft)}
                    >
                      {batchMode ? (
                        <span className="template-manager__item-check" aria-hidden="true">
                          {isBatchSelected ? <Check size={13} strokeWidth={3} /> : null}
                        </span>
                      ) : null}
                      {item.source === "algorithm" ? <CodeXml size={17} /> : <FileCode2 size={17} />}
                      <span>
                        <strong>{titleFor(item)}</strong>
                        <small>{item.source === "algorithm" ? "算法源码" : "VS Code 模板"} · {fileDescription(item)}</small>
                        {drafts[key] ? <em className="template-manager__unsaved-marker">有未保存修改</em> : null}
                        {batchResults[key] ? (
                          <em className={`template-manager__batch-result is-${batchResults[key].status}`} title={batchResults[key].message}>
                            {batchResults[key].label || (batchResults[key].status === "success"
                              ? "已复制"
                              : batchResults[key].status === "deleted"
                                ? "已删除"
                                : batchResults[key].status === "working"
                                  ? batchResults[key].action === "delete" ? "正在删除…" : "正在复制…"
                                  : batchResults[key].message)}
                          </em>
                        ) : null}
                      </span>
                    </button>
                  </div>
                );
              })}
              {!visibleItems.length ? (
                <div className="template-manager__empty-list">
                  <FolderOpen size={22} />
                  <strong>{items.length ? "没有匹配的模板" : "还没有可管理的模板"}</strong>
                  <span>{items.length ? "试试其他名称或来源。" : "连接模板目录后，模板会显示在这里。"}</span>
                </div>
              ) : null}
            </div>
          </aside>

          <div className="template-manager__editor">
            {batchMode ? (
            <section className="template-manager__batch-panel" aria-labelledby="template-manager-batch-title">
              <header className="template-manager__batch-panel-heading">
                <div>
                  <span>模板管理器</span>
                  <h3 id="template-manager-batch-title">批量处理</h3>
                  <p>点击左侧模板卡片进行选择，右侧显示最近一次选中的模板详情。</p>
                </div>
                <strong>{selection.size} 个已选</strong>
              </header>

              {batchProgress ? (
                <div className="template-manager__batch-progress" role="status">
                  <LoaderCircle size={17} className="is-spinning" />
                  {batchProgress.action === "delete" ? "正在删除" : "正在复制"} {batchProgress.current}（{batchProgress.completed}/{batchProgress.total}）
                </div>
              ) : null}

              {batchDeleteConfirm ? (
                <div className="template-manager__confirm template-manager__batch-delete-confirm" role="alertdialog" aria-label="确认批量删除模板">
                  <AlertTriangle size={18} />
                  <div>
                    <strong>确定删除选中的 {selection.size} 个模板吗？</strong>
                    <span>算法源码会移入系统回收站，VS Code 模板条目会从对应片段文件中移除。</span>
                  </div>
                  <button type="button" className="ghost-button" onClick={() => setBatchDeleteConfirm(false)} disabled={busy}>取消</button>
                  <button type="button" className="template-manager__danger-button" onClick={() => runBatch("delete")} disabled={busy || anyDirty || loading || fieldsConflict}>
                    {busy ? "正在删除" : "确认删除"}
                  </button>
                </div>
              ) : null}

              <footer className="template-manager__batch-actions">
                <p>复制会为每个模板创建另一来源的副本，原模板保留。</p>
                <div>
                  <button
                    type="button"
                    className="template-manager__delete-button"
                    onClick={() => setBatchDeleteConfirm(true)}
                    disabled={!selection.size || busy || loading || anyDirty || fieldsConflict || batchDeleteConfirm}
                  >
                    <Trash2 size={15} /> 删除所选
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => runBatch("copy")}
                    disabled={!selection.size || busy || loading || anyDirty || fieldsConflict || batchDeleteConfirm}
                  >
                    {batchProgress?.action === "copy" ? <LoaderCircle size={15} className="is-spinning" /> : <Copy size={15} />}
                    复制到另一来源
                  </button>
                </div>
              </footer>
            </section>
            ) : null}
            {selectedItem ? (
            <>
              <div className="template-manager__record-heading">
                <div>
                  <span className={`template-manager__source-tag ${selectedItem.source === "vscode" ? "is-vscode" : ""}`}>
                    {selectedItem.source === "algorithm" ? "算法源码" : "VS Code 模板"}
                  </span>
                  <h3>{titleFor(selectedItem)}</h3>
                  <code title={fileDescription(selectedItem)} data-i18n-preserve>{fileDescription(selectedItem)}</code>
                </div>
                <button type="button" className="template-manager__reload" onClick={reloadSelected} disabled={busy || loading} aria-label="重新载入模板">
                  <RefreshCw size={16} />
                </button>
              </div>

              {error ? (
                <div className="template-manager__error" role="alert"><AlertTriangle size={17} /> <span>{error}</span></div>
              ) : null}
              {loading ? (
                <div className="template-manager__loading"><LoaderCircle size={19} /> 正在读取模板…</div>
              ) : document ? (
                <>
                  {fieldsConflict ? (
                    <div className="template-manager__notice" role="status">
                      <AlertTriangle size={16} /> 模板在编辑期间被其他程序修改。保留的草稿尚未保存，请重新载入后再编辑。
                      <button type="button" className="ghost-button" onClick={reloadSelected}>重新载入</button>
                    </div>
                  ) : null}

                  {copyDraft ? (
                    <div className="template-manager__form template-manager__form--migration" inert={busy}>
                      <div className="template-manager__migration-heading">
                        <div>
                          <span>复制模板</span>
                          <h4>{copyingToAlgorithm ? "VS Code 模板 → 算法源码" : "算法源码 → VS Code 模板"}</h4>
                        </div>
                        <span className="template-manager__migration-step">保存副本到目标目录，源模板保留</span>
                      </div>
                      <div className="template-manager__destination">
                        <FolderOpen size={15} />
                        <span>目标位置</span>
                        <code data-i18n-preserve>{destinationFor(copyingToAlgorithm ? "algorithm" : "vscode", library, vsCodeLibrary)}</code>
                        {!copyingToAlgorithm ? <small>cf-compass.code-snippets</small> : null}
                      </div>

                      {copyingToAlgorithm ? (
                        <label className="template-manager__field">
                          <span>保存为文件</span>
                          <input value={copyDraft.filename} onChange={(event) => updateCopyField("filename", event.target.value)} maxLength={120} required />
                        </label>
                      ) : (
                        <div className="template-manager__fields-grid">
                          <label className="template-manager__field">
                            <span>模板名称</span>
                            <input value={copyDraft.name} onChange={(event) => updateCopyField("name", event.target.value)} maxLength={100} required />
                          </label>
                          <label className="template-manager__field">
                            <span>语言范围</span>
                            <input value={copyDraft.scope} onChange={(event) => updateCopyField("scope", event.target.value)} maxLength={400} placeholder="例如：cpp, python" />
                          </label>
                          <label className="template-manager__field template-manager__field--wide">
                            <span>触发词 <small>每行一个</small></span>
                            <textarea value={copyDraft.prefixes} onChange={(event) => updateCopyField("prefixes", event.target.value)} rows={2} maxLength={2000} required />
                          </label>
                          <label className="template-manager__field template-manager__field--wide">
                            <span>说明 <small>可选</small></span>
                            <input value={copyDraft.description} onChange={(event) => updateCopyField("description", event.target.value)} maxLength={500} />
                          </label>
                        </div>
                      )}

                      {copyingToAlgorithm ? (
                        <div className="template-manager__conversion-note">
                          <AlertTriangle size={16} /> VS Code 占位符会按默认值转换为普通源码。请检查下方预览并按需编辑。
                          {(document.conversionWarnings || []).length ? (
                            <ul>{document.conversionWarnings.map((warning, index) => <li key={`${warning}-${index}`}>{warning}</li>)}</ul>
                          ) : null}
                        </div>
                      ) : (
                        <p className="template-manager__conversion-note">
                          <AlertTriangle size={16} /> VS Code 模板会转义 <code>$</code> 与反斜杠，插入时显示源码原文，不会把其中内容当作 VS Code 占位符。
                        </p>
                      )}

                      <label className="template-manager__field template-manager__field--body">
                        <span>目标模板正文 <small>{copyingToAlgorithm ? "普通源码预览，可编辑" : "源码将按字面内容插入"}</small></span>
                        <TemplateCodeEditor
                          body={copyDraft.body}
                          languageIds={document.languageIds}
                          onChange={(value) => updateCopyField("body", value)}
                          rows={12}
                          label="目标模板正文"
                        />
                      </label>
                      <div className="template-manager__migration-actions">
                        <button type="button" className="ghost-button" onClick={() => { setCopyDraft(null); setError(""); }} disabled={busy}>取消复制</button>
                        <button type="button" className="primary-button" onClick={handleCopy} disabled={busy || fieldsConflict || !copyDraft.body.trim() || (copyingToAlgorithm ? !copyDraft.filename.trim() : !copyDraft.name.trim() || !splitPrefixes(copyDraft.prefixes).length)}>
                          {busy ? <LoaderCircle size={16} className="is-spinning" /> : <Copy size={16} />}
                          {busy ? "正在复制" : "保存副本"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="template-manager__form" inert={busy && operation !== "save"}>
                      {document.source === "algorithm" ? (
                        <>
                          <label className="template-manager__field">
                            <span>文件名</span>
                            <input value={document.filename} readOnly data-i18n-preserve />
                          </label>
                          <label className="template-manager__field template-manager__field--body">
                            <span>源码正文</span>
                            <TemplateCodeEditor
                              body={currentFields.body}
                              languageIds={document.languageIds}
                              onChange={(value) => updateField("body", value)}
                              rows={16}
                              label="源码正文"
                            />
                          </label>
                        </>
                      ) : (
                        <>
                          <div className="template-manager__fields-grid">
                            <label className="template-manager__field">
                              <span>模板名称</span>
                              <input value={currentFields.name} onChange={(event) => updateField("name", event.target.value)} maxLength={100} required />
                            </label>
                            <label className="template-manager__field">
                              <span>语言范围</span>
                              <input value={currentFields.scope} onChange={(event) => updateField("scope", event.target.value)} maxLength={400} placeholder="例如：cpp, python" />
                            </label>
                            <label className="template-manager__field template-manager__field--wide">
                              <span>触发词 <small>每行一个</small></span>
                              <textarea value={currentFields.prefixes} onChange={(event) => updateField("prefixes", event.target.value)} rows={2} maxLength={2000} />
                            </label>
                            <label className="template-manager__field template-manager__field--wide">
                              <span>说明 <small>可选</small></span>
                              <input value={currentFields.description} onChange={(event) => updateField("description", event.target.value)} maxLength={500} />
                            </label>
                          </div>
                          <label className="template-manager__field template-manager__field--body">
                            <span>模板正文 <small>支持 VS Code 占位符，如 $1 和 $0</small></span>
                            <TemplateCodeEditor
                              body={currentFields.body}
                              languageIds={document.languageIds}
                              onChange={(value) => updateField("body", value)}
                              rows={12}
                              label="模板正文"
                            />
                          </label>
                        </>
                      )}
                    </div>
                  )}

                  {!copyDraft ? (
                    <>
                      {confirmDelete ? (
                        <div className="template-manager__confirm" role="alertdialog" aria-label="确认删除模板">
                          <AlertTriangle size={18} />
                          <div><strong>确定删除“{titleFor(selectedItem)}”吗？</strong><span>此操作会从原目录中移除模板。</span></div>
                          <button type="button" className="ghost-button" onClick={() => setConfirmDelete(false)} disabled={busy}>取消</button>
                          <button type="button" className="template-manager__danger-button" onClick={handleDelete} disabled={busy || currentDirty || fieldsConflict}>{busy ? "正在删除" : "确认删除"}</button>
                        </div>
                      ) : null}
                      <footer className="template-manager__footer">
                        <span>{currentDirty ? "有未保存的编辑" : "修改只会保存到当前模板来源"}</span>
                        <div>
                          <button type="button" className="template-manager__delete-button" onClick={() => setConfirmDelete(true)} disabled={busy || loading || currentDirty || fieldsConflict}>
                            <Trash2 size={16} /> 删除
                          </button>
                          <button type="button" className="ghost-button" onClick={beginCopy} disabled={busy || loading || !document || currentDirty || fieldsConflict}>
                            <Copy size={16} /> 复制到{selectedItem.source === "algorithm" ? " VS Code 模板" : "算法源码"}
                          </button>
                          <button type="button" className="primary-button" onClick={handleSave} disabled={busy || loading || !document || !currentDirty || fieldsConflict} title="按 Ctrl+S 快速保存">
                            {operation === "save" ? <LoaderCircle size={16} className="is-spinning" /> : <Save size={16} />}
                            {operation === "save" ? "正在保存" : "保存修改"}
                          </button>
                        </div>
                      </footer>
                    </>
                  ) : null}
                </>
              ) : null}
            </>
            ) : (
            <div className="template-manager__no-selection">
              <FolderOpen size={34} />
              <h3>{batchMode ? "先从左侧选择模板" : items.length ? "选择一个模板" : "还没有可管理的模板"}</h3>
              <p>{batchMode ? "右侧会显示最近一次选中的模板详情。也可以用“全选当前结果”选择列表。" : items.length ? "从左侧列表打开模板，然后编辑、复制或删除。" : "先连接算法源码目录或 VS Code 模板目录。"}</p>
            </div>
            )}
          </div>
        </div>
        {discardAction ? (
          <div className="template-manager__close-overlay">
            <section
              className="template-manager__confirm template-manager__confirm--close"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="template-manager-close-warning"
            >
              <AlertTriangle size={20} />
              <div>
                <strong id="template-manager-close-warning">{reloading ? `“${titleFor(selectedItem)}”有未保存修改` : closeWarningTitle}</strong>
                <span>{reloading ? "重新载入会丢弃当前模板的未保存修改。" : "关闭管理器会丢弃未保存的模板内容。"}</span>
              </div>
              <button ref={closeConfirmRef} type="button" className="ghost-button" onClick={() => setDiscardAction("")}>继续编辑</button>
              <button type="button" className="template-manager__danger-button" onClick={confirmDiscard}>{reloading ? "丢弃并重新载入" : "关闭并丢弃"}</button>
            </section>
          </div>
        ) : null}
      </section>
    </div>
  );
}
