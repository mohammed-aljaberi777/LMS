/**
 * Submission endpoint wrappers.
 */

import { api } from "./client";

export async function submitAssignment(assignmentId, file) {
  const formData = new FormData();
  formData.append("file", file);
  const { data } = await api.post(
    `/assignments/${assignmentId}/submit`,
    formData,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function listAssignmentSubmissions(assignmentId) {
  const { data } = await api.get(`/assignments/${assignmentId}/submissions`);
  return data;
}

/** Instructor grades a submission. payload: { grade: number, feedback?: string } */
export async function gradeSubmission(submissionId, { grade, feedback }) {
  const { data } = await api.patch(`/submissions/${submissionId}/grade`, {
    grade,
    feedback: feedback || null,
  });
  return data;
}

export async function getMySubmission(assignmentId) {
  const { data } = await api.get(
    `/assignments/${assignmentId}/submissions/mine`,
  );
  return data;
}

export async function downloadSubmission(submissionId, suggestedFilename = "submission") {
  const response = await api.get(`/submissions/${submissionId}/download`, {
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
