/**
 * Centralised axios instance.
 *
 *   import { api } from "../api/client";
 *   const res = await api.get("/courses");
 *
 * Two interceptors are wired up:
 *  - Request: attach the JWT (from localStorage) to every outgoing call.
 *  - Response: on 401, clear the stored token (auth context will then redirect).
 */

import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

export const TOKEN_STORAGE_KEY = "lms_access_token";

/**
 * Convert a backend-relative asset path like "/static/thumbnails/x.jpg"
 * into a fully-qualified URL the browser can render in an <img>.
 */
export function buildAssetUrl(relativePath) {
  if (!relativePath) return null;
  if (relativePath.startsWith("http")) return relativePath;
  return API_BASE_URL.replace(/\/$/, "") + relativePath;
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  // Backend rejects after roughly 30s on slow operations anyway.
  timeout: 30_000,
});

// ---- request: attach Authorization header if we have a token ----
api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ---- response: drop token on 401 so AuthContext can react ----
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      // We'll wire up the redirect to /login from AuthContext in Step 5.3.
    }
    return Promise.reject(error);
  },
);
