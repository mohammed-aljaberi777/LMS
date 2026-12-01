/**
 * AuthContext — the "who am I" provider for the whole app.
 *
 * Any component can do:
 *   const { user, login, register, logout, loading } = useAuth();
 *
 * On first mount we read the JWT from localStorage. If present, we call
 * GET /users/me to fetch the user; if 401, we drop the token.
 */

import { createContext, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api, TOKEN_STORAGE_KEY } from "../api/client";

const AuthContext = createContext(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  // ---- Bootstrap: on first mount, try to resume the session. ----
  useEffect(() => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get("/users/me")
      .then((res) => setUser(res.data))
      .catch(() => {
        // Bad/expired token — drop it.
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  // ---- Actions ----
  async function startSession(token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    const me = await api.get("/users/me");
    setUser(me.data);
    navigate("/home");
  }

  async function login(email, password) {
    try {
      const { data } = await api.post("/auth/login", { email, password });
      await startSession(data.access_token);
    } catch (err) {
      // Right password, but the email isn't confirmed yet → go to the code page.
      if (err.response?.status === 403 && err.response?.data?.detail?.code === "email_not_verified") {
        navigate(`/verify-email?email=${encodeURIComponent(email)}`);
        return;
      }
      throw err;
    }
  }

  async function register(name, email, password) {
    await api.post("/auth/register", { name, email, password });
    // Log in right away; if the email needs confirming, login() opens the code page.
    await login(email, password);
  }

  /** Confirm the email with the 6-digit code — the server answers with a token (logged in). */
  async function verifyEmail(email, code) {
    const { data } = await api.post("/auth/verify-email", { email, code });
    await startSession(data.access_token);
  }

  async function resendCode(email) {
    const { data } = await api.post("/auth/resend-code", { email });
    return data;
  }

  function logout() {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setUser(null);
    navigate("/login");
  }

  /** Re-fetch the current user (e.g. after their role changes). */
  async function refreshUser() {
    const me = await api.get("/users/me");
    setUser(me.data);
    return me.data;
  }

  /** Use the instructor access code to promote yourself from Student to Instructor. */
  async function becomeInstructor(accessCode) {
    await api.post("/auth/become-instructor", { access_code: accessCode });
    // Old JWT still has role=student in its payload. The backend uses the DB
    // role for new requests, so refreshing /users/me is enough for the UI.
    return refreshUser();
  }

  const value = {
    user,
    loading,
    login,
    register,
    verifyEmail,
    resendCode,
    logout,
    refreshUser,
    becomeInstructor,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
