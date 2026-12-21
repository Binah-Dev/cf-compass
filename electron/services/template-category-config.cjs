const TEMPLATE_CATEGORY_TONES = new Set([
  "violet", "blue", "orange", "cyan", "indigo", "amber", "rose", "sky",
  "green", "slate", "pink", "yellow", "muted",
]);

function normalizeCustomTemplateCategoryDescription(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function normalizeCustomTemplateCategoryInput(input) {
  const label = typeof input?.name === "string" ? input.name.trim() : "";
  const rawDescription = typeof input?.description === "string" ? input.description : "";
  if (!label || label.length > 40 || /[\u0000-\u001f]/.test(label)) {
    throw new Error("分类名称不能为空，且不能超过 40 个字符");
  }
  if (rawDescription.length > 120) {
    throw new Error("模板库简介不能超过 120 个字符");
  }
  return {
    label,
    description: normalizeCustomTemplateCategoryDescription(rawDescription),
  };
}

function normalizeCustomTemplateCategories(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((category) =>
      category &&
      typeof category.id === "string" && /^custom-[a-f\d-]{36}$/i.test(category.id) &&
      typeof category.label === "string" && category.label.trim() &&
      category.label.trim().length <= 40,
    )
    .slice(0, 50)
    .map((category) => ({
      id: category.id,
      label: category.label.trim(),
      description: normalizeCustomTemplateCategoryDescription(category.description),
      tone: TEMPLATE_CATEGORY_TONES.has(category.tone) ? category.tone : "sky",
      custom: true,
    }));
}

function updateCustomTemplateCategoryConfig(categories, categoryId, input) {
  const categoryExists = Array.isArray(categories) && categories.some((category) => category?.id === categoryId);
  if (!categoryExists) throw new Error("自定义模板库不存在");

  const { label, description } = normalizeCustomTemplateCategoryInput(input);
  return categories.map((category) => category.id === categoryId
    ? { ...category, label, description, custom: true }
    : category);
}

function deleteCustomTemplateCategoryConfig(categories, overrides, categoryId) {
  const categoryExists = Array.isArray(categories) && categories.some((category) => category?.id === categoryId);
  if (!categoryExists) throw new Error("自定义模板库不存在");

  return {
    customCategories: categories.filter((category) => category.id !== categoryId),
    overrides: Object.fromEntries(
      Object.entries(normalizeTemplateCategoryOverrides(overrides)).map(([relativePath, savedCategoryId]) => [
        relativePath,
        savedCategoryId === categoryId ? "unclassified" : savedCategoryId,
      ]),
    ),
  };
}

function normalizeTemplateCategoryOverrides(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([relativePath, categoryId]) => [
      relativePath,
      categoryId === "misc" ? "unclassified" : categoryId,
    ]),
  );
}

module.exports = {
  normalizeCustomTemplateCategories,
  normalizeCustomTemplateCategoryInput,
  updateCustomTemplateCategoryConfig,
  deleteCustomTemplateCategoryConfig,
  normalizeTemplateCategoryOverrides,
};
