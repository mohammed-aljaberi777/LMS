/**
 * Project endpoint wrappers + small display helpers.
 */

import { api } from "./client";

// ---------- A1: projects ----------
export async function listCourseProjects(courseId) {
  const { data } = await api.get(`/courses/${courseId}/projects`);
  return data;
}

export async function getProject(projectId) {
  const { data } = await api.get(`/projects/${projectId}`);
  return data;
}

export async function createProject(courseId, payload) {
  const { data } = await api.post(`/courses/${courseId}/projects`, payload);
  return data;
}

export async function updateProject(projectId, payload) {
  const { data } = await api.patch(`/projects/${projectId}`, payload);
  return data;
}

export async function deleteProject(projectId) {
  await api.delete(`/projects/${projectId}`);
}

// ---------- A2: teams ----------
export async function getTeams(projectId) {
  const { data } = await api.get(`/projects/${projectId}/teams`);
  return data;
}
export async function createTeam(projectId, name) {
  const { data } = await api.post(`/projects/${projectId}/teams`, { name });
  return data;
}
export async function joinTeam(projectId, inviteCode) {
  const { data } = await api.post(`/projects/${projectId}/teams/join`, { invite_code: inviteCode });
  return data;
}
export async function leaveTeam(teamId) {
  const { data } = await api.post(`/project-teams/${teamId}/leave`);
  return data;
}
export async function renameTeam(teamId, name) {
  const { data } = await api.patch(`/project-teams/${teamId}`, { name });
  return data;
}
export async function newInviteCode(teamId) {
  const { data } = await api.post(`/project-teams/${teamId}/new-code`);
  return data;
}
export async function teacherCreateTeam(projectId, name, memberIds = []) {
  const { data } = await api.post(`/projects/${projectId}/teams/manage`, { name, member_ids: memberIds });
  return data;
}
export async function moveStudent(projectId, studentId, teamId, allowOverMax = false) {
  const { data } = await api.post(`/projects/${projectId}/teams/move`, {
    student_id: studentId, team_id: teamId, allow_over_max: allowOverMax,
  });
  return data;
}
// Leader (or teacher): pass leadership and/or choose who submits.
export async function setTeamRoles(teamId, { leaderId = null, submitterId = null }) {
  const { data } = await api.post(`/project-teams/${teamId}/roles`, { leader_id: leaderId, submitter_id: submitterId });
  return data;
}
// overflow=false: only full-size teams, leftovers stay unassigned.
// overflow=true:  leftovers join random teams (may go over the max).
// mode: "full" (only full teams, leftovers wait) | "plus_one" (max one extra per team) | "small_team"
export async function randomizeTeams(projectId, mode = "full") {
  const { data } = await api.post(`/projects/${projectId}/teams/randomize`, { mode });
  return data;
}
export async function lockTeams(projectId, locked) {
  const { data } = await api.post(`/projects/${projectId}/teams/lock`, { locked });
  return data;
}
export async function deleteTeam(teamId) {
  const { data } = await api.delete(`/project-teams/${teamId}`);
  return data;
}

// ---------- A3: topics ----------
export async function getTopics(projectId) {
  const { data } = await api.get(`/projects/${projectId}/topics`);
  return data;
}
export async function addTopics(projectId, topics) {
  const { data } = await api.post(`/projects/${projectId}/topics`, { topics });
  return data;
}
export async function editTopic(topicId, payload) {
  const { data } = await api.patch(`/project-topics/${topicId}`, payload);
  return data;
}
export async function deleteTopic(topicId) {
  const { data } = await api.delete(`/project-topics/${topicId}`);
  return data;
}
export async function lockTopics(projectId, locked) {
  const { data } = await api.post(`/projects/${projectId}/topics/lock`, { locked });
  return data;
}
export async function claimTopic(topicId) {
  const { data } = await api.post(`/project-topics/${topicId}/claim`);
  return data;
}
export async function releaseTopic(projectId) {
  const { data } = await api.post(`/projects/${projectId}/topics/release`);
  return data;
}
export async function proposeTopic(projectId, title, description) {
  const { data } = await api.post(`/projects/${projectId}/proposals`, { title, description });
  return data;
}
export async function withdrawProposal(topicId) {
  const { data } = await api.post(`/project-topics/${topicId}/withdraw`);
  return data;
}
export async function reviewProposal(topicId, approve, comment = null) {
  const { data } = await api.post(`/project-topics/${topicId}/review`, { approve, comment });
  return data;
}

