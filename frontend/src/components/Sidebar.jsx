/**
 * Sidebar — responsive permanent (desktop) / temporary (mobile) drawer.
 *
 * Props:
 *  - mobileOpen (bool): controls the temporary drawer on small screens
 *  - onMobileClose (): close the temporary drawer
 */

import {
  Box,
  Divider,
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Typography,
} from "@mui/material";
import { NavLink, useLocation } from "react-router-dom";

import { useAuth } from "../auth/AuthContext";
import { NAV_ITEMS, SIDEBAR_WIDTH } from "../config/navigation";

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

  return (
    <>
      <Toolbar />
      <Box sx={{ overflow: "auto", py: 1 }}>
        <List>
          {mainItems.map((item) => (
            <NavItem
              key={item.to}
              item={item}
              active={location.pathname.startsWith(item.to)}
              onClick={onItemClick}
            />
          ))}
        </List>
        {Object.entries(sections).map(([sectionName, items]) => (
          <Box key={sectionName}>
            <Divider sx={{ my: 1 }} />
            <Typography
              variant="overline"
              sx={{ px: 3, color: "text.secondary", fontWeight: 600 }}
            >
              {sectionName}
            </Typography>
            <List>
              {items.map((item) => (
                <NavItem
                  key={item.to}
                  item={item}
                  active={location.pathname.startsWith(item.to)}
                  onClick={onItemClick}
                />
              ))}
            </List>
          </Box>
        ))}
      </Box>
    </>
  );
}

function NavItem({ item, active, onClick }) {
  const { Icon } = item;
  return (
    <ListItem disablePadding sx={{ px: 1.5 }}>
      <ListItemButton
        component={NavLink}
        to={item.to}
        onClick={onClick}
        sx={{
          borderRadius: 2,
          mb: 0.5,
          ...(active && {
            bgcolor: "primary.main",
            color: "primary.contrastText",
            "&:hover": { bgcolor: "primary.dark" },
            "& .MuiListItemIcon-root": { color: "primary.contrastText" },
          }),
        }}
      >
        <ListItemIcon sx={{ minWidth: 40 }}>
          <Icon />
        </ListItemIcon>
        <ListItemText
          primary={item.label}
          primaryTypographyProps={{ fontWeight: active ? 600 : 500 }}
        />
      </ListItemButton>
    </ListItem>
  );
}

export default function Sidebar({ mobileOpen = false, onMobileClose }) {
  return (
    <Box
      component="nav"
      sx={{
        width: { md: SIDEBAR_WIDTH },
        flexShrink: { md: 0 },
      }}
    >
      {/* Mobile drawer (temporary) */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={onMobileClose}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: "block", md: "none" },
          "& .MuiDrawer-paper": {
            width: SIDEBAR_WIDTH,
            boxSizing: "border-box",
            bgcolor: "background.paper",
          },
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
          "& .MuiDrawer-paper": {
            width: SIDEBAR_WIDTH,
            boxSizing: "border-box",
            borderRight: 1,
            borderColor: "divider",
            bgcolor: "background.paper",
          },
        }}
      >
        <DrawerContent />
      </Drawer>
    </Box>
  );
}
