/**
 * Material endpoint wrappers.
 *
 * `downloadMaterial()` is the interesting one: protected files can't be
 * loaded via <a href=...> because a plain link doesn't send the
 * Authorization header. We fetch with axios (interceptor adds the JWT),
 * receive a Blob, and trigger a programmatic download.
 */

import { api } from "./client";

export async function listCourseMaterials(courseId) {
  const { data } = await api.get(`/courses/${courseId}/materials`);
  return data;
}

export async function uploadDocumentMaterial(courseId, { title, file }) {
  const formData = new FormData();
  formData.append("title", title);
  formData.append("file", file);
  const { data } = await api.post(
    `/courses/${courseId}/materials/file`,
    formData,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function addVideoMaterial(courseId, { title, video_url }) {
  const { data } = await api.post(`/courses/${courseId}/materials/video`, {
    title,
    video_url,
  });
  return data;
}

export async function deleteMaterial(materialId) {
  await api.delete(`/materials/${materialId}`);
}

/**
 * Download a document material file with auth. Triggers a browser save dialog.
 */
export async function downloadMaterial(materialId, suggestedFilename = "file") {
  const response = await api.get(`/materials/${materialId}/download`, {
    responseType: "blob",
  });
  const blobUrl = URL.createObjectURL(response.data);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = suggestedFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}