// ---------- A4: submissions ----------
export async function getMySubmissions(projectId) {
  const { data } = await api.get(`/projects/${projectId}/submissions/mine`);
  return data;
}
export async function getAllSubmissions(projectId) {
  const { data } = await api.get(`/projects/${projectId}/submissions`);
  return data;
}
export async function submitMilestone(projectId, milestoneId, files, note) {
  const form = new FormData();
  files.forEach((f) => form.append("files", f));
  if (note) form.append("note", note);
  const { data } = await api.post(`/projects/${projectId}/milestones/${milestoneId}/submit`, form);
  return data;
}
// ---------- A5: grading ----------
export async function gradeMilestone(projectId, teamId, milestoneId, grade, feedback, rubricScores = null) {
  const { data } = await api.put(`/projects/${projectId}/teams/${teamId}/milestones/${milestoneId}/grade`,
    { grade, feedback, rubric_scores: rubricScores });
  return data;
}

// ---------- B1: peer evaluation ----------
export async function getMyPeerReview(projectId) {
  const { data } = await api.get(`/projects/${projectId}/peer-review`);
  return data;
}
export async function submitPeerReviews(projectId, roundId, reviews) {
  const { data } = await api.put(`/projects/${projectId}/peer-rounds/${roundId}/reviews`, { reviews });
  return data;
}
export async function getPeerResults(projectId, roundId) {
  const { data } = await api.get(`/projects/${projectId}/peer-review/results`, { params: roundId ? { round_id: roundId } : {} });
  return data;
}
export async function openPeerRound(projectId, title, closesAt) {
  const { data } = await api.post(`/projects/${projectId}/peer-rounds`, { title, closes_at: closesAt });
  return data;
}
export async function setPeerRoundState(projectId, roundId, closed) {
  const { data } = await api.post(`/projects/${projectId}/peer-rounds/${roundId}/state`, { closed });
  return data;
}
export async function setAdjustment(projectId, studentId, factor, reason, roundId) {
  const { data } = await api.put(`/projects/${projectId}/students/${studentId}/adjustment`, { factor, reason },
    { params: roundId ? { round_id: roundId } : {} });
  return data;
}
export const PEER_CRITERIA = [
  { key: "contribution", label: "Contribution", hint: "Did their share of the work" },
  { key: "communication", label: "Communication", hint: "Responded, shared updates, attended meetings" },
  { key: "reliability", label: "Reliability", hint: "Met deadlines, quality of work" },
];

// ---------- B2: rubrics ----------
export async function setRubric(projectId, milestoneId, criteria) {
  const { data } = await api.put(`/projects/${projectId}/milestones/${milestoneId}/rubric`, { criteria });
  return data;
}
/** Default levels for a criterion worth `max` points. */
export const defaultLevels = (max) => [
  { label: "Excellent", points: max },
  { label: "Good", points: Math.round(max * 0.75 * 2) / 2 },
  { label: "Fair", points: Math.round(max * 0.5 * 2) / 2 },
  { label: "Poor", points: Math.round(max * 0.25 * 2) / 2 },
];

/** Download with the auth header (a plain <a href> wouldn't send the token). */
export async function downloadProjectFile(submissionId, file) {
  const res = await api.get(`/project-submissions/${submissionId}/files/${file.id}`, { responseType: "blob" });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
export const fileSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export const STATE_META = {
  open: { label: "Not submitted", color: "default" },
  overdue: { label: "Missing", color: "error" },
  submitted: { label: "Submitted", color: "info" },
  late: { label: "Submitted late", color: "warning" },
  graded: { label: "Graded", color: "success" },
};

// ---------- helpers ----------
/** "Individual" · "Pairs" · "Teams of 3–5" */
export function teamLabel(p) {
  if (p.team_max === 1) return "Individual";
  if (p.team_min === 2 && p.team_max === 2) return "Pairs";
  return p.team_min === p.team_max ? `Teams of ${p.team_max}` : `Teams of ${p.team_min}–${p.team_max}`;
}

export const FORMATION_LABEL = {
  self: "Students form teams",
  teacher: "Teacher assigns teams",
  random: "Random teams",
};

/** ISO → "YYYY-MM-DDTHH:MM" in local time (for <input type="datetime-local">). */
export function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "YYYY-MM-DDTHH:MM" local → ISO (UTC) for the API, or null. */
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

/** "in 3 days" / "2 hours ago" */
export function relativeDue(iso) {
  const diff = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diff);
  const units = [
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
  ];
  for (const [name, ms] of units) {
    if (abs >= ms) {
      const n = Math.round(abs / ms);
      const label = `${n} ${name}${n > 1 ? "s" : ""}`;
      return diff >= 0 ? `in ${label}` : `${label} ago`;
    }
  }
  return diff >= 0 ? "in a moment" : "just now";
}
