import { useEffect, useState } from "react";
import { FileCode2, Save, X } from "lucide-react";
import { createAlgorithmTemplate } from "../lib/templates";

const INITIAL_BODY = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    return 0;
}
`;

export default function CreateAlgorithmTemplateDialog({ root, onClose, onSaved, onToast }) {
  const [filename, setFilename] = useState("template.cpp");
  const [body, setBody] = useState(INITIAL_BODY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, saving]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await createAlgorithmTemplate({
        root,
        template: { filename: filename.trim(), body },
      });
      onSaved(result);
    } catch (error) {
      onToast?.("error", error.message || "算法源码模板保存失败");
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
        aria-labelledby="algorithm-template-dialog-title"
        onSubmit={handleSubmit}
      >
        <header className="template-summary-dialog__header">
          <span className="template-summary-dialog__icon"><FileCode2 size={23} /></span>
          <div>
            <span>算法源码</span>
            <h2 id="algorithm-template-dialog-title">新建模板</h2>
            <p>创建后会保存到当前算法模板目录。</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="关闭新建算法模板窗口">
            <X size={20} />
          </button>
        </header>

        <div className="vscode-template-dialog__destination">
          <span>保存位置</span>
          <code data-i18n-preserve>{root || "算法源码目录尚未设置"}</code>
          <small>源码文件会显示在算法模板分类中</small>
        </div>

        <div className="vscode-template-dialog__fields">
          <label>
            <span>文件名 <small>需包含扩展名</small></span>
            <input
              value={filename}
              onChange={(event) => setFilename(event.target.value)}
              maxLength={240}
              autoFocus
              required
              placeholder="例如：快速读入.cpp"
            />
          </label>
          <label className="vscode-template-dialog__body">
            <span>源码正文</span>
            <textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              maxLength={100000}
              required
              rows={14}
              spellCheck={false}
            />
          </label>
        </div>

        <footer className="template-summary-dialog__footer">
          <span className="vscode-template-dialog__footer-meta">
            <span>{body.length}/100000</span>
            <span>默认 C++ 竞赛基础模板</span>
          </span>
          <div>
            <button type="button" className="ghost-button" onClick={onClose} disabled={saving}>
              <X size={15} /> 取消
            </button>
            <button type="submit" className="primary-button" disabled={saving || !root}>
              <Save size={15} /> {saving ? "正在保存" : "保存模板"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
