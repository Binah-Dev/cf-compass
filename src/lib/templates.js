const EMPTY_LIBRARY = {
  root: "",
  exists: false,
  scannedAt: null,
  categories: [{ id: "unclassified", label: "待整理", tone: "muted" }],
  items: [],
  summary: { total: 0, classified: 0, manual: 0, summarized: 0, languages: 0 },
};

const EMPTY_VSCODE_SNIPPETS = {
  root: "",
  exists: false,
  snippets: [],
  fileCount: 0,
  total: 0,
  errors: [],
  truncated: false,
};

export async function loadTemplateLibrary() {
  if (!window.cfBridge?.getTemplateLibrary) return EMPTY_LIBRARY;
  return window.cfBridge.getTemplateLibrary();
}

export async function refreshTemplateLibrary() {
  if (!window.cfBridge?.refreshTemplateLibrary) return EMPTY_LIBRARY;
  return window.cfBridge.refreshTemplateLibrary();
}

export async function chooseTemplateLibraryFolder() {
  if (!window.cfBridge?.chooseTemplateLibraryFolder) return { canceled: true };
  return window.cfBridge.chooseTemplateLibraryFolder();
}

export async function loadVsCodeSnippetLibrary() {
  if (!window.cfBridge?.getVsCodeSnippetLibrary) return EMPTY_VSCODE_SNIPPETS;
  return window.cfBridge.getVsCodeSnippetLibrary();
}

export async function chooseVsCodeSnippetFolder() {
  if (!window.cfBridge?.chooseVsCodeSnippetFolder) return { canceled: true };
  return window.cfBridge.chooseVsCodeSnippetFolder();
}

export async function createVsCodeTemplate(input) {
  if (!window.cfBridge?.createVsCodeTemplate) {
    throw new Error("请在桌面版 CF Compass 中创建 VS Code 模板");
  }
  return window.cfBridge.createVsCodeTemplate(input);
}

export async function createAlgorithmTemplate(input) {
  if (!window.cfBridge?.createAlgorithmTemplate) {
    throw new Error("请在桌面版 CF Compass 中创建算法源码模板");
  }
  return window.cfBridge.createAlgorithmTemplate(input);
}

export async function createTemplateCategory(input) {
  if (!window.cfBridge?.createTemplateCategory) {
    throw new Error("请在桌面版 CF Compass 中创建自定义模板库");
  }
  return window.cfBridge.createTemplateCategory(input);
}

export async function updateTemplateCategory(categoryId, input) {
  if (!window.cfBridge?.updateTemplateCategory) {
    throw new Error("请在桌面版 CF Compass 中编辑自定义模板库");
  }
  return window.cfBridge.updateTemplateCategory(categoryId, input);
}

export async function deleteTemplateCategory(categoryId) {
  if (!window.cfBridge?.deleteTemplateCategory) {
    throw new Error("请在桌面版 CF Compass 中删除自定义模板库");
  }
  return window.cfBridge.deleteTemplateCategory(categoryId);
}

async function invokeTemplateManager(method, input) {
  const action = window.cfBridge?.[method];
  if (typeof action !== "function") {
    throw new Error("模板管理器需要桌面版 CF Compass");
  }
  try {
    return await action(input);
  } catch (error) {
    throw new Error(String(error.message || error).replace(/^Error invoking remote method '[^']+': Error: /, ""));
  }
}

export async function readManagedTemplate(input) {
  return invokeTemplateManager("readManagedTemplate", input);
}

export async function saveManagedTemplate(input) {
  return invokeTemplateManager("saveManagedTemplate", input);
}

export async function deleteManagedTemplate(input) {
  return invokeTemplateManager("deleteManagedTemplate", input);
}

export async function copyManagedTemplate(input) {
  return invokeTemplateManager("copyManagedTemplate", input);
}

export async function changeTemplateCategory(relativePath, categoryId, root) {
  if (!window.cfBridge?.setTemplateCategory) return EMPTY_LIBRARY;
  return window.cfBridge.setTemplateCategory(relativePath, categoryId, root);
}

export async function saveTemplateSummary(relativePath, summary, root) {
  if (!window.cfBridge?.setTemplateSummary) return EMPTY_LIBRARY;
  return window.cfBridge.setTemplateSummary(relativePath, summary, root);
}

export async function openTemplateFile(filePath) {
  if (!window.cfBridge?.openTemplateFile) {
    throw new Error("请在桌面版 CF Compass 中打开模板");
  }
  return window.cfBridge.openTemplateFile(filePath);
}

export function formatTemplateSize(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
