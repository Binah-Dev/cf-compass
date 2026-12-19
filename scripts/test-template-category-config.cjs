const test = require("node:test");
const assert = require("node:assert/strict");
const {
  deleteCustomTemplateCategoryConfig,
  normalizeCustomTemplateCategories,
  normalizeCustomTemplateCategoryInput,
  normalizeTemplateCategoryOverrides,
  updateCustomTemplateCategoryConfig,
} = require("../electron/services/template-category-config.cjs");

const existingCategories = [
  {
    id: "custom-123e4567-e89b-12d3-a456-426614174000",
    label: "Graph Kit",
    description: "Short description",
    tone: "violet",
    custom: true,
  },
  {
    id: "custom-123e4567-e89b-12d3-a456-426614174001",
    label: "Math Kit",
    description: "",
    tone: "sky",
    custom: true,
  },
];

test("category creation trims names and normalizes optional descriptions", () => {
  assert.deepEqual(
    normalizeCustomTemplateCategoryInput({
      name: "  Contest Kit  ",
      description: "  Graph tools\n\tand common structures  ",
    }),
    {
      label: "Contest Kit",
      description: "Graph tools and common structures",
    },
  );
});

test("category creation rejects invalid names and descriptions over 120 characters", () => {
  assert.throws(
    () => normalizeCustomTemplateCategoryInput({ name: "\u0001" }),
    /分类名称不能为空/,
  );
  assert.throws(
    () => normalizeCustomTemplateCategoryInput({ name: "Valid", description: "x".repeat(121) }),
    /模板库简介不能超过 120 个字符/,
  );
});

test("custom category normalization keeps descriptions and supports older records", () => {
  assert.deepEqual(
    normalizeCustomTemplateCategories([
      {
        id: "custom-123e4567-e89b-12d3-a456-426614174000",
        label: "  My Library ",
        description: "A short introduction",
        tone: "violet",
      },
      {
        id: "custom-123e4567-e89b-12d3-a456-426614174001",
        label: "Legacy Library",
      },
      { id: "invalid", label: "Ignored" },
    ]),
    [
      {
        id: "custom-123e4567-e89b-12d3-a456-426614174000",
        label: "My Library",
        description: "A short introduction",
        tone: "violet",
        custom: true,
      },
      {
        id: "custom-123e4567-e89b-12d3-a456-426614174001",
        label: "Legacy Library",
        description: "",
        tone: "sky",
        custom: true,
      },
    ],
  );
});

test("legacy misc overrides migrate to unclassified without mutating the saved object", () => {
  const savedOverrides = {
    "old.cpp": "misc",
    "current.cpp": "graph",
  };

  assert.deepEqual(normalizeTemplateCategoryOverrides(savedOverrides), {
    "old.cpp": "unclassified",
    "current.cpp": "graph",
  });
  assert.equal(savedOverrides["old.cpp"], "misc");
  assert.deepEqual(normalizeTemplateCategoryOverrides(null), {});
});

test("custom category updates preserve its id and tone while saving the edited name and description", () => {
  assert.deepEqual(
    updateCustomTemplateCategoryConfig(existingCategories, existingCategories[0].id, {
      name: "  Graph Basics  ",
      description: "  Shortest paths\n and traversals  ",
    }),
    [
      {
        id: existingCategories[0].id,
        label: "Graph Basics",
        description: "Shortest paths and traversals",
        tone: "violet",
        custom: true,
      },
      existingCategories[1],
    ],
  );
  assert.equal(existingCategories[0].label, "Graph Kit");
});

test("custom category updates reject unknown categories and descriptions over the limit", () => {
  assert.throws(
    () => updateCustomTemplateCategoryConfig(existingCategories, "graph", { name: "Graph", description: "" }),
    /自定义模板库不存在/,
  );
  assert.throws(
    () => updateCustomTemplateCategoryConfig(existingCategories, existingCategories[0].id, {
      name: "Graph",
      description: "x".repeat(121),
    }),
    /模板库简介不能超过 120 个字符/,
  );
});

test("deleting a custom category keeps files unclassified and preserves unrelated overrides", () => {
  const categoryId = existingCategories[0].id;
  const overrides = {
    "graph.cpp": categoryId,
    "graph.hpp": categoryId,
    "number-theory.cpp": existingCategories[1].id,
    "old.cpp": "misc",
  };

  const result = deleteCustomTemplateCategoryConfig(existingCategories, overrides, categoryId);

  assert.deepEqual(result, {
    customCategories: [existingCategories[1]],
    overrides: {
      "graph.cpp": "unclassified",
      "graph.hpp": "unclassified",
      "number-theory.cpp": existingCategories[1].id,
      "old.cpp": "unclassified",
    },
  });
  assert.deepEqual(overrides, {
    "graph.cpp": categoryId,
    "graph.hpp": categoryId,
    "number-theory.cpp": existingCategories[1].id,
    "old.cpp": "misc",
  });
});

test("deleting an unknown or built-in category is rejected", () => {
  assert.throws(
    () => deleteCustomTemplateCategoryConfig(existingCategories, {}, "dynamic-programming"),
    /自定义模板库不存在/,
  );
});
