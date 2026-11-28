/**
 * Assignment endpoint wrappers.
 */

import { api } from "./client";

export async function listMyAssignments() {
  const { data } = await api.get("/me/assignments");
  return data;
}

export async function listCourseAssignments(courseId) {
  const { data } = await api.get(`/courses/${courseId}/assignments`);
  return data;
}

export async function getAssignment(assignmentId) {
  const { data } = await api.get(`/assignments/${assignmentId}`);
  return data;
}

/**
 * Create an assignment (multipart, optional file).
 * payload: { courseId, title, dueDate (ISO string), instructions?, file?,
 *            maxPoints?, allowResubmission? }
 */
export async function createAssignment({
  courseId,
  title,
  dueDate,
  instructions,
  file,
  maxPoints = 100,
  allowResubmission = true,
}) {
  const formData = new FormData();
  formData.append("title", title);
  formData.append("due_date", dueDate);
  formData.append("max_points", String(maxPoints));
  formData.append("allow_resubmission", allowResubmission ? "true" : "false");
  if (instructions) formData.append("instructions", instructions);
  if (file) formData.append("file", file);
  const { data } = await api.post(
    `/courses/${courseId}/assignments`,
    formData,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function updateAssignment(assignmentId, payload) {
  const { data } = await api.patch(`/assignments/${assignmentId}`, payload);
  return data;
}

export async function deleteAssignment(assignmentId) {
  await api.delete(`/assignments/${assignmentId}`);
}

export async function downloadAssignmentAttachment(
  assignmentId,
  suggestedFilename = "assignment",
) {
  const response = await api.get(
    `/assignments/${assignmentId}/attachment/download`,
    { responseType: "blob" },
  );
  const blobUrl = URL.createObjectURL(response.data);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = suggestedFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}
