import {
  ArrowLeft,
  Braces,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  CodeXml,
  ExternalLink,
  FileText,
  Files,
  FolderKanban,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Tags,
  Trash2,
  X,
} from "lucide-react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import PlanQueueButton from "./PlanQueueButton";
import {
  changeTemplateCategory,
  chooseTemplateLibraryFolder,
  chooseVsCodeSnippetFolder,
  formatTemplateSize,
  loadTemplateLibrary,
  loadVsCodeSnippetLibrary,
  deleteTemplateCategory,
  openTemplateFile,
  refreshTemplateLibrary,
  saveTemplateSummary,
} from "../lib/templates";
import {
  TEMPLATE_SUMMARY_MAX_LENGTH,
  optimizeTemplateSummaryFormat,
  parseTemplateSummary,
} from "../lib/template-summary-format";
import CreateVsCodeTemplateDialog from "./CreateVsCodeTemplateDialog";
import CreateAlgorithmTemplateDialog from "./CreateAlgorithmTemplateDialog";
import CreateTemplateCategoryDialog from "./CreateTemplateCategoryDialog";
import TemplateCategorySelect from "./TemplateCategorySelect";
import TemplateCodePreview from "./TemplateCodePreview";
import { useI18n } from "../i18n";
import "./vscode-template.css";

const TemplateManagerDialog = lazy(() => import("./TemplateManagerDialog"));

const CATEGORY_DESCRIPTIONS = {
  "dynamic-programming": "状态转移、背包、数位与区间 DP",
  graph: "最短路、连通性与图上遍历",
  tree: "树形 DP、直径、重心与树上结构",
  "data-structures": "线段树、树状数组与常用维护结构",
  "number-theory": "质数、约数、同余与数论工具",
  strings: "匹配、哈希、回文与字符串结构",
  search: "DFS、BFS、二分、回溯与递归",
  sorting: "排序、归并、逆序对与分治思想",
  greedy: "区间选择、局部最优与构造策略",
  basic: "枚举、模拟、前缀和、差分与双指针",
  geometry: "向量、叉积、凸包与平面计算",
  combinatorics: "排列组合、容斥与计数方法",
  "network-flow": "最大流、最小割、费用流与二分图匹配",
  polynomial: "FFT、NTT、卷积与形式幂级数",
  "linear-algebra": "矩阵、高斯消元、行列式与线性基",
  probability: "概率模型、期望 DP 与随机过程",
  "game-theory": "Nim、SG 函数与组合博弈",
  bitwise: "异或、位掩码、子集与按位技巧",
  constructive: "构造方案、规律组织与特殊输出",
  randomized: "随机增量、模拟退火与概率算法",
  offline: "莫队、CDQ、整体二分与离线询问",
  unclassified: "等待你确认归属的源码模板",
};
const CUSTOM_CATEGORY_DESCRIPTION_FALLBACK = "自定义分组，源码文件保留在原位置";

