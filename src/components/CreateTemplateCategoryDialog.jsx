import { useEffect, useState } from "react";
import { FolderKanban, X } from "lucide-react";
import { createTemplateCategory, updateTemplateCategory } from "../lib/templates";

export default function CreateTemplateCategoryDialog({ category, onClose, onSaved, onToast }) {
  const [name, setName] = useState(category?.label || "");
  const [description, setDescription] = useState(category?.description || "");
  const [saving, setSaving] = useState(false);
  const editing = Boolean(category);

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
      const input = {
        name: name.trim(),
        description: description.trim(),
      };
      const library = editing
        ? await updateTemplateCategory(category.id, input)
        : await createTemplateCategory(input);
      onSaved(library, input.name, editing);
    } catch (error) {
      onToast?.("error", error.message || `自定义模板库${editing ? "保存" : "创建"}失败`);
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
        className="template-summary-dialog vscode-template-dialog template-category-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-category-dialog-title"
        onSubmit={handleSubmit}
      >
        <header className="template-summary-dialog__header">
          <span className="template-summary-dialog__icon"><FolderKanban size={23} /></span>
          <div>
            <span>算法模板分类</span>
            <h2 id="template-category-dialog-title">{editing ? "编辑自定义模板库" : "新建自定义模板库"}</h2>
            <p>{editing ? "修改模板库名称与简介，分类中的源码归属会保留。" : "创建一个自己的模板分组，之后可在模板卡片中调整归类。"}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label={`关闭${editing ? "编辑" : "新建"}自定义模板库窗口`}>
            <X size={20} />
          </button>
        </header>

        <div className="vscode-template-dialog__fields">
          <label>
            <span>模板库名称</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              autoFocus
              required
              placeholder="例如：比赛常用片段"
            />
          </label>
          <label>
            <span>模板库简介 <small>可选，最多 120 字</small></span>
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={120}
              placeholder="例如：存放常用图论与数据结构模板"
            />
          </label>
        </div>

        <p className="template-category-dialog__note">
          这是 CF Compass 中的分类分组，会保存在当前模板目录的设置里。{editing ? "编辑不会移动源码。" : "它不会创建磁盘文件夹，也不会移动源码。"}
        </p>

        <footer className="template-summary-dialog__footer">
          <span>名称 {name.length}/40 · 简介 {description.length}/120</span>
          <div>
            <button type="button" className="ghost-button" onClick={onClose} disabled={saving}>
              <X size={15} /> 取消
            </button>
            <button type="submit" className="primary-button" disabled={saving || !name.trim()}>
              <FolderKanban size={15} /> {saving ? "正在保存" : editing ? "保存修改" : "创建分类"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}
