/**
 * Sidebar — responsive permanent (desktop) / temporary (mobile) drawer.
 *
 * Props:
 *  - mobileOpen (bool): controls the temporary drawer on small screens
 *  - onMobileClose (): close the temporary drawer
 *
 * Structure: brand → role-filtered navigation → signed-in user card.
 */

import { Avatar, Box, ButtonBase, Drawer, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Link as RouterLink, NavLink, useLocation } from "react-router-dom";
import UnfoldMoreRoundedIcon from "@mui/icons-material/UnfoldMoreRounded";

import { useAuth } from "../auth/AuthContext";
import { NAV_ITEMS, SIDEBAR_WIDTH } from "../config/navigation";
import { initials } from "../utils/time";
import { Brand } from "./ui";

function NavItem({ item, active, onClick }) {
  const { Icon } = item;
  return (
    <ButtonBase
      component={NavLink}
      to={item.to}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      sx={{
        width: "100%",
        justifyContent: "flex-start",
        gap: 1.5,
        px: 1.5,
        height: 40,
        borderRadius: 2,
        position: "relative",
        fontFamily: "inherit",
        fontSize: "0.875rem",
        fontWeight: active ? 600 : 500,
        color: active ? "text.primary" : "text.secondary",
        bgcolor: active ? "background.paper" : "transparent",
        boxShadow: (t) =>
          active
            ? `0 0 0 1px ${t.palette.divider}, 0 1px 2px rgba(30,34,28,.05)`
            : "none",
        transition: "background-color .15s, color .15s, box-shadow .15s",
        "& .nav-icon": {
          fontSize: 19,
          color: active ? "primary.main" : "inherit",
          transition: "color .15s, transform .2s",
        },
        "&:hover": {
          color: "text.primary",
          bgcolor: active ? "background.paper" : "action.hover",
        },
        "&:hover .nav-icon": { transform: active ? "none" : "translateX(1px)" },
        "&.Mui-focusVisible": {
          boxShadow: (t) => `0 0 0 3px ${alpha(t.palette.primary.main, 0.3)}`,
        },
      }}
    >
      <Icon className="nav-icon" />
      {item.label}
    </ButtonBase>
  );
}

function SectionLabel({ children }) {
  return (
    <Typography
      variant="overline"
      sx={{ display: "block", px: 1.5, mt: 3, mb: 0.75, color: "text.disabled" }}
    >
      {children}
    </Typography>
  );
}

function DrawerContent({ onItemClick }) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) return null;

  const visible = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const mainItems = visible.filter((i) => !i.section);
  const sectioned = visible.filter((i) => i.section);
  const sections = sectioned.reduce((acc, item) => {
    (acc[item.section] ||= []).push(item);
    return acc;
  }, {});

  const isActive = (item) => location.pathname.startsWith(item.to);

  return (
    <Stack sx={{ height: "100%" }}>
      <Box
        component={RouterLink}
        to="/home"
        onClick={onItemClick}
        sx={{
          height: 64,
          px: 2.75,
          display: "flex",
          alignItems: "center",
          flexShrink: 0,
          textDecoration: "none",
        }}
      >
        <Brand size={28} />
      </Box>

      <Box component="nav" aria-label="Main" sx={{ flexGrow: 1, overflowY: "auto", px: 1.5, pb: 2 }}>
        <SectionLabel>Workspace</SectionLabel>
        <Stack spacing={0.25}>
          {mainItems.map((item) => (
            <NavItem key={item.to} item={item} active={isActive(item)} onClick={onItemClick} />
          ))}
        </Stack>

        {Object.entries(sections).map(([sectionName, items]) => (
          <Box key={sectionName}>
            <SectionLabel>{sectionName}</SectionLabel>
            <Stack spacing={0.25}>
              {items.map((item) => (
                <NavItem key={item.to} item={item} active={isActive(item)} onClick={onItemClick} />
              ))}
            </Stack>
          </Box>
        ))}
      </Box>

      {/* Signed-in user → profile */}
      <Box sx={{ p: 1.5, borderTop: 1, borderColor: "divider" }}>
        <ButtonBase
          component={RouterLink}
          to="/profile"
          onClick={onItemClick}
          sx={{
            width: "100%",
            justifyContent: "flex-start",
            textAlign: "left",
            gap: 1.25,
            p: 1,
            borderRadius: 2,
            fontFamily: "inherit",
            transition: "background-color .15s",
            "&:hover": { bgcolor: "action.hover" },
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
            {initials(user.name)}
          </Avatar>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography variant="subtitle2" noWrap sx={{ lineHeight: 1.3 }}>
              {user.name}
            </Typography>
            <Typography
              variant="caption"
              noWrap
              sx={{ color: "text.secondary", display: "block", textTransform: "capitalize", lineHeight: 1.3 }}
            >
              {user.role}
            </Typography>
          </Box>
          <UnfoldMoreRoundedIcon sx={{ fontSize: 16, color: "text.disabled" }} />
        </ButtonBase>
      </Box>
    </Stack>
  );
}

const paperSx = {
  width: SIDEBAR_WIDTH,
  boxSizing: "border-box",
  bgcolor: "background.default",
  borderRight: 1,
  borderColor: "divider",
};

export default function Sidebar({ mobileOpen = false, onMobileClose }) {
  return (
    <Box component="aside" sx={{ width: { md: SIDEBAR_WIDTH }, flexShrink: { md: 0 } }}>
      {/* Mobile drawer (temporary) */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={onMobileClose}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: "block", md: "none" },
          "& .MuiDrawer-paper": { ...paperSx, width: Math.min(SIDEBAR_WIDTH + 24, 300) },
        }}
      >
        <DrawerContent onItemClick={onMobileClose} />
      </Drawer>

      {/* Desktop drawer (permanent) */}
      <Drawer
        variant="permanent"
        open
        sx={{
          display: { xs: "none", md: "block" },
          "& .MuiDrawer-paper": paperSx,
        }}
      >
        <DrawerContent />
      </Drawer>
    </Box>
  );
}
