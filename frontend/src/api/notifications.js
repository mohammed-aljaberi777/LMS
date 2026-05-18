/**
 * Notification endpoint wrappers.
 */

import { api } from "./client";

export async function listMyNotifications() {
  const { data } = await api.get("/notifications");
  return data;
}

export async function markNotificationRead(notificationId) {
  const { data } = await api.patch(`/notifications/${notificationId}/read`);
  return data;
}

export async function markAllNotificationsRead() {
  const { data } = await api.post("/notifications/mark-all-read");
  return data;
}

export async function postAnnouncement(courseId, message) {
  const { data } = await api.post(`/courses/${courseId}/announcements`, {
    message,
  });
  return data;
}
