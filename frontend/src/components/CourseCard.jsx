/**
 * CourseCard — a single course tile shown in lists.
 *
 * When the calling user is the owner and `onDelete` is provided, a 3-dot
 * menu in the top-right of the thumbnail shows a Delete option.
 */

import { useState } from "react";
import {
  Box,
  Button,
  ButtonBase,
  Chip,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import { useNavigate } from "react-router-dom";

import { buildAssetUrl } from "../api/client";
import { CourseCover } from "./ui";

export default function CourseCard({
  course,
  isEnrolled = false,
  isOwner = false,
  onEnroll,
  onDelete,
  enrolling = false,
}) {
  const navigate = useNavigate();
  const thumbnailUrl = buildAssetUrl(course.thumbnail_url);
  const [menuAnchor, setMenuAnchor] = useState(null);

  function handleMenuOpen(e) {
    e.stopPropagation();
    setMenuAnchor(e.currentTarget);
  }
  function handleMenuClose() {
    setMenuAnchor(null);
  }
  function handleDeleteClick() {
    handleMenuClose();
    if (
      window.confirm(
        `Move "${course.title}" to Deleted items? It disappears for students, but nothing is lost — you can restore it from Deleted items.`,
      )
    ) {
      onDelete?.(course);
    }
  }

  const open = () => navigate(`/courses/${course.id}`);

  return (
    <Paper
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        position: "relative",
        overflow: "hidden",
        transition: "transform .2s cubic-bezier(0.2,0,0,1), box-shadow .2s, border-color .2s",
        "&:hover": {
          transform: "translateY(-3px)",
          borderColor: (t) => alpha(t.palette.text.primary, 0.18),
          boxShadow: "0 14px 30px -12px rgba(30, 40, 34, 0.22)",
        },
        "&:hover .course-cover": { transform: "scale(1.03)" },
        "&:focus-within": { borderColor: "primary.main" },
      }}
    >
      {/* Cover + title are one large click target */}
      <ButtonBase
        onClick={open}
        aria-label={`Open ${course.title}`}
        sx={{
          display: "block",
          textAlign: "left",
          width: "100%",
          flexGrow: 1,
          fontFamily: "inherit",
          alignItems: "stretch",
        }}
      >
        <Box sx={{ overflow: "hidden", borderBottom: 1, borderColor: "divider" }}>
          <CourseCover
            className="course-cover"
            title={course.title}
            src={thumbnailUrl}
            sx={{ transition: "transform .5s cubic-bezier(0.2,0,0,1)" }}
          />
        </Box>

        <Box sx={{ p: 2.5, pb: 1.5 }}>
          <Typography
            variant="overline"
            sx={{ display: "block", color: "text.secondary", mb: 0.5, minHeight: 18 }}
            noWrap
          >
            {course.category || "Course"}
            {course.archived_at && " · Archived"}
          </Typography>
          <Typography
            variant="h6"
            component="h3"
            sx={{
              lineHeight: 1.3,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {course.title}
          </Typography>
          <Typography
            variant="body2"
            sx={{ color: "text.secondary",
              mt: 0.75,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {course.description}
          </Typography>
        </Box>
      </ButtonBase>

      {/* Owner menu in top-right */}
      {isOwner && onDelete && (
        <>
          <IconButton
            size="small"
            onClick={handleMenuOpen}
            aria-label="Course actions"
            sx={{
              position: "absolute",
              top: 10,
              right: 10,
              bgcolor: "background.paper",
              color: "text.primary",
              border: 1,
              borderColor: "divider",
              boxShadow: "0 2px 6px rgba(20,24,20,.12)",
              "&:hover": { bgcolor: "background.paper", borderColor: "text.disabled" },
            }}
          >
            <MoreHorizRoundedIcon fontSize="small" />
          </IconButton>
          <Menu
            anchorEl={menuAnchor}
            open={Boolean(menuAnchor)}
            onClose={handleMenuClose}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
          >
            <MenuItem onClick={handleDeleteClick} sx={{ color: "error.main" }}>
              <DeleteOutlineRoundedIcon fontSize="small" sx={{ mr: 1 }} />
              Delete course
            </MenuItem>
          </Menu>
        </>
      )}

      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", px: 2.5, pb: 2.25, pt: 0.5, minHeight: 48 }}
      >
        {isOwner ? (
          <Chip label="You teach this" color="primary" size="small" />
        ) : isEnrolled ? (
          <Chip icon={<CheckRoundedIcon />} label="Enrolled" color="success" size="small" />
        ) : onEnroll ? (
          <Button variant="contained" size="small" onClick={onEnroll} disabled={enrolling} sx={{ minWidth: 76 }}>
            {enrolling ? <CircularProgress size={16} color="inherit" /> : "Enroll"}
          </Button>
        ) : (
          <span />
        )}

        <Button
          size="small"
          color="inherit"
          onClick={open}
          endIcon={<ArrowForwardRoundedIcon />}
          sx={{
            color: "text.secondary",
            mr: -1,
            "& .MuiButton-endIcon": { transition: "transform .2s", ml: 0.5 },
            "&:hover": { color: "text.primary", bgcolor: "transparent" },
            "&:hover .MuiButton-endIcon": { transform: "translateX(3px)" },
          }}
        >
          {isOwner ? "Manage" : isEnrolled ? "Continue" : "Details"}
        </Button>
      </Stack>
    </Paper>
  );
}
