/**
 * Enrollment endpoint wrappers.
 */

import { api } from "./client";

export async function listMyEnrolledCourses() {
  const { data } = await api.get("/me/courses");
  return data;
}

export async function enrollInCourse(courseId) {
  const { data } = await api.post(`/courses/${courseId}/enroll`);
  return data;
}
