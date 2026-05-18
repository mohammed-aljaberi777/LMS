/**
 * Category endpoint wrappers.
 */

import { api } from "./client";

export async function listCategories() {
  const { data } = await api.get("/categories");
  return data;
}

export async function createCategory(name) {
  const { data } = await api.post("/categories", { name });
  return data;
}

export async function renameCategory(id, name) {
  const { data } = await api.patch(`/categories/${id}`, { name });
  return data;
}

export async function deleteCategory(id) {
  await api.delete(`/categories/${id}`);
}
