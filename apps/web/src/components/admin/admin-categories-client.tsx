"use client";

import * as React from "react";
import {
  CheckCircle2,
  Edit3,
  FolderTree,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { validateCategoryForm } from "@/lib/admin";
import type {
  AdminCategoryFormErrors,
  AdminCategoryFormValues,
  AdminCategoryItem,
  AdminCategoryStatus,
} from "@/types/admin";

const EMPTY_FORM: AdminCategoryFormValues = {
  name: "",
  slug: "",
  description: "",
  status: "Active",
};

export function AdminCategoriesClient() {
  const {
    categories,
    categoryProductCounts,
    addCategory,
    updateCategory,
    deleteCategory,
  } = useAdmin();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [editingCategory, setEditingCategory] =
    React.useState<AdminCategoryItem | null>(null);
  const [isAdding, setIsAdding] = React.useState(false);
  const [formValues, setFormValues] =
    React.useState<AdminCategoryFormValues>(EMPTY_FORM);
  const [errors, setErrors] = React.useState<AdminCategoryFormErrors>({});
  const [pendingDelete, setPendingDelete] =
    React.useState<AdminCategoryItem | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const filteredCategories = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return categories;
    return categories.filter(
      (cat) =>
        cat.name.toLowerCase().includes(query) ||
        cat.slug.toLowerCase().includes(query) ||
        cat.description.toLowerCase().includes(query),
    );
  }, [categories, searchQuery]);

  const startAdd = () => {
    setIsAdding(true);
    setEditingCategory(null);
    setFormValues(EMPTY_FORM);
    setErrors({});
  };

  const startEdit = (cat: AdminCategoryItem) => {
    setEditingCategory(cat);
    setIsAdding(false);
    setFormValues({
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      status: cat.status,
    });
    setErrors({});
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationErrors = validateCategoryForm(
      formValues,
      categories,
      editingCategory?.id,
    );
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (editingCategory) {
      updateCategory(editingCategory.id, formValues);
      setFeedback(`Updated demo category "${formValues.name.trim()}".`);
      setEditingCategory(null);
    } else {
      const created = addCategory(formValues);
      setFeedback(`Added custom demo category "${created.name}".`);
      setIsAdding(false);
    }
    setFormValues(EMPTY_FORM);
    setErrors({});
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    const name = pendingDelete.name;
    deleteCategory(pendingDelete.id);
    setPendingDelete(null);
    setFeedback(`Deleted custom demo category "${name}".`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Taxonomy
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950">
            Marketplace Categories ({categories.length})
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Manage demo marketplace categories. Built-in catalog categories are
            protected from deletion to preserve product links.
          </p>
        </div>

        <button
          type="button"
          onClick={startAdd}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-zinc-950 px-5 text-xs font-medium text-white hover:bg-zinc-800 sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          Add Category
        </button>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-zinc-950 px-4 py-3 text-xs text-white">
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Delete Confirmation */}
      {pendingDelete && (
        <div
          role="alertdialog"
          aria-labelledby="delete-category-title"
          className="rounded-3xl border border-zinc-300 bg-zinc-100 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2
                id="delete-category-title"
                className="font-display text-base font-semibold text-zinc-950"
              >
                Delete category &ldquo;{pendingDelete.name}&rdquo;?
              </h2>
              <p className="mt-0.5 text-xs text-zinc-600">
                This removes the custom demo category from local browser state.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="rounded-full border border-zinc-300 bg-white px-4 py-1.5 text-xs font-medium text-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-full bg-zinc-950 px-4 py-1.5 text-xs font-medium text-white"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Form */}
      {(isAdding || editingCategory) && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-3xl border border-zinc-300 bg-white p-6 shadow-sm"
        >
          <h2 className="font-display text-lg font-semibold text-zinc-950">
            {editingCategory
              ? `Edit Category: ${editingCategory.name}`
              : "Add Demo Category"}
          </h2>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="cat-name"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Name *
              </label>
              <input
                id="cat-name"
                value={formValues.name}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setFormValues((prev) => ({
                    ...prev,
                    name: nextName,
                    slug:
                      editingCategory?.isBuiltIn || prev.slug
                        ? prev.slug
                        : nextName
                            .trim()
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, "-")
                            .replace(/^-+|-+$/g, ""),
                  }));
                  setErrors((prev) => ({ ...prev, name: undefined }));
                }}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.name && (
                <p className="mt-1 text-xs text-zinc-700">{errors.name}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="cat-slug"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Slug *
              </label>
              <input
                id="cat-slug"
                value={formValues.slug}
                disabled={Boolean(editingCategory?.isBuiltIn)}
                onChange={(e) => {
                  setFormValues((prev) => ({ ...prev, slug: e.target.value }));
                  setErrors((prev) => ({ ...prev, slug: undefined }));
                }}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-900 disabled:opacity-60 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.slug && (
                <p className="mt-1 text-xs text-zinc-700">{errors.slug}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="cat-status"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Status
              </label>
              <select
                id="cat-status"
                value={formValues.status}
                onChange={(e) =>
                  setFormValues((prev) => ({
                    ...prev,
                    status: e.target.value as AdminCategoryStatus,
                  }))
                }
                className="h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="cat-desc"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500"
              >
                Description *
              </label>
              <input
                id="cat-desc"
                value={formValues.description}
                onChange={(e) => {
                  setFormValues((prev) => ({
                    ...prev,
                    description: e.target.value,
                  }));
                  setErrors((prev) => ({ ...prev, description: undefined }));
                }}
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
              {errors.description && (
                <p className="mt-1 text-xs text-zinc-700">
                  {errors.description}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setIsAdding(false);
                setEditingCategory(null);
              }}
              className="rounded-full border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-zinc-950 px-5 py-2 text-xs font-medium text-white hover:bg-zinc-800"
            >
              {editingCategory ? "Save Category" : "Create Category"}
            </button>
          </div>
        </form>
      )}

      {/* Search */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search categories by name, slug, or description..."
            aria-label="Search categories"
            className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-10 pr-4 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Category Table */}
      {filteredCategories.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <FolderTree className="mx-auto h-10 w-10 text-zinc-400" />
          <p className="mt-3 font-display text-lg font-semibold text-zinc-950">
            No matching categories
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-3 py-3.5">Slug</th>
                  <th className="px-3 py-3.5">Products</th>
                  <th className="px-3 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filteredCategories.map((cat) => (
                  <tr key={cat.id} className="hover:bg-zinc-50/70">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-zinc-950">{cat.name}</p>
                        {cat.isBuiltIn && (
                          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                            Core
                          </span>
                        )}
                      </div>
                      <p className="max-w-md truncate text-xs text-zinc-500">
                        {cat.description}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs text-zinc-600">
                      {cat.slug}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs font-semibold text-zinc-950">
                      {categoryProductCounts[cat.slug] ?? 0}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          cat.status === "Active"
                            ? "bg-zinc-950 text-white"
                            : "bg-zinc-100 text-zinc-600"
                        }`}
                      >
                        {cat.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEdit(cat)}
                          className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-100"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                        {!cat.isBuiltIn && (
                          <button
                            type="button"
                            onClick={() => setPendingDelete(cat)}
                            className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
