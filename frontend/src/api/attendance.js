/** Attendance: register, QR check-in, my attendance, medical reports. */
import { api } from "./client";

// ---- student
export const getMyAttendance = async () => (await api.get("/me/attendance")).data;
export const getMyCourseAttendance = async (courseId) => (await api.get(`/me/attendance/${courseId}`)).data;
export const checkIn = async (sessionId, { token, code }) =>
  (await api.post(`/live-sessions/${sessionId}/checkin`, { token: token || null, code: code || null })).data;
export async function sendExcuse(sessionId, file, note) {
  const form = new FormData();
  form.append("file", file);
  if (note) form.append("note", note);
  return (await api.post(`/live-sessions/${sessionId}/excuse`, form, { headers: { "Content-Type": "multipart/form-data" } })).data;
}

// ---- teacher
export const getRegister = async (courseId) => (await api.get(`/courses/${courseId}/attendance`)).data;
export const setCell = async (sessionId, studentId, status, note = null) =>
  (await api.put(`/live-sessions/${sessionId}/attendance/${studentId}`, { status, note })).data;
export const markAllPresent = async (sessionId) => api.post(`/live-sessions/${sessionId}/attendance/all-present`);
export const openCheckin = async (sessionId) => (await api.post(`/live-sessions/${sessionId}/checkin/open`)).data;
export const getCheckin = async (sessionId) => (await api.get(`/live-sessions/${sessionId}/checkin`)).data;
export const closeCheckin = async (sessionId) => (await api.post(`/live-sessions/${sessionId}/checkin/close`)).data;
export const listExcuses = async (courseId) => (await api.get(`/courses/${courseId}/excuses`)).data;
export const reviewExcuse = async (id, approve, comment) => (await api.post(`/excuses/${id}/review`, { approve, comment })).data;

// The report file needs the login token → fetch it as a blob and open it.
export async function openExcuseFile(id) {
  const { data, headers } = await api.get(`/excuses/${id}/file`, { responseType: "blob" });
  const url = URL.createObjectURL(new Blob([data], { type: headers["content-type"] }));
  window.open(url, "_blank", "noopener");
}

// One look for every status, everywhere.
export const STATUS = {
  present: { label: "Present", short: "P", color: "success" },
  late: { label: "Late", short: "L", color: "warning" },
  partial: { label: "Partial", short: "½", color: "info" },
  absent: { label: "Absent", short: "A", color: "error" },
  excused: { label: "Excused", short: "E", color: "secondary" },
  not_recorded: { label: "Not recorded", short: "–", color: "default" },
  live: { label: "Now", short: "•", color: "primary" },
  upcoming: { label: "Upcoming", short: "", color: "default" },
};
export const STATE = {
  ok: { label: "OK", color: "success" },
  warning: { label: "Warning", color: "warning" },
  ng: { label: "NG — absence limit exceeded", color: "error" },
};