function TemplateSkeleton() {
  return (
    <div className="template-skeleton" role="status" aria-label="正在扫描模板库">
      {Array.from({ length: 6 }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}

function sourceLabel(source) {
  if (source === "manual") return "手动整理";
  if (source === "filename") return "文件名识别";
  if (source === "content") return "源码识别";
  return "等待整理";
}

function SummaryContent({ value }) {
  const parts = String(value || "").split(/(\$[^$\n]+\$)/g);
  return parts.map((part, index) => {
    if (!part) return null;
    if (part.startsWith("$") && part.endsWith("$")) {
      const math = part.slice(1, -1);
      try {
        return (
          <span
            className="template-summary-dialog__math"
            key={`${part}-${index}`}
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(math, {
                throwOnError: true,
                strict: false,
                trust: false,
                output: "html",
              }),
            }}
          />
        );
      } catch {
        return <code className="template-summary-dialog__math-error" key={`${part}-${index}`}>{part}</code>;
      }
    }
    return part;
  });
}

function SummaryReader({ value }) {
  const sections = useMemo(() => parseTemplateSummary(value), [value]);
  return (
    <article className="template-summary-dialog__reader" data-i18n-preserve>
      {sections.map((section, index) => (
        <section key={`${section.heading}-${index}`}>
          <h3>{section.heading}</h3>
          {section.kind === "code" ? (
            <pre><code>{section.content}</code></pre>
          ) : (
            <p><SummaryContent value={section.content} /></p>
          )}
        </section>
      ))}
    </article>
  );
}

export default function TemplateLibrary({ onToast, templatePlanItems = [], templateCompletions = {}, onAddToPlan, onUnsavedChangesChange }) {
  const { t } = useI18n();
  const [library, setLibrary] = useState(null);
  const [vsCodeLibrary, setVsCodeLibrary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [vsCodeLoading, setVsCodeLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [templateSource, setTemplateSource] = useState("algorithm");
  const [createAlgorithmTemplateOpen, setCreateAlgorithmTemplateOpen] = useState(false);
  const [createTemplateCategoryOpen, setCreateTemplateCategoryOpen] = useState(false);
  const [editingTemplateCategory, setEditingTemplateCategory] = useState(null);
  const [templateCategoryToDelete, setTemplateCategoryToDelete] = useState(null);
  const [deletingTemplateCategoryId, setDeletingTemplateCategoryId] = useState(null);
  const [createVsCodeTemplateOpen, setCreateVsCodeTemplateOpen] = useState(false);
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false);
  const [templateManagerSelection, setTemplateManagerSelection] = useState(null);
  const [managerUnsavedTitle, setManagerUnsavedTitle] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [language, setLanguage] = useState("all");
  const [changingId, setChangingId] = useState(null);
  const [summaryDialogId, setSummaryDialogId] = useState(null);
  const [summaryEditing, setSummaryEditing] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState("");
  const [summaryOriginalDraft, setSummaryOriginalDraft] = useState("");
  const [savingSummaryId, setSavingSummaryId] = useState(null);
  const [summaryOptimized, setSummaryOptimized] = useState(false);
  const deferredSearch = useDeferredValue(search.trim().toLocaleLowerCase("zh-CN"));
  const [renderBatch, setRenderBatch] = useState({ source: null, count: 60 });
  const libraryRef = useRef(library);
  const vsCodeLibraryRef = useRef(vsCodeLibrary);
  const templateSourceRef = useRef(templateSource);
  const algorithmRequestRef = useRef(0);
  const vsCodeRequestRef = useRef(0);
  libraryRef.current = library;
  vsCodeLibraryRef.current = vsCodeLibrary;
  templateSourceRef.current = templateSource;
  const reportManagerUnsavedChanges = useCallback((dirty, title) => {
    setManagerUnsavedTitle(dirty ? title || "有未保存修改" : "");
  }, []);
  const reviewByPath = useMemo(() => new Map(templatePlanItems.map((item) => [item.filePath, item])), [templatePlanItems]);
  const plannedTemplatePaths = new Set(templatePlanItems.filter((item) => item.status !== "done").map((item) => item.filePath));
  const reviewedCount = (library?.items || []).filter((item) => (templateCompletions[item.planKey] || 0) > 0).length;
  const pendingReviewCount = (library?.items || []).filter((item) => reviewByPath.get(item.filePath)?.status === "pending").length;

  function updateLibrary(nextLibrary) {
    algorithmRequestRef.current += 1;
    libraryRef.current = nextLibrary;
    setLibrary(nextLibrary);
  }

  function replaceLibrary(nextLibrary) {
    libraryRef.current = nextLibrary;
    setLibrary(nextLibrary);
  }

  function updateVsCodeLibrary(nextLibrary) {
    vsCodeRequestRef.current += 1;
    vsCodeLibraryRef.current = nextLibrary;
    setVsCodeLibrary(nextLibrary);
  }

  useEffect(() => {
    let alive = true;
    const requestId = ++algorithmRequestRef.current;
    loadTemplateLibrary()
      .then((result) => {
        if (alive && requestId === algorithmRequestRef.current) {
          libraryRef.current = result;
          setLibrary(result);
          algorithmRequestRef.current += 1;
        }
      })
      .catch((error) => onToast("error", error.message || "模板库扫描失败"))
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [onToast]);

  useEffect(() => {
    let alive = true;
    const requestId = ++vsCodeRequestRef.current;
    loadVsCodeSnippetLibrary()
      .then((result) => {
        if (alive && requestId === vsCodeRequestRef.current) {
          vsCodeLibraryRef.current = result;
          setVsCodeLibrary(result);
          vsCodeRequestRef.current += 1;
        }
      })
      .catch((error) => onToast("error", error.message || "VS Code 模板读取失败"))
      .finally(() => {
        if (alive) setVsCodeLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [onToast]);

  const categoryMap = useMemo(
    () => new Map((library?.categories || []).map((item) => [item.id, item])),
    [library?.categories],
  );
  const languages = useMemo(
    () => [...new Set((library?.items || []).map((item) => item.language))].sort(),
    [library?.items],
  );
  const vsCodeLanguages = useMemo(
    () => [...new Set((vsCodeLibrary?.snippets || []).flatMap((item) => item.languages))].sort(),
    [vsCodeLibrary?.snippets],
  );
  const languageOptions = templateSource === "algorithm" ? languages : vsCodeLanguages;
  const hasGlobalSnippets = templateSource === "vscode" && vsCodeLibrary?.snippets.some((item) => !item.languages.length);
  useEffect(() => {
    if (language === "all" || languageOptions.includes(language) || (language === "global" && hasGlobalSnippets)) return;
    setLanguage("all");
  }, [language, languageOptions, hasGlobalSnippets]);
  const categoryLibraries = useMemo(() => {
    const sourceItems = library?.items || [];
    return (library?.categories || []).map((category) => {
      const items = sourceItems.filter(
        (item) =>
          item.categoryId === category.id &&
          (language === "all" || item.language === language),
      );
      return { ...category, items };
    });
  }, [library?.categories, library?.items, language]);
  const visibleItems = useMemo(() => {
    const result = [];
    for (const item of library?.items || []) {
      if (categoryId !== "all" && item.categoryId !== categoryId) continue;
      if (language !== "all" && item.language !== language) continue;
      if (deferredSearch) {
        const haystack = `${item.title} ${item.filename} ${item.relativePath} ${
          categoryMap.get(item.categoryId)?.label || ""
        } ${item.language} ${item.summary || ""}`.toLocaleLowerCase("zh-CN");
        if (!haystack.includes(deferredSearch)) continue;
      }
      result.push(item);
    }
    return result;
  }, [library?.items, categoryId, language, deferredSearch, categoryMap]);
  const visibleVsCodeSnippets = useMemo(() => {
    const snippets = vsCodeLibrary?.snippets || [];
    return snippets.filter((snippet) => {
      if (language !== "all") {
        if (language === "global") {
          if (snippet.languages.length) return false;
        } else if (!snippet.languages.includes(language)) return false;
      }
      if (!deferredSearch) return true;
      const haystack = `${snippet.name} ${snippet.fileName} ${snippet.prefixes.join(" ")} ${snippet.languages.join(" ")} ${snippet.scopes.join(" ")} ${snippet.description} ${snippet.body}`
        .toLocaleLowerCase("zh-CN");
      return haystack.includes(deferredSearch);
    });
  }, [vsCodeLibrary?.snippets, language, deferredSearch]);
  const renderCount = renderBatch.source === visibleItems ? renderBatch.count : 60;
  const activeCategory = categoryId === "all" ? null : categoryMap.get(categoryId);
  const showCategoryLibraries = categoryId === "all" && !deferredSearch;
  const selectedSummaryItem = useMemo(
    () => (library?.items || []).find((item) => item.id === summaryDialogId) || null,
    [library?.items, summaryDialogId],
  );
  const summarySavedValue = selectedSummaryItem?.summary || "";
  const summaryDirty = summaryEditing && summaryDraft !== summarySavedValue;
  const hasUnsavedTemplateChanges = Boolean(managerUnsavedTitle || summaryDirty);
  const unsavedTemplateMessage = managerUnsavedTitle || (summaryDirty ? "题意有未保存修改" : "");

  useLayoutEffect(() => {
    onUnsavedChangesChange?.(hasUnsavedTemplateChanges, unsavedTemplateMessage);
  }, [hasUnsavedTemplateChanges, onUnsavedChangesChange, unsavedTemplateMessage]);

  useLayoutEffect(() => () => {
    onUnsavedChangesChange?.(false, "");
  }, [onUnsavedChangesChange]);

  const closeSummaryDialog = useCallback(({ confirmDiscard = true } = {}) => {
    if (savingSummaryId === selectedSummaryItem?.id) return;
    if (confirmDiscard && summaryDirty) {
      if (!window.confirm(t("题意有未保存修改，关闭会丢弃草稿。"))) return;
    }
    setSummaryDialogId(null);
    setSummaryEditing(false);
    setSummaryDraft("");
    setSummaryOptimized(false);
  }, [savingSummaryId, selectedSummaryItem?.id, summaryDirty, t]);

  useEffect(() => {
    if (!summaryDialogId) return undefined;
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeSummaryDialog();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeSummaryDialog, summaryDialogId]);

  async function handleRefresh() {
    const sourceAtStart = templateSource;
    setRefreshing(true);
    try {
      if (sourceAtStart === "algorithm") {
        const requestId = ++algorithmRequestRef.current;
        const rootAtStart = libraryRef.current?.root || null;
        const result = await refreshTemplateLibrary();
        if (
          requestId !== algorithmRequestRef.current ||
          templateSourceRef.current !== sourceAtStart ||
          (rootAtStart && libraryRef.current?.root !== rootAtStart) ||
          (rootAtStart && result.root !== rootAtStart)
        ) return;
        updateLibrary(result);
        onToast("success", `模板库已刷新，共发现 ${result.summary.total} 个源码模板`);
      } else {
        const requestId = ++vsCodeRequestRef.current;
        const rootAtStart = vsCodeLibraryRef.current?.root || null;
        const result = await loadVsCodeSnippetLibrary();
        if (
          requestId !== vsCodeRequestRef.current ||
          templateSourceRef.current !== sourceAtStart ||
          (rootAtStart && vsCodeLibraryRef.current?.root !== rootAtStart) ||
          (rootAtStart && result.root !== rootAtStart)
        ) return;
        updateVsCodeLibrary(result);
        onToast("success", "VS Code 模板已刷新");
      }
    } catch (error) {
      onToast("error", error.message || "模板库刷新失败");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleChooseFolder() {
    try {
      const result = await chooseTemplateLibraryFolder();
      if (result?.canceled) return;
      updateLibrary(result.library);
      setCategoryId("all");
      setLanguage("all");
      onToast("success", `已连接模板库：${result.library.root}`);
    } catch (error) {
      onToast("error", error.message || "无法连接该模板文件夹");
    }
  }

  async function handleChooseVsCodeFolder() {
    try {
      const result = await chooseVsCodeSnippetFolder();
      if (result?.canceled) return;
      updateVsCodeLibrary(result.library);
      setLanguage("all");
      onToast("success", "已连接 VS Code 模板目录");
    } catch (error) {
      onToast("error", error.message || "无法连接该 VS Code 模板目录");
    }
  }

  function handleTemplateSourceChange(nextSource) {
    setTemplateSource(nextSource);
    setSearch("");
    setLanguage("all");
    setCategoryId("all");
  }

  function handleVsCodeTemplateSaved(result) {
    if (result.library) updateVsCodeLibrary(result.library);
    setTemplateSource("vscode");
    setSearch("");
    setLanguage("all");
    setCreateVsCodeTemplateOpen(false);
    if (result.refreshWarning) onToast("info", result.refreshWarning);
    else onToast("success", "模板已保存到 cf-compass.code-snippets，可在 VS Code 中通过触发词使用");
  }

  function handleAlgorithmTemplateSaved(result) {
    if (result.library) updateLibrary(result.library);
    setTemplateSource("algorithm");
    setCategoryId("all");
    setLanguage("all");
    setSearch("");
    setCreateAlgorithmTemplateOpen(false);
    if (result.refreshWarning) onToast("info", result.refreshWarning);
    else onToast("success", "算法源码模板已保存到当前模板目录");
  }

  function handleTemplateCategorySaved(result, name, editing = false) {
    if (result?.root === libraryRef.current?.root) replaceLibrary(result);
    setTemplateSource("algorithm");
    setCreateTemplateCategoryOpen(false);
    setEditingTemplateCategory(null);
    if (editing) {
      onToast("success", `自定义模板库“${name}”已保存`);
      return;
    }
    setCategoryId("all");
    setLanguage("all");
    setSearch("");
    onToast("success", `已新建自定义模板库“${name}”，可通过模板卡片上的“归类”将源码加入其中`);
  }

  function openEditTemplateCategory(category) {
    setCreateTemplateCategoryOpen(false);
    setEditingTemplateCategory(category);
  }

  async function handleTemplateCategoryDelete() {
    if (!templateCategoryToDelete) return;
    const category = templateCategoryToDelete;
    setDeletingTemplateCategoryId(category.id);
    try {
      const result = await deleteTemplateCategory(category.id);
      if (result?.root === libraryRef.current?.root) replaceLibrary(result);
      setCategoryId((currentId) => currentId === category.id ? "all" : currentId);
      setTemplateCategoryToDelete(null);
      onToast("success", `已删除“${category.label}”，其中源码已转入“待整理”`);
    } catch (error) {
      onToast("error", error.message || "自定义模板库删除失败");
    } finally {
      setDeletingTemplateCategoryId(null);
    }
  }

  function openCreateTemplate() {
    if (templateSource === "algorithm") setCreateAlgorithmTemplateOpen(true);
    else setCreateVsCodeTemplateOpen(true);
  }

  function openTemplateManager(source, locator = null) {
    setTemplateManagerSelection({ source, locator });
    setTemplateManagerOpen(true);
  }

  function handleTemplateManagerUpdated(result) {
    if (result?.library) setLibrary(result.library);
    if (result?.vsCodeLibrary) setVsCodeLibrary(result.vsCodeLibrary);
    if (result?.selected?.source) {
      setTemplateSource(result.selected.source);
      setLanguage("all");
      setCategoryId("all");
      setSearch("");
      setTemplateManagerSelection({ source: result.selected.source, locator: result.selected });
    }
  }

  async function handleCategoryChange(item, nextCategoryId) {
    const rootAtStart = libraryRef.current?.root || "";
    const requestId = ++algorithmRequestRef.current;
    setChangingId(item.id);
    try {
      const result = await changeTemplateCategory(item.relativePath, nextCategoryId, rootAtStart);
      if (
        requestId !== algorithmRequestRef.current ||
        libraryRef.current?.root !== rootAtStart ||
        result?.root !== rootAtStart
      ) return;
      updateLibrary(result);
      onToast("success", `“${item.title}”已归入${categoryMap.get(nextCategoryId)?.label || "新分类"}`);
    } catch (error) {
      onToast("error", error.message || "分类保存失败");
    } finally {
      setChangingId(null);
    }
  }

  async function handleOpen(item) {
    try {
      await openTemplateFile(item.filePath);
      onToast("success", `已在 VS Code 中打开“${item.title}”`);
    } catch (error) {
      onToast("error", error.message || "无法打开模板文件");
    }
  }

  function openSummaryDialog(item) {
    setSummaryDialogId(item.id);
    setSummaryDraft(item.summary || "");
    setSummaryOriginalDraft(item.summary || "");
    setSummaryEditing(!item.summary);
    setSummaryOptimized(false);
  }

  function cancelSummaryEdit() {
    if (!selectedSummaryItem?.summary) {
      closeSummaryDialog({ confirmDiscard: false });
      return;
    }
    setSummaryDraft(selectedSummaryItem.summary);
    setSummaryEditing(false);
    setSummaryOptimized(false);
  }

  function handleSummaryOptimize() {
    if (!summaryOptimized) setSummaryOriginalDraft(summaryDraft || selectedSummaryItem?.summary || "");
    const optimized = optimizeTemplateSummaryFormat(summaryDraft || selectedSummaryItem?.summary);
    if (!optimized) {
      onToast("info", "先填写题目大意，再使用自动整理");
      setSummaryEditing(true);
      return;
    }
    setSummaryDraft(optimized);
    setSummaryEditing(true);
    setSummaryOptimized(true);
    onToast("success", "格式已整理，请确认内容后保存");
  }

  async function handleSummarySave(item) {
    if (!item || savingSummaryId === item.id) return;
    const rootAtStart = libraryRef.current?.root || "";
    setSavingSummaryId(item.id);
    const requestId = ++algorithmRequestRef.current;
    try {
      const normalizedDraft = summaryDraft.trim()
        ? optimizeTemplateSummaryFormat(summaryDraft)
        : "";
      const result = await saveTemplateSummary(item.relativePath, normalizedDraft, rootAtStart);
      if (
        requestId !== algorithmRequestRef.current ||
        libraryRef.current?.root !== rootAtStart ||
        result?.root !== rootAtStart
      ) return;
      updateLibrary(result);
      const savedItem = result.items.find((candidate) => candidate.id === item.id);
      setSummaryDraft(savedItem?.summary || "");
      setSummaryOriginalDraft(savedItem?.summary || "");
      setSummaryEditing(false);
      setSummaryOptimized(false);
      onToast(
        "success",
        normalizedDraft
          ? `“${item.title}”的题目大意已保存`
          : `“${item.title}”的题目大意已清空`,
      );
    } catch (error) {
      onToast("error", error.message || "题目大意保存失败");
    } finally {
      setSavingSummaryId(null);
    }
  }

  function renderTemplateCategoryCard(category) {
    const categoryDescription = category.custom
      ? category.description || CUSTOM_CATEGORY_DESCRIPTION_FALLBACK
      : CATEGORY_DESCRIPTIONS[category.id] || "本地算法源码模板";
    const preview = category.items.length
      ? category.items.slice(0, 3).map((item) => item.title).join(" · ")
      : "暂无模板，可通过卡片上的归类加入";
    const reviewed = category.items.filter(
      (item) => (templateCompletions[item.planKey] || 0) > 0,
    ).length;
    const categoryBody = (
      <span className="template-category-card__body">
        <strong>{category.label}</strong>
        <small>
          {category.custom && category.description
            ? <span data-i18n-preserve>{category.description}</span>
            : categoryDescription}
        </small>
        <span data-i18n-preserve>{preview}</span>
      </span>
    );
    const categoryCount = (
      <span className="template-category-card__count">
        <strong>{category.items.length}</strong>
        <small>个模板</small>
        <small>{reviewed} 已复习</small>
      </span>
    );

    if (category.custom) {
      return (
        <div
          className={`template-category-card template-category-card--${category.tone} template-category-card--managed ${category.items.length ? "" : "is-empty"}`}
          key={category.id}
        >
          <span className="template-category-card__icon template-category-card__managed-icon">
            <FolderKanban size={21} />
          </span>
          <button
            type="button"
            className="template-category-card__open"
            onClick={() => setCategoryId(category.id)}
            aria-label={`打开模板分类 ${category.label}`}
            data-template-category
          >
            {categoryBody}
            <ChevronRight size={18} className="template-category-card__arrow" />
          </button>
          {categoryCount}
          <div className="template-category-card__managed-actions">
            <button
              type="button"
              className="ghost-button template-category-card__manage-button"
              title={`编辑 ${category.label}`}
              aria-label={`编辑 ${category.label}`}
              onClick={() => openEditTemplateCategory(category)}
            >
              <Pencil size={14} /> 编辑
            </button>
            <button
              type="button"
              className="template-manager__delete-button template-category-card__manage-button"
              title={`删除 ${category.label}`}
              aria-label={`删除 ${category.label}`}
              onClick={() => setTemplateCategoryToDelete(category)}
            >
              <Trash2 size={14} /> 删除
            </button>
          </div>
        </div>
      );
    }

    return (
      <button
        type="button"
        className={`template-category-card template-category-card--${category.tone} ${category.items.length ? "" : "is-empty"}`}
        key={category.id}
        onClick={() => setCategoryId(category.id)}
        data-template-category
      >
        <span className="template-category-card__icon"><FolderKanban size={21} /></span>
        {categoryBody}
        {categoryCount}
        <ChevronRight size={18} className="template-category-card__arrow" />
      </button>
    );
  }

  return (
    <main className="feature-page template-library-page">
      <section
        className={`template-overview ${templateSource === "vscode" ? "template-overview--vscode" : ""}`}
        aria-label="模板库概览"
      >
        <div className="template-overview__intro">
          <span className="template-overview__mark"><CodeXml size={22} /></span>
          <div>
            <h2>{templateSource === "algorithm" ? "我的算法工具箱" : "VS Code 模板"}</h2>
            {templateSource === "algorithm" ? (
              <>
                <p>模板可加入待做，完成后同步记录复习进度，也可在 CF Compass 中直接编辑源码。</p>
                <div className="template-review-progress" aria-label="模板复习进度">
                  <span>已复习</span><strong>{reviewedCount} / {library?.items.length || 0}</strong>
                  <progress aria-label="模板复习完成比例" value={reviewedCount} max={library?.items.length || 1} />
                  <span>{pendingReviewCount} 待复习</span>
                </div>
              </>
            ) : (
              <p>此处显示已连接的 VS Code 片段目录。模板可在 CF Compass 中直接编辑，保存后仍可在 VS Code 中输入触发词使用。</p>
            )}
          </div>
        </div>
        <div className="template-overview__stats">
          {templateSource === "algorithm" ? (
            <>
              <div><Files size={16} /><span>模板总数<strong>{library?.summary.total || 0}</strong></span></div>
              <div><Tags size={16} /><span>已分类<strong>{library?.summary.classified || 0}</strong></span></div>
              <div><FileText size={16} /><span>已写大意<strong>{library?.summary.summarized || 0}</strong></span></div>
            </>
          ) : (
            <>
              <div><Files size={16} /><span>代码模板<strong>{vsCodeLibrary?.total || 0}</strong></span></div>
              <div><FileText size={16} /><span>模板文件<strong>{vsCodeLibrary?.fileCount || 0}</strong></span></div>
              <div><Tags size={16} /><span>覆盖语言<strong>{vsCodeLanguages.length}</strong></span></div>
            </>
          )}
        </div>
        <div className="template-overview__actions">
          <button
            type="button"
            className="primary-button template-refresh-button template-main-action"
            onClick={handleRefresh}
            disabled={refreshing || (templateSource === "vscode" && vsCodeLoading)}
          >
            <RefreshCw size={16} className={refreshing ? "is-spinning" : ""} />
            {refreshing ? "正在扫描" : "刷新模板"}
          </button>
          <button
            type="button"
            className="primary-button template-refresh-button template-main-action"
            onClick={() => openTemplateManager(templateSource)}
          >
            <Settings2 size={16} /> 管理模板
          </button>
          <button
            type="button"
            className="primary-button template-refresh-button template-main-action"
            onClick={openCreateTemplate}
            disabled={templateSource === "algorithm"
              ? loading || typeof window.cfBridge?.createAlgorithmTemplate !== "function"
              : vsCodeLoading || !vsCodeLibrary?.root || typeof window.cfBridge?.createVsCodeTemplate !== "function"}
          >
            <Plus size={16} /> 新建模板
          </button>
          {templateSource === "algorithm" ? (
            <button type="button" className="ghost-button" onClick={handleChooseFolder}>
              <FolderOpen size={16} /> 更改目录
            </button>
          ) : (
            <button type="button" className="ghost-button" onClick={handleChooseVsCodeFolder}>
              <FolderOpen size={16} /> {vsCodeLibrary?.exists ? "更改目录" : "选择目录"}
            </button>
          )}
        </div>
      </section>

      <section className="template-browser feature-card">
        <div className="template-browser__toolbar">
          <label className="template-search">
            <Search size={17} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={templateSource === "algorithm" ? "搜索名称、题目大意、路径或算法分类" : "搜索模板名称、触发词、语言或代码"}
              data-template-search
            />
            <kbd>Ctrl K</kbd>
          </label>
          <label className="template-language-filter">
            <span>语言</span>
            <select value={language} onChange={(event) => setLanguage(event.target.value)}>
              <option value="all">全部</option>
              {languageOptions.map((item) => <option key={item} value={item}>{item}</option>)}
              {hasGlobalSnippets ? (
                <option value="global">全局</option>
              ) : null}
            </select>
          </label>
          <span className="template-root" title={templateSource === "algorithm" ? library?.root || "" : vsCodeLibrary?.root || ""}>
            <FolderOpen size={15} /> {templateSource === "algorithm" ? library?.root || "未连接模板目录" : vsCodeLibrary?.root || "未连接 VS Code 目录"}
          </span>
        </div>
        {templateSource === "algorithm" && library?.truncated ? (
          <p className="template-vscode-notice">已扫描 2000 个源码模板，目录中可能还有未显示的文件。</p>
        ) : null}

        <div className="template-source-switch" role="tablist" aria-label="模板来源">
          <button
            type="button"
            role="tab"
            aria-selected={templateSource === "algorithm"}
            className={templateSource === "algorithm" ? "is-active" : ""}
            onClick={() => handleTemplateSourceChange("algorithm")}
          >
            <CodeXml size={23} />
            <span className="template-source-switch__content">
              <strong>算法源码</strong>
              <small>按算法分类查看和编辑源码模板</small>
            </span>
            <span className="template-source-switch__count">{library?.summary.total || 0}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={templateSource === "vscode"}
            className={templateSource === "vscode" ? "is-active" : ""}
            onClick={() => handleTemplateSourceChange("vscode")}
          >
            <Braces size={23} />
            <span className="template-source-switch__content">
              <strong>VS Code 模板</strong>
              <small>关联片段目录，输入触发词即可插入</small>
            </span>
            <span className="template-source-switch__count">{vsCodeLibrary?.total || 0}</span>
          </button>
        </div>
        <div className="template-browser__resultbar">
          <span>
            <strong>
              {templateSource === "algorithm"
                ? showCategoryLibraries ? categoryLibraries.length : visibleItems.length
                : visibleVsCodeSnippets.length}
            </strong>
            {templateSource === "algorithm"
              ? showCategoryLibraries ? " 个算法分类" : " 个匹配模板"
              : " 个匹配模板"}
          </span>
          <span>
            {templateSource === "algorithm"
              ? library?.scannedAt
                ? `最近扫描 ${new Date(library.scannedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`
                : "尚未扫描"
              : vsCodeLibrary?.exists
                ? <><strong>{vsCodeLibrary.fileCount}</strong> 个模板文件</>
                : "尚未连接 VS Code 目录"}
          </span>
        </div>

        {templateSource === "algorithm" ? (loading ? (
          <TemplateSkeleton />
        ) : !library?.exists ? (
          <div className="template-empty">
            <CircleAlert size={34} />
            <h3>还没有连接模板库</h3>
            <p>默认寻找桌面 OJ / Template Library，你也可以选择任意源码文件夹。</p>
            <button type="button" className="primary-button" onClick={handleChooseFolder}>
              <FolderOpen size={16} /> 选择模板文件夹
            </button>
          </div>
        ) : showCategoryLibraries && categoryLibraries.length ? (
          <div className="template-category-grid" aria-label="算法分类">
            {categoryLibraries.map(renderTemplateCategoryCard)}
            <button
              type="button"
              className="template-category-card template-category-card--sky template-category-card--create"
              onClick={() => setCreateTemplateCategoryOpen(true)}
              data-template-category-create
            >
              <span className="template-category-card__icon"><Plus size={21} /></span>
              <span className="template-category-card__body">
                <strong>新建自定义模板库</strong>
                <small>按你的习惯整理算法源码</small>
                <span>创建后可在模板卡片中选择此分类</span>
              </span>
              <ChevronRight size={18} className="template-category-card__arrow" />
            </button>
          </div>
        ) : activeCategory || visibleItems.length ? (
          <div className="template-level-two">
            <div className="template-level-two__header">
              <button type="button" onClick={() => setCategoryId("all")}>
                <ArrowLeft size={15} /> 返回分类列表
              </button>
              <div>
                <strong>{activeCategory?.label || (deferredSearch ? `搜索“${search.trim()}”` : "模板题目")}</strong>
                <span>{activeCategory
                  ? activeCategory.custom
                    ? activeCategory.description
                      ? <span data-i18n-preserve>{activeCategory.description}</span>
                      : CUSTOM_CATEGORY_DESCRIPTION_FALLBACK
                    : CATEGORY_DESCRIPTIONS[activeCategory.id]
                  : "跨算法分类搜索结果"}</span>
              </div>
              <span>{visibleItems.length} 个模板</span>
            </div>
            {visibleItems.length ? (
              <div className="template-grid">
            {visibleItems.slice(0, renderCount).map((item) => {
              const category = categoryMap.get(item.categoryId) || { label: "待整理", tone: "muted" };
              const completionCount = templateCompletions[item.planKey] || 0;
              const reviewStatus = reviewByPath.get(item.filePath)?.status || (completionCount ? "done" : undefined);
              return (
                <article
                  className={`template-card template-card--${category.tone}`}
                  key={item.id}
                  data-template-card
                  data-template-review={reviewStatus || "unplanned"}
                  data-template-completions={completionCount}
                >
                  <div className="template-card__topline">
                    <span className="template-card__category">{category.label}</span>
                    <span className="template-card__language">{item.language}</span>
                    <span className={`template-card__review ${reviewStatus === "done" ? "is-done" : ""}`}>{reviewStatus === "done" ? "已复习" : reviewStatus === "pending" ? "待复习" : "未复习"}</span>
                  </div>
                  <button type="button" className="template-card__title" onClick={() => handleOpen(item)}>
                    <span data-i18n-preserve>{item.title}</span>
                    <ExternalLink size={16} />
                  </button>
                  <p className="template-card__path" title={item.relativePath} data-i18n-preserve>{item.relativePath}</p>
                  <button
                    type="button"
                    className={`template-card__summary-button ${item.summary ? "has-content" : ""}`}
                    onClick={() => openSummaryDialog(item)}
                    aria-label={`${item.summary ? "查看" : "添加"} ${item.title} 的题目大意`}
                    data-template-summary-open
                  >
                    <span className="template-card__summary-button-icon"><FileText size={17} /></span>
                    <span>
                      <strong>{item.summary ? "查看题目大意" : "添加题目大意"}</strong>
                      <small>{item.summary ? "已记录，点击展开清晰阅读" : "补充题意、输入输出与适用场景"}</small>
                    </span>
                    <ChevronRight size={17} />
                  </button>
                  <div className="template-card__meta">
                    <span className="template-card__completion-count">{`完成 ${completionCount} 次`}</span>
                    <span className={item.source === "manual" ? "is-manual" : ""}>
                      {item.source === "manual" ? <CheckCircle2 size={14} /> : <Sparkles size={14} />}
                      {sourceLabel(item.source)}
                      {item.source !== "manual" && item.confidence ? ` ${item.confidence}%` : ""}
                    </span>
                    <span>{formatTemplateSize(item.size)}</span>
                  </div>
                  <div className="template-card__actions">
                    <TemplateCategorySelect
                      categories={library?.categories || []}
                      value={item.categoryId}
                      disabled={changingId === item.id}
                      ariaLabel={`修改 ${item.title} 的分类`}
                      onChange={(nextCategoryId) => handleCategoryChange(item, nextCategoryId)}
                    />
                    <PlanQueueButton planKey={item.filePath} label={item.title} plannedKeys={plannedTemplatePaths} onAddToPlan={onAddToPlan} completed={reviewStatus === "done"} />
                    <button
                      type="button"
                      onClick={() => openTemplateManager("algorithm", { relativePath: item.relativePath })}
                    >
                      <Pencil size={16} /> 编辑代码
                    </button>
                    <button type="button" onClick={() => handleOpen(item)}>
                      <CodeXml size={16} /> 打开
                    </button>
                  </div>
                </article>
              );
            })}
                {renderCount < visibleItems.length && <button type="button" className="template-load-more"
                  onClick={() => setRenderBatch({ source: visibleItems, count: renderCount + 60 })}>
                  加载更多模板
                </button>}
              </div>
            ) : (
              <div className="template-empty template-empty--compact">
                <FolderKanban size={30} />
                <h3>这个分类还没有模板</h3>
                <p>新建模板会保存到当前模板目录，或把源码放入目录后刷新。</p>
              </div>
            )}
          </div>
        ) : (
          <div className="template-empty template-empty--compact">
            <Search size={30} />
            <h3>没有匹配的模板</h3>
            <p>换一个关键词、语言或算法分类试试。</p>
          </div>
        )) : (
          <div className="template-vscode-results" role="tabpanel" aria-label="VS Code 模板">
            {vsCodeLoading ? (
              <TemplateSkeleton />
            ) : !vsCodeLibrary?.exists ? (
              <div className="template-empty">
                <CircleAlert size={34} />
                <h3>默认 VS Code 模板目录尚未创建</h3>
                <p>新建模板时会自动创建默认目录。你也可以连接已有的 VS Code 模板目录。</p>
                <button type="button" className="primary-button" onClick={handleChooseVsCodeFolder}>
                  <FolderOpen size={16} /> 选择 VS Code 目录
                </button>
              </div>
            ) : (
              <>
                {vsCodeLibrary.truncated ? (
                  <p className="template-vscode-notice">
                    目录较大，最多读取 500 个文件和总计 32 MB 的内容。
                  </p>
                ) : null}
                {vsCodeLibrary.errors.length ? (
                  <details className="template-vscode-errors">
                    <summary>部分模板文件未能读取 · {vsCodeLibrary.errors.length}</summary>
                    <ul>{vsCodeLibrary.errors.map((error) => <li key={error} data-i18n-preserve>{error}</li>)}</ul>
                  </details>
                ) : null}
                {vsCodeLibrary.total ? visibleVsCodeSnippets.length ? (
                  <div className="template-grid">
                    {visibleVsCodeSnippets.map((snippet) => (
                      <article className="template-card template-card--sky vscode-template-card" key={snippet.id}>
                        <div className="template-card__topline">
                          <span className="template-card__category">VS Code 模板</span>
                          <span className="template-card__language">
                            {snippet.languages.length ? snippet.languages.join(", ") : "全局"}
                          </span>
                        </div>
                        <h3 className="vscode-template-card__title" data-i18n-preserve>{snippet.name}</h3>
                        <p className="template-card__path" title={snippet.fileName} data-i18n-preserve>{snippet.fileName}</p>
                        <div className="vscode-template-card__fields">
                          <div className="vscode-template-card__field">
                            <span>触发词</span>
                            <div>
                              {snippet.prefixes.length ? snippet.prefixes.map((prefix) => (
                                <code key={prefix} data-i18n-preserve>{prefix}</code>
                              )) : <em className="vscode-template-card__empty-prefix">无触发词</em>}
                            </div>
                          </div>
                          {snippet.scopes.length ? (
                            <div className="vscode-template-card__field">
                              <span>语言范围</span>
                              <div>{snippet.scopes.map((scope) => <code key={scope} data-i18n-preserve>{scope}</code>)}</div>
                            </div>
                          ) : null}
                          {snippet.isFileTemplate ? <span className="template-card__review is-done">文件模板</span> : null}
                        </div>
                        {snippet.description ? (
                          <p className="vscode-template-card__description">
                            <strong>说明</strong> <span data-i18n-preserve>{snippet.description}</span>
                          </p>
                        ) : null}
                        <TemplateCodePreview body={snippet.body} languageIds={snippet.languageIds} />
                        <div className="vscode-template-card__actions">
                          <button
                            type="button"
                            className="ghost-button"
                            onClick={() => openTemplateManager("vscode", { fileName: snippet.fileName, name: snippet.name })}
                          >
                            <Pencil size={15} /> 编辑模板
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="template-empty template-empty--compact">
                    <Search size={30} />
                    <h3>没有匹配的模板</h3>
                    <p>换一个关键词或语言试试。</p>
                  </div>
                ) : (
                  <div className="template-empty template-empty--compact">
                    <CodeXml size={30} />
                    <h3>这个目录里还没有 VS Code 模板</h3>
                    <p>新建的模板会写入 cf-compass.code-snippets，并可在 VS Code 中通过触发词使用。</p>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>
      {templateManagerOpen ? (
        <Suspense fallback={null}>
          <TemplateManagerDialog
            library={library}
            vsCodeLibrary={vsCodeLibrary}
            initialSource={templateManagerSelection?.source || templateSource}
            initialLocator={templateManagerSelection?.locator || null}
            onClose={() => setTemplateManagerOpen(false)}
            onUpdated={handleTemplateManagerUpdated}
            onToast={onToast}
            onUnsavedChangesChange={reportManagerUnsavedChanges}
          />
        </Suspense>
      ) : null}
      {createVsCodeTemplateOpen ? (
        <CreateVsCodeTemplateDialog
          root={vsCodeLibrary?.root || ""}
          onClose={() => setCreateVsCodeTemplateOpen(false)}
          onSaved={handleVsCodeTemplateSaved}
          onToast={onToast}
        />
      ) : null}
      {createAlgorithmTemplateOpen ? (
        <CreateAlgorithmTemplateDialog
          root={library?.root || ""}
          onClose={() => setCreateAlgorithmTemplateOpen(false)}
          onSaved={handleAlgorithmTemplateSaved}
          onToast={onToast}
        />
      ) : null}
      {createTemplateCategoryOpen || editingTemplateCategory ? (
        <CreateTemplateCategoryDialog
          key={editingTemplateCategory ? `edit-${editingTemplateCategory.id}` : "create"}
          category={editingTemplateCategory}
          onClose={() => {
            setCreateTemplateCategoryOpen(false);
            setEditingTemplateCategory(null);
          }}
          onSaved={handleTemplateCategorySaved}
          onToast={onToast}
        />
      ) : null}
      {templateCategoryToDelete ? (
        <div
          className="template-summary-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingTemplateCategoryId) {
              setTemplateCategoryToDelete(null);
            }
          }}
        >
          <section
            className="template-summary-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="template-category-delete-title"
            aria-describedby="template-category-delete-description"
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !deletingTemplateCategoryId) {
                setTemplateCategoryToDelete(null);
              }
            }}
            style={{ width: "min(560px, 100%)", gridTemplateRows: "auto auto auto" }}
          >
            <header className="template-summary-dialog__header">
              <span className="template-summary-dialog__icon"><CircleAlert size={23} /></span>
              <div>
                <span>模板库分类</span>
                <h2 id="template-category-delete-title">删除自定义模板库</h2>
                <p>{templateCategoryToDelete.label}</p>
              </div>
              <button
                type="button"
                onClick={() => setTemplateCategoryToDelete(null)}
                disabled={Boolean(deletingTemplateCategoryId)}
                aria-label="关闭删除确认"
              >
                <X size={20} />
              </button>
            </header>
            <div
              className="template-category-dialog__note"
              id="template-category-delete-description"
              style={{ marginTop: 18, marginBottom: 18 }}
            >
              删除“{templateCategoryToDelete.label}”后，该分组中的源码会重新归入“待整理”。源码文件会保留在原位置，不会被删除或移动。
            </div>
            <footer className="template-summary-dialog__footer">
              <span>此操作会移除分类设置</span>
              <div>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => setTemplateCategoryToDelete(null)}
                  disabled={Boolean(deletingTemplateCategoryId)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="template-manager__delete-button"
                  onClick={handleTemplateCategoryDelete}
                  disabled={Boolean(deletingTemplateCategoryId)}
                  autoFocus
                >
                  <Trash2 size={15} />
                  {deletingTemplateCategoryId === templateCategoryToDelete.id ? "正在删除" : "确认删除"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      ) : null}
      {selectedSummaryItem ? (
        <div
          className="template-summary-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSummaryDialog();
          }}
        >
          <section
            className="template-summary-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="template-summary-title"
            onMouseDown={(event) => event.stopPropagation()}
            data-template-summary-dialog
          >
            <header className="template-summary-dialog__header">
              <span className="template-summary-dialog__icon"><FileText size={23} /></span>
              <div>
                <span>题目大意</span>
                <h2 id="template-summary-title" data-i18n-preserve>{selectedSummaryItem.title}</h2>
                <p data-i18n-preserve>{selectedSummaryItem.relativePath}</p>
              </div>
              <button
                type="button"
                onClick={() => closeSummaryDialog()}
                disabled={savingSummaryId === selectedSummaryItem.id}
                aria-label="关闭题目大意"
              >
                <X size={20} />
              </button>
            </header>

            <div className="template-summary-dialog__meta">
              <span>{categoryMap.get(selectedSummaryItem.categoryId)?.label || "待整理"}</span>
              <span>{selectedSummaryItem.language}</span>
              <span>{formatTemplateSize(selectedSummaryItem.size)}</span>
            </div>

            <div className="template-summary-dialog__body">
              {summaryEditing ? (
                <div className="template-summary-editor">
                  {summaryOptimized ? (
                    <div className="template-summary-editor__notice">
                      <Sparkles size={15} />已转换为统一章节与数学格式，请确认后保存
                    </div>
                  ) : null}
                  <textarea
                    value={summaryDraft}
                    maxLength={TEMPLATE_SUMMARY_MAX_LENGTH}
                    disabled={savingSummaryId === selectedSummaryItem.id}
                    autoFocus
                    placeholder="清楚记录题目要求、输入输出、关键约束，以及这份模板适合解决什么问题……"
                    onChange={(event) => {
                      setSummaryDraft(event.target.value);
                      setSummaryOptimized(false);
                    }}
                    onKeyDown={(event) => {
                      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                        event.preventDefault();
                        handleSummarySave(selectedSummaryItem);
                      }
                    }}
                    data-template-summary-input
                  />
                </div>
              ) : (
                <SummaryReader value={selectedSummaryItem.summary} />
              )}
            </div>

            <footer className="template-summary-dialog__footer">
              <span>{summaryEditing ? `${summaryDraft.length}/${TEMPLATE_SUMMARY_MAX_LENGTH} · Ctrl + Enter 保存` : "统一题意阅读模式"}</span>
              <div>
                {summaryEditing ? (
                  <>
                    <button type="button" className="ghost-button template-summary-optimize" onClick={handleSummaryOptimize} disabled={savingSummaryId === selectedSummaryItem.id}>
                      <Sparkles size={15} /> 自动整理
                    </button>
                    {summaryOptimized && summaryOriginalDraft !== summaryDraft ? (
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => {
                          setSummaryDraft(summaryOriginalDraft);
                          setSummaryOptimized(false);
                        }}
                        disabled={savingSummaryId === selectedSummaryItem.id}
                      >
                        恢复原文
                      </button>
                    ) : null}
                    <button type="button" className="ghost-button" onClick={cancelSummaryEdit} disabled={savingSummaryId === selectedSummaryItem.id}>
                      <X size={15} /> 取消
                    </button>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => handleSummarySave(selectedSummaryItem)}
                      disabled={savingSummaryId === selectedSummaryItem.id}
                      data-template-summary-save
                    >
                      <Save size={15} /> {savingSummaryId === selectedSummaryItem.id ? "保存中" : "保存题意"}
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="ghost-button" onClick={() => handleOpen(selectedSummaryItem)}>
                      <CodeXml size={15} /> 打开代码
                    </button>
                    <button type="button" className="ghost-button template-summary-optimize" onClick={handleSummaryOptimize}>
                      <Sparkles size={15} /> 自动整理
                    </button>
                    <button type="button" className="primary-button" onClick={() => setSummaryEditing(true)}>
                      <Pencil size={15} /> 编辑题意
                    </button>
                  </>
                )}
              </div>
            </footer>
          </section>
        </div>
      ) : null}
    </main>
  );
}
