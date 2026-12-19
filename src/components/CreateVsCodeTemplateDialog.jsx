import { useEffect, useState } from "react";
import { CodeXml, Save, X } from "lucide-react";
import { createVsCodeTemplate } from "../lib/templates";

const EMPTY_DRAFT = {
  name: "",
  prefix: "",
  scope: "cpp",
  description: "",
  body: "",
};

export default function CreateVsCodeTemplateDialog({ root, onClose, onSaved, onToast }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, saving]);

  function updateDraft(key, value) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await createVsCodeTemplate({ ...draft, root });
      onSaved(result, draft);
    } catch (error) {
      onToast("error", error.message || "模板保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="template-summary-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        className="template-summary-dialog vscode-template-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vscode-template-dialog-title"
        onSubmit={handleSubmit}
      >
        <header className="template-summary-dialog__header">
          <span className="template-summary-dialog__icon"><CodeXml size={23} /></span>
          <div>
            <span>VS Code 模板</span>
            <h2 id="vscode-template-dialog-title">新建模板</h2>
            <p>保存后可在 VS Code 中输入触发词插入模板。</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="关闭新建模板窗口">
            <X size={20} />
          </button>
        </header>

        <div className="vscode-template-dialog__destination">
          <span>保存位置</span>
          <code data-i18n-preserve>{root}</code>
          <small>cf-compass.code-snippets</small>
        </div>

        <div className="vscode-template-dialog__fields">
          <label>
            <span>模板名称</span>
            <input
              value={draft.name}
              onChange={(event) => updateDraft("name", event.target.value)}
              maxLength={100}
              autoFocus
              required
              placeholder="例如：C++ 快速输入"
            />
          </label>
          <label>
            <span>触发词</span>
            <input
              value={draft.prefix}
              onChange={(event) => updateDraft("prefix", event.target.value)}
              maxLength={100}
              required
              placeholder="例如：cpp"
            />
          </label>
          <label>
            <span>语言范围 <small>可选，逗号分隔</small></span>
            <input
              value={draft.scope}
              onChange={(event) => updateDraft("scope", event.target.value)}
              maxLength={400}
              placeholder="例如：cpp, python"
            />
          </label>
          <label>
            <span>说明 <small>可选</small></span>
            <input
              value={draft.description}
              onChange={(event) => updateDraft("description", event.target.value)}
              maxLength={500}
              placeholder="简要说明模板用途"
            />
          </label>
          <label className="vscode-template-dialog__body">
            <span>模板正文 <small>支持 VS Code 占位符，如 $1 和 $0</small></span>
            <textarea
              value={draft.body}
              onChange={(event) => updateDraft("body", event.target.value)}
              maxLength={100000}
              required
              rows={12}
              placeholder={"#include <bits/stdc++.h>\nusing namespace std;\n\n$0"}
            />
          </label>
        </div>

        <footer className="template-summary-dialog__footer">
          <span className="vscode-template-dialog__footer-meta">
            <span>{draft.body.length}/100000</span>
            <span>保存到 VS Code 用户模板目录</span>
          </span>
          <div>
            <button type="button" className="ghost-button" onClick={onClose} disabled={saving}>
              <X size={15} /> 取消
            </button>
            <button type="submit" className="primary-button" disabled={saving}>
              <Save size={15} /> {saving ? "正在保存" : "保存模板"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
