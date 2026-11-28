/**
 * Grading endpoint wrappers (Grades feature).
 */

import { api } from "./client";

// ---------- University-wide settings (Step 1) ----------
export async function getGradingSettings() {
  const { data } = await api.get("/grading-settings");
  return data;
}

export async function updateGradingSettings({ scale, pass_mark }) {
  const { data } = await api.put("/grading-settings", { scale, pass_mark });
  return data;
}

/** Same rule as the backend: highest threshold reached wins, no rounding up. */
export function letterFor(percent, scale) {
  if (percent == null || !scale?.length) return null;
  const pct = Math.round(percent * 100) / 100;
  const sorted = [...scale].sort((a, b) => b.min_percent - a.min_percent);
  return sorted.find((e) => pct >= e.min_percent)?.letter ?? null;
}

/**
 * Client-side mirror of the backend scale rules (backend is still the judge).
 * Returns an error string, or null if the scale is valid.
 */
export function validateScale(rows) {
  if (rows.length < 2 || rows.length > 20) return "The scale needs between 2 and 20 letters.";
  if (rows.some((r) => !r.letter.trim())) return "Every row needs a letter.";
  if (rows.some((r) => r.min_percent === "" || isNaN(Number(r.min_percent))))
    return "Every row needs a starting percentage.";
  if (rows.some((r) => Number(r.min_percent) < 0 || Number(r.min_percent) > 100))
    return "Percentages must be between 0 and 100.";
  const letters = rows.map((r) => r.letter.trim().toUpperCase());
  if (new Set(letters).size !== letters.length) return "Each letter can appear only once.";
  const mins = rows.map((r) => Number(r.min_percent));
  if (new Set(mins).size !== mins.length) return "Two letters cannot start at the same percentage.";
  if (!mins.includes(0)) return "The lowest letter (e.g. F) must start at 0%.";
  return null;
}
