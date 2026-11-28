/**
 * Discussion forum endpoint wrappers.
 */

import { api } from "./client";

/** params: { search?, filter?: "all"|"unresolved"|"pinned"|"mine", limit? } */
export async function listThreads(courseId, { search, filter, limit } = {}) {
  const params = {};
  if (search && search.trim()) params.search = search.trim();
  if (filter && filter !== "all") params.filter = filter;
  if (limit) params.limit = limit;
  const { data } = await api.get(`/courses/${courseId}/forum/threads`, { params });
  return data;
}

export async function createThread(courseId, { title, body }) {
  const { data } = await api.post(`/courses/${courseId}/forum/threads`, { title, body });
  return data;
}

export async function getThread(threadId) {
  const { data } = await api.get(`/forum/threads/${threadId}`);
  return data;
}

export async function updateThread(threadId, payload) {
  const { data } = await api.patch(`/forum/threads/${threadId}`, payload);
  return data;
}

export async function deleteThread(threadId) {
  await api.delete(`/forum/threads/${threadId}`);
}

export async function createReply(threadId, body) {
  const { data } = await api.post(`/forum/threads/${threadId}/replies`, { body });
  return data;
}

export async function updateReply(replyId, body) {
  const { data } = await api.patch(`/forum/replies/${replyId}`, { body });
  return data;
}

export async function deleteReply(replyId) {
  await api.delete(`/forum/replies/${replyId}`);
}

/** replyId = null clears the accepted answer. */
export async function acceptReply(threadId, replyId) {
  const { data } = await api.post(`/forum/threads/${threadId}/accept`, { reply_id: replyId });
  return data;
}
