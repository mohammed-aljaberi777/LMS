/**
 * TopBar — sticky translucent bar above the content column.
 *
 *  - Mobile: menu button + brand.
 *  - Desktop: the current section name (the sidebar already shows the brand).
 *  - Right side: theme toggle, notification bell with unread badge, user menu.
 *
 * The unread count is fetched on mount and refreshed on navigation, so the
 * badge clears after the user reads notifications.
 */

import { useEffect, useState } from "react";
import { Link as RouterLink, useLocation, useNavigate } from "react-router-dom";
import {
  AppBar,
  Avatar,
  Badge,
  Box,
  ButtonBase,
  Divider,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import PersonOutlineRoundedIcon from "@mui/icons-material/PersonOutlineRounded";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import MenuRoundedIcon from "@mui/icons-material/MenuRounded";

import { useAuth } from "../auth/AuthContext";
import { useThemeMode } from "../theme/ThemeModeContext";
import { api } from "../api/client";
import { NAV_ITEMS, SIDEBAR_WIDTH } from "../config/navigation";
import { initials } from "../utils/time";
import { BrandMark } from "./ui";

export const TOPBAR_HEIGHT = 64;

function sectionLabel(pathname) {
  if (pathname.startsWith("/profile")) return "Profile";
  if (pathname.startsWith("/quizzes")) return "Quizzes";
  if (pathname.startsWith("/forum")) return "Discussion";
  if (/^\/courses\/[^/]+\/forum/.test(pathname)) return "Discussion";
  const match = NAV_ITEMS.find((i) => pathname.startsWith(i.to));
  return match?.label || "";
}

const iconButtonSx = {
  width: 38,
  height: 38,
  color: "text.secondary",
  "&:hover": { color: "text.primary", bgcolor: "action.hover" },
};

export default function TopBar({ onMenuClick }) {
  const { user, logout } = useAuth();
  const { mode, toggleMode } = useThemeMode();
  const navigate = useNavigate();
  const location = useLocation();

  const [unreadCount, setUnreadCount] = useState(0);
  const [anchorEl, setAnchorEl] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/notifications")
      .then((res) => {
        if (cancelled) return;
        setUnreadCount((res.data || []).filter((n) => !n.is_read).length);
      })
      .catch(() => {
        // Silently ignore — badge just keeps its last value.
      });
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  const label = sectionLabel(location.pathname);
  const themeLabel = mode === "dark" ? "Switch to light mode" : "Switch to dark mode";

  return (
    <AppBar
      position="fixed"
      sx={{
        left: { xs: 0, md: SIDEBAR_WIDTH },
        width: { xs: "100%", md: `calc(100% - ${SIDEBAR_WIDTH}px)` },
        height: TOPBAR_HEIGHT,
        justifyContent: "center",
        bgcolor: (t) => alpha(t.palette.background.default, 0.82),
        backdropFilter: "saturate(1.4) blur(12px)",
        borderBottom: 1,
        borderColor: "divider",
        zIndex: (t) => t.zIndex.drawer - 1,
      }}
    >
      <Stack direction="row" sx={{ alignItems: "center", px: { xs: 1.5, sm: 3, lg: 5 }, gap: 0.5 }}>
        <IconButton
          onClick={onMenuClick}
          aria-label="Open menu"
          sx={{ ...iconButtonSx, display: { md: "none" }, mr: 0.5 }}
        >
          <MenuRoundedIcon />
        </IconButton>

        <Box
          component={RouterLink}
          to="/home"
          aria-label="Online LMS home"
          sx={{ display: { xs: "flex", md: "none" }, mr: 1.25 }}
        >
          <BrandMark size={28} />
        </Box>

        <Typography
          variant="subtitle2"
          noWrap
          sx={{ color: "text.secondary", fontWeight: 500, fontSize: "0.875rem" }}
        >
          {label}
        </Typography>

        <Box sx={{ flexGrow: 1 }} />

        <Tooltip title={themeLabel}>
          <IconButton onClick={toggleMode} aria-label={themeLabel} sx={iconButtonSx}>
            {mode === "dark" ? (
              <LightModeOutlinedIcon sx={{ fontSize: 20 }} />
            ) : (
              <DarkModeOutlinedIcon sx={{ fontSize: 20 }} />
            )}
          </IconButton>
        </Tooltip>

        <Tooltip title="Notifications">
          <IconButton
            onClick={() => navigate("/notifications")}
            aria-label={`${unreadCount} unread notifications`}
            sx={iconButtonSx}
          >
            <Badge badgeContent={unreadCount} color="error" overlap="circular">
              <NotificationsNoneRoundedIcon sx={{ fontSize: 21 }} />
            </Badge>
          </IconButton>
        </Tooltip>

        <ButtonBase
          onClick={(e) => setAnchorEl(e.currentTarget)}
          aria-label="Account menu"
          aria-haspopup="menu"
          sx={{
            ml: 1,
            borderRadius: "50%",
            transition: "box-shadow .15s",
            "&:hover, &.Mui-focusVisible": {
              boxShadow: (t) => `0 0 0 3px ${alpha(t.palette.primary.main, 0.22)}`,
            },
          }}
        >
          <Avatar
            sx={{
              width: 34,
              height: 34,
              fontSize: "0.75rem",
              bgcolor: "primary.main",
              color: "primary.contrastText",
            }}
          >
            {initials(user?.name)}
          </Avatar>
        </ButtonBase>

        <Menu
          anchorEl={anchorEl}
          open={Boolean(anchorEl)}
          onClose={() => setAnchorEl(null)}
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
          transformOrigin={{ vertical: "top", horizontal: "right" }}
          slotProps={{ paper: { sx: { minWidth: 240 } } }}
        >
          <Box sx={{ px: 1.25, pt: 1, pb: 1.25 }}>
            <Typography variant="subtitle2" noWrap>
              {user?.name}
            </Typography>
            <Typography variant="caption" noWrap sx={{ color: "text.secondary", display: "block" }}>
              {user?.email}
            </Typography>
            <Typography
              variant="overline"
              sx={{ display: "inline-block", mt: 0.75, color: "primary.main", lineHeight: 1.4 }}
            >
              {user?.role}
            </Typography>
          </Box>
          <Divider sx={{ my: "4px !important", mx: -0.75 }} />
          <MenuItem
            onClick={() => {
              setAnchorEl(null);
              navigate("/profile");
            }}
          >
            <ListItemIcon sx={{ minWidth: "30px !important" }}>
              <PersonOutlineRoundedIcon fontSize="small" />
            </ListItemIcon>
            Profile
          </MenuItem>
          <MenuItem
            onClick={() => {
              setAnchorEl(null);
              logout();
            }}
          >
            <ListItemIcon sx={{ minWidth: "30px !important" }}>
              <LogoutRoundedIcon fontSize="small" />
            </ListItemIcon>
            Logout
          </MenuItem>
        </Menu>
      </Stack>
    </AppBar>
  );
}
