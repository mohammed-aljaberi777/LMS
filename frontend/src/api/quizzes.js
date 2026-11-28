/**
 * Quiz endpoint wrappers.
 */

import { api } from "./client";

// ---------- quizzes ----------
export async function listCourseQuizzes(courseId) {
  const { data } = await api.get(`/courses/${courseId}/quizzes`);
  return data;
}

export async function getQuiz(quizId) {
  const { data } = await api.get(`/quizzes/${quizId}`);
  return data;
}

export async function createQuiz(courseId, payload) {
  const { data } = await api.post(`/courses/${courseId}/quizzes`, payload);
  return data;
}

export async function updateQuiz(quizId, payload) {
  const { data } = await api.patch(`/quizzes/${quizId}`, payload);
  return data;
}

export async function deleteQuiz(quizId) {
  await api.delete(`/quizzes/${quizId}`);
}

// ---------- attempts ----------
export async function startQuiz(quizId) {
  const { data } = await api.post(`/quizzes/${quizId}/start`);
  return data;
}

export async function submitAttempt(attemptId, answers) {
  const { data } = await api.post(`/quiz-attempts/${attemptId}/submit`, { answers });
  return data;
}

export async function listMyAttempts(quizId) {
  const { data } = await api.get(`/quizzes/${quizId}/attempts/mine`);
  return data;
}

export async function listQuizAttempts(quizId) {
  const { data } = await api.get(`/quizzes/${quizId}/attempts`);
  return data;
}

export async function getAttempt(attemptId) {
  const { data } = await api.get(`/quiz-attempts/${attemptId}`);
  return data;
}

// ---------- helpers ----------
export function fmtPoints(n) {
  if (n == null) return "–";
  return Number.isInteger(n) ? String(n) : Number(n).toFixed(1);
}

export function scoreColor(score, max) {
  if (score == null || !max) return "default";
  const pct = (score / max) * 100;
  if (pct >= 85) return "success";
  if (pct >= 60) return "warning";
  return "error";
}
