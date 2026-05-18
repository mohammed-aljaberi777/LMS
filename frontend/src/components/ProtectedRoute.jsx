/**
 * ProtectedRoute — wrap any route that requires a logged-in user.
 *
 *   <Route
 *     path="/home"
 *     element={<ProtectedRoute><DashboardPage /></ProtectedRoute>}
 *   />
 *
 * Behavior:
 *  - While AuthContext is bootstrapping: show a spinner (avoids a "flash"
 *    of /login when refreshing the page with a valid token).
 *  - If no user: redirect to /login.
 *  - Else: render the children.
 */

import { Navigate } from "react-router-dom";
import { Box, CircularProgress } from "@mui/material";

import { useAuth } from "../auth/AuthContext";

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <Box
        sx={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children;
}
