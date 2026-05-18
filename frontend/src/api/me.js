/**
 * "Me" endpoints — aggregated stats and profile.
 */

import { api } from "./client";

export async function getInstructorStats() {
  const { data } = await api.get("/me/instructor-stats");
  return data;
}

export async function getMyProfile() {
  const { data } = await api.get("/users/me");
  return data;
}
