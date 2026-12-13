/**
 * Live session endpoint wrappers + status helpers.
 *
 * Status is computed on the client. We never store "live now" in the DB —
 * a session moves through Upcoming → Live → Ended automatically based on
 * the current clock.
 */

import { api } from "./client";

export async function listMyLiveSessions() {
  const { data } = await api.get("/me/live-sessions");
  return data;
}

export async function listCourseLiveSessions(courseId) {
  const { data } = await api.get(`/courses/${courseId}/live-sessions`);
  return data;
}

export async function getLiveSession(sessionId) {
  const { data } = await api.get(`/live-sessions/${sessionId}`);
  return data;
}

export async function createLiveSession(courseId, payload) {
  const { data } = await api.post(
    `/courses/${courseId}/live-sessions`,
    payload,
  );
  return data;
}

export async function updateLiveSession(sessionId, payload) {
  const { data } = await api.patch(`/live-sessions/${sessionId}`, payload);
  return data;
}

// Personal join info: { kind: "jaas", domain, room, jwt, ... } or { kind: "external", url }.
export async function getJoinInfo(sessionId) {
  const { data } = await api.get(`/live-sessions/${sessionId}/join`);
  return data;
}

// Teacher: automatic attendance (JaaS webhooks) + corrections.
export async function getAttendance(sessionId) {
  const { data } = await api.get(`/live-sessions/${sessionId}/attendance`);
  return data;
}
export async function setAttendance(sessionId, studentId, status, note = null) {
  const { data } = await api.put(`/live-sessions/${sessionId}/attendance/${studentId}`, { status, note });
  return data;
}

// Teacher: end the class for everyone (server refuses new joins) / undo it.
export async function endLiveSession(sessionId) {
  const { data } = await api.post(`/live-sessions/${sessionId}/end`);
  return data;
}
export async function reopenLiveSession(sessionId) {
  const { data } = await api.post(`/live-sessions/${sessionId}/reopen`);
  return data;
}

export async function regenerateSessionLink(sessionId) {
  const { data } = await api.post(`/live-sessions/${sessionId}/new-link`);
  return data;
}

export async function deleteLiveSession(sessionId) {
  await api.delete(`/live-sessions/${sessionId}`);
}

// ---------- client-side helpers ----------

export function sessionStatus(session, now = new Date()) {
  if (session.ended_at) return "ended"; // the teacher ended it early
  const start = new Date(session.start_time);
  const end = new Date(start.getTime() + session.duration_minutes * 60_000);
  if (now < start) return "upcoming";
  if (now < end) return "live";
  return "ended";
}

/** Students can click Join from 10 minutes before start until end. */
export function canJoinNow(session, now = new Date()) {
  if (session.ended_at) return false;
  const start = new Date(session.start_time);
  const end = new Date(start.getTime() + session.duration_minutes * 60_000);
  const earlyWindow = new Date(start.getTime() - 10 * 60_000);
  return now >= earlyWindow && now < end;
}

const PROVIDER_LABEL = {
  jaas: "LMS Classroom (JaaS)",
  jitsi: "Jitsi Meet",
  zoom: "Zoom",
  google_meet: "Google Meet",
  teams: "Microsoft Teams",
  other: "External link",
};

export function providerLabel(p) {
  return PROVIDER_LABEL[p] || "External link";
}
