/** Term settings (admin) + course weekly timetables. */
import { api } from "./client";

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export async function getPolicy() {
  return (await api.get("/attendance/policy")).data;
}
export async function updatePolicy(policy) {
  return (await api.put("/admin/attendance/policy", policy)).data;
}
export async function getSchedule(courseId) {
  return (await api.get(`/courses/${courseId}/schedule`)).data;
}
export async function saveSchedule(courseId, slots, reminders = [10]) {
  return (await api.put(`/courses/${courseId}/schedule`, { slots, reminders })).data;
}
