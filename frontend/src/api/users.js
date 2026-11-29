/**
 * User endpoint wrappers (admin + self-profile).
 */

import { api } from "./client";

export async function listUsers() {
  const { data } = await api.get("/users");
  return data;
}

export async function updateUserRole(userId, role) {
  const { data } = await api.patch(`/users/${userId}/role`, { role });
  return data;
}

/** Admin only — names are managed by the administration. */
export async function updateUserName(userId, name) {
  const { data } = await api.patch(`/users/${userId}/name`, { name });
  return data;
}

export async function getMyProfile() {
  const { data } = await api.get("/users/me");
  return data;
}

export async function updateMyProfile(payload) {
  const { data } = await api.patch("/users/me", payload);
  return data;
}

export async function changeMyPassword({ current_password, new_password }) {
  const { data } = await api.post("/users/me/password", {
    current_password,
    new_password,
  });
  return data;
}
