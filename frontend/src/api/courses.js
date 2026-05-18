/**
 * Course endpoint wrappers.
 * Components import these instead of using `api` directly.
 */

import { api } from "./client";

/**
 * List courses with optional search and category filter.
 * Both params are optional. Empty values are simply omitted from the query string.
 */
export async function listCourses({ search, category } = {}) {
  const params = {};
  if (search && search.trim()) params.search = search.trim();
  if (category && category.trim()) params.category = category.trim();
  const { data } = await api.get("/courses", { params });
  return data;
}

export async function getCourse(courseId) {
  const { data } = await api.get(`/courses/${courseId}`);
  return data;
}

/**
 * Create a course (multipart, optional thumbnail).
 * payload: { title, description, category?, thumbnail? }
 */
export async function createCourse({ title, description, category, thumbnail }) {
  const formData = new FormData();
  formData.append("title", title);
  formData.append("description", description);
  if (category) formData.append("category", category);
  if (thumbnail) formData.append("thumbnail", thumbnail);
  const { data } = await api.post("/courses", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
}

export async function updateCourse(courseId, payload) {
  const { data } = await api.patch(`/courses/${courseId}`, payload);
  return data;
}

export async function deleteCourse(courseId) {
  await api.delete(`/courses/${courseId}`);
}
