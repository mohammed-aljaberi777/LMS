/**
 * Gradebook endpoint wrappers (per-course grading).
 */

import { api } from "./client";

export async function listMyGradebooks() {
  const { data } = await api.get("/me/gradebooks");
  return data;
}

export async function getGradebookConfig(courseId) {
  const { data } = await api.get(`/courses/${courseId}/gradebook/config`);
  return data;
}

export async function saveGradebookConfig(courseId, payload) {
  const { data } = await api.put(`/courses/${courseId}/gradebook/config`, payload);
  return data;
}

// ---------- Step 3: grade entry ----------
export async function getGradebook(courseId) {
  const { data } = await api.get(`/courses/${courseId}/gradebook`);
  return data;
}

export async function saveGrades(courseId, changes) {
  const { data } = await api.put(`/courses/${courseId}/gradebook/grades`, { changes });
  return data;
}

/** Parses a CSV on the server and returns a preview — nothing is saved. */
export async function importGradesPreview(courseId, file) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post(`/courses/${courseId}/gradebook/import`, form);
  return data;
}

// ---------- Step 5: review & publish ----------
export async function publishComponent(courseId, componentId, publish) {
  const { data } = await api.post(`/courses/${courseId}/gradebook/components/${componentId}/publish`, { publish });
  return data;
}

export async function setIncomplete(courseId, studentId, incomplete, reason = null) {
  const { data } = await api.patch(`/courses/${courseId}/gradebook/students/${studentId}/incomplete`, {
    incomplete,
    reason,
  });
  return data;
}

export async function getReview(courseId) {
  const { data } = await api.get(`/courses/${courseId}/gradebook/review`);
  return data;
}

export async function publishFinalGrades(courseId) {
  const { data } = await api.post(`/courses/${courseId}/gradebook/publish`, { confirm: true });
  return data;
}

// ---------- Step 6: student view ----------
export async function listMyGrades() {
  const { data } = await api.get("/me/grades");
  return data;
}

export async function getMyCourseGrades(courseId) {
  const { data } = await api.get(`/courses/${courseId}/gradebook/mine`);
  return data;
}

// ---------- Step 10: analytics ----------
export async function getAnalytics(courseId) {
  const { data } = await api.get(`/courses/${courseId}/gradebook/analytics`);
  return data;
}

// ---------- Step 7: admin corrections ----------
export async function listPublishedGradebooks() {
  const { data } = await api.get("/admin/gradebooks");
  return data;
}

export async function adminCorrectStudent(courseId, studentId, cells, reason) {
  const { data } = await api.patch(`/admin/gradebooks/${courseId}/students/${studentId}`, { cells, reason });
  return data;
}

export async function listRecentCorrections(limit = 50) {
  const { data } = await api.get("/admin/grade-corrections/log", { params: { limit } });
  return data;
}

/** Parse a typed mark: "" → empty, "EX" → excused, number → checked against max. */
export function parseMark(raw, maxScore) {
  const t = String(raw ?? "").trim();
  if (t === "") return { value: null, excused: false };
  if (["ex", "exc", "excused"].includes(t.toLowerCase())) return { value: null, excused: true };
  const n = Number(t.replace(",", "."));
  if (isNaN(n)) return { error: "Not a number (use EX for excused)" };
  if (n < 0 || n > maxScore) return { error: `Must be between 0 and ${maxScore}` };
  return { value: Math.round(n * 100) / 100, excused: false };
}

/**
 * Same maths as the backend (services/grading.py → compute_final), used for the
 * live preview while typing. The server result is still the official one.
 * cells[cid] = { value, excused }
 */
export function computeFinal(components, cells) {
  let counted = 0;
  let earned = 0;
  let graded = 0;
  let missing = 0;
  for (const c of components) {
    const cell = cells[c.id] || {};
    if (cell.excused) continue;
    counted += c.weight;
    if (cell.value == null) {
      missing += 1;
      continue;
    }
    earned += (cell.value / c.max_score) * c.weight;
    graded += c.weight;
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  const final = counted && !missing ? r2((earned / counted) * 100) : null;
  return {
    final_percent: final,
    current_percent: graded ? r2((earned / graded) * 100) : null,
    earned_points: counted ? r2((earned / counted) * 100) : 0,
    complete: final != null,
    missing_count: missing,
    all_excused: counted === 0,
  };
}

/** Turn any API error (string, 422 list, or object) into one readable sentence. */
export function apiError(err, fallback = "Something went wrong.") {
  const d = err?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d[0]?.msg) return d[0].msg.replace(/^Value error, /, "");
  return fallback;
}

export const GRADEBOOK_STATUS = {
  not_configured: { label: "Not set up", color: "default" },
  draft: { label: "Draft", color: "warning" },
  published: { label: "Published · Locked", color: "success" },
};
