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
  Card,
  CardActions,
  CardContent,
  CardMedia,
  Chip,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  Stack,
  Typography,
} from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import MoreVertRoundedIcon from "@mui/icons-material/MoreVertRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";
import { useNavigate } from "react-router-dom";

import { buildAssetUrl } from "../api/client";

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
        `Delete "${course.title}"? This permanently removes the course and its thumbnail.`,
      )
    ) {
      onDelete?.(course);
    }
  }

  return (
    <Card
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        transition: "transform .15s, box-shadow .15s",
        "&:hover": { transform: "translateY(-2px)", boxShadow: 4 },
        position: "relative",
      }}
      variant="outlined"
    >
      {/* Thumbnail / placeholder */}
      {thumbnailUrl ? (
        <CardMedia
          component="img"
          image={thumbnailUrl}
          alt={course.title}
          sx={{ height: 160, objectFit: "cover" }}
        />
      ) : (
        <Box
          sx={{
            height: 160,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            bgcolor: (t) =>
              t.palette.mode === "dark" ? "primary.dark" : "primary.light",
            color: "primary.contrastText",
          }}
        >
          <SchoolRoundedIcon sx={{ fontSize: 64, opacity: 0.6 }} />
        </Box>
      )}

      {/* Owner menu in top-right */}
      {isOwner && onDelete && (
        <>
          <IconButton
            size="small"
            onClick={handleMenuOpen}
            sx={{
              position: "absolute",
              top: 8,
              right: 8,
              bgcolor: "rgba(0,0,0,0.45)",
              color: "#fff",
              "&:hover": { bgcolor: "rgba(0,0,0,0.65)" },
            }}
          >
            <MoreVertRoundedIcon fontSize="small" />
          </IconButton>
          <Menu
            anchorEl={menuAnchor}
            open={Boolean(menuAnchor)}
            onClose={handleMenuClose}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
          >
            <MenuItem onClick={handleDeleteClick} sx={{ color: "error.main" }}>
              <DeleteOutlineRoundedIcon
                fontSize="small"
                sx={{ mr: 1 }}
              />
              Delete course
            </MenuItem>
          </Menu>
        </>
      )}

      <CardContent sx={{ flexGrow: 1 }}>
        <Stack direction="row" spacing={1} alignItems="flex-start">
          <Typography variant="h6" sx={{ flexGrow: 1, lineHeight: 1.3 }}>
            {course.title}
          </Typography>
          {course.category && (
            <Chip label={course.category} size="small" />
          )}
        </Stack>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{
            mt: 1.5,
            display: "-webkit-box",
            WebkitLineClamp: 3,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {course.description}
        </Typography>
      </CardContent>

      <CardActions
        sx={{ justifyContent: "space-between", px: 2, pb: 2, pt: 0 }}
      >
        <Button
          size="small"
          onClick={() => navigate(`/courses/${course.id}`)}
        >
          Details
        </Button>

        {isOwner ? (
          <Chip label="You teach this" color="primary" size="small" />
        ) : isEnrolled ? (
          <Chip
            icon={<CheckCircleRoundedIcon />}
            label="Enrolled"
            color="success"
            size="small"
            variant="outlined"
          />
        ) : (
          <Button
            variant="contained"
            size="small"
            onClick={onEnroll}
            disabled={enrolling}
          >
            {enrolling ? (
              <CircularProgress size={18} color="inherit" />
            ) : (
              "Enroll"
            )}
          </Button>
        )}
      </CardActions>
    </Card>
  );
}
