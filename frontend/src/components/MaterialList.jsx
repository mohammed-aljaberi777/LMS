/**
 * MaterialList — renders a course's materials.
 *
 * Props:
 *  - materials: array of material docs
 *  - isOwner (bool): show delete buttons
 *  - onDownload (material): triggered on document download
 *  - onDelete (material): triggered on delete (owner only)
 */

import {
  Box,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import DescriptionRoundedIcon from "@mui/icons-material/DescriptionRounded";
import PlayCircleFilledRoundedIcon from "@mui/icons-material/PlayCircleFilledRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import DeleteOutlineRoundedIcon from "@mui/icons-material/DeleteOutlineRounded";

export default function MaterialList({
  materials,
  isOwner = false,
  onDownload,
  onDelete,
}) {
  if (!materials || materials.length === 0) {
    return (
      <Box sx={{ py: 3, textAlign: "center" }}>
        <Typography sx={{ color: "text.secondary" }}>
          No materials uploaded yet.
        </Typography>
      </Box>
    );
  }

  return (
    <List disablePadding>
      {materials.map((m) => {
        const isDocument = m.type === "document";

        return (
          <ListItem
            key={m.id}
            divider
            sx={{ py: 1.5 }}
            secondaryAction={
              <Stack direction="row" spacing={0.5}>
                {isDocument ? (
                  <Tooltip title="Download">
                    <IconButton onClick={() => onDownload(m)} edge="end">
                      <DownloadRoundedIcon />
                    </IconButton>
                  </Tooltip>
                ) : (
                  <Tooltip title="Open in new tab">
                    <IconButton
                      component="a"
                      href={m.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      edge="end"
                    >
                      <OpenInNewRoundedIcon />
                    </IconButton>
                  </Tooltip>
                )}
                {isOwner && (
                  <Tooltip title="Delete">
                    <IconButton
                      onClick={() => onDelete(m)}
                      color="error"
                      edge="end"
                    >
                      <DeleteOutlineRoundedIcon />
                    </IconButton>
                  </Tooltip>
                )}
              </Stack>
            }
          >
            <ListItemIcon>
              {isDocument ? (
                <DescriptionRoundedIcon color="primary" />
              ) : (
                <PlayCircleFilledRoundedIcon color="secondary" />
              )}
            </ListItemIcon>
            <ListItemText
              primary={m.title}
              secondary={
                isDocument
                  ? m.original_filename || "Document"
                  : m.video_url
              }
              slotProps={{ secondary: {
                sx: {
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: "60vw",
                },
              } }}
            />
          </ListItem>
        );
      })}
    </List>
  );
}
