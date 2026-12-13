/**
 * Single source of truth for sidebar navigation items.
 *
 * Each item declares:
 *   - label    → text shown in the sidebar
 *   - to       → URL path
 *   - icon     → MUI icon COMPONENT (we instantiate <Icon /> at render time)
 *   - roles    → array of roles allowed to see this item
 *   - section  → optional grouping ("Admin" makes the item appear under
 *                a divider with an "Admin" subheader)
 */

import HomeRoundedIcon from "@mui/icons-material/HomeRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import MenuBookRoundedIcon from "@mui/icons-material/MenuBookRounded";
import CastForEducationRoundedIcon from "@mui/icons-material/CastForEducationRounded";
import AssignmentRoundedIcon from "@mui/icons-material/AssignmentRounded";
import NotificationsRoundedIcon from "@mui/icons-material/NotificationsRounded";
import PeopleRoundedIcon from "@mui/icons-material/PeopleRounded";
import CategoryRoundedIcon from "@mui/icons-material/CategoryRounded";
import GradingRoundedIcon from "@mui/icons-material/GradingRounded";
import FactCheckRoundedIcon from "@mui/icons-material/FactCheckRounded";
import MarkEmailReadRoundedIcon from "@mui/icons-material/MarkEmailReadRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import EventNoteRoundedIcon from "@mui/icons-material/EventNoteRounded";
import HowToRegRoundedIcon from "@mui/icons-material/HowToRegRounded";

export const NAV_ITEMS = [
  {
    label: "Dashboard",
    to: "/home",
    Icon: HomeRoundedIcon,
    roles: ["student", "instructor", "admin"],
  },
  {
    label: "Courses",
    to: "/courses",
    Icon: SchoolRoundedIcon,
    roles: ["student", "instructor", "admin"],
  },
  {
    label: "My Learning",
    to: "/my-courses",
    Icon: MenuBookRoundedIcon,
    roles: ["student"],
  },
  {
    label: "Teaching",
    to: "/teaching",
    Icon: CastForEducationRoundedIcon,
    roles: ["instructor", "admin"],
  },
  {
    label: "Assignments",
    to: "/assignments",
    Icon: AssignmentRoundedIcon,
    roles: ["student", "instructor", "admin"],
  },
  {
    label: "Grades",
    to: "/grades",
    Icon: GradingRoundedIcon,
    roles: ["student", "instructor"],
  },
  {
    label: "Attendance",
    to: "/attendance",
    Icon: HowToRegRoundedIcon,
    roles: ["student", "instructor"],
  },
  {
    label: "Deleted items",
    to: "/trash",
    Icon: DeleteOutlineRoundedIcon,
    roles: ["instructor", "admin"],
  },
  {
    label: "Notifications",
    to: "/notifications",
    Icon: NotificationsRoundedIcon,
    roles: ["student", "instructor", "admin"],
  },
  // ---- Admin section ----
  {
    label: "Users",
    to: "/admin/users",
    Icon: PeopleRoundedIcon,
    roles: ["admin"],
    section: "Admin",
  },
  {
    label: "Categories",
    to: "/admin/categories",
    Icon: CategoryRoundedIcon,
    roles: ["admin"],
    section: "Admin",
  },
  {
    label: "Grading Scale",
    to: "/admin/grading-scale",
    Icon: GradingRoundedIcon,
    roles: ["admin"],
    section: "Admin",
  },
  {
    label: "Term & Attendance",
    to: "/admin/attendance-policy",
    Icon: EventNoteRoundedIcon,
    roles: ["admin"],
    section: "Admin",
  },
  {
    label: "Grade Corrections",
    to: "/admin/grade-corrections",
    Icon: FactCheckRoundedIcon,
    roles: ["admin"],
    section: "Admin",
  },
  {
    label: "Emails",
    to: "/admin/emails",
    Icon: MarkEmailReadRoundedIcon,
    roles: ["admin"],
    section: "Admin",
  },
];

export const SIDEBAR_WIDTH = 256;
