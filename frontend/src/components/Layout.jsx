/**
 * Layout — the authenticated app shell.
 *
 *   ┌──────────┬──────────────────────────────┐
 *   │          │ TopBar (sticky, translucent)  │
 *   │ Sidebar  ├──────────────────────────────┤
 *   │          │ <Outlet /> (max-width column) │
 *   └──────────┴──────────────────────────────┘
 *
 * On small screens the sidebar becomes a temporary drawer driven by
 * `mobileOpen`. Each route change replays a short enter animation.
 */

import { useState } from "react";
import { Box } from "@mui/material";
import { Outlet, useLocation } from "react-router-dom";

import Sidebar from "./Sidebar";
import TopBar, { TOPBAR_HEIGHT } from "./TopBar";

export default function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: "background.default" }}>
      <Sidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <Box sx={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <TopBar onMenuClick={() => setMobileOpen((v) => !v)} />
        <Box
          component="main"
          sx={{
            flexGrow: 1,
            pt: `${TOPBAR_HEIGHT}px`,
          }}
        >
          <Box
            key={location.pathname}
            sx={{
              maxWidth: 1180,
              mx: "auto",
              px: { xs: 2, sm: 3, lg: 5 },
              pt: { xs: 3, md: 5 },
              pb: { xs: 6, md: 10 },
              animation: "lms-rise .35s cubic-bezier(0.2, 0, 0, 1) both",
            }}
          >
            <Outlet />
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
