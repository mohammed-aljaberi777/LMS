/**
 * StatCard — colored stat tile for the dashboard.
 *
 * Props:
 *  - icon: MUI icon node
 *  - label: string
 *  - value: number | string
 *  - color: theme palette key ("primary" | "secondary" | "success" | ...)
 *  - to: optional URL — makes the card clickable
 */

import { Avatar, Box, Card, CardActionArea, Stack, Typography } from "@mui/material";
import { useNavigate } from "react-router-dom";

export default function StatCard({ icon, label, value, color = "primary", to }) {
  const navigate = useNavigate();

  const inner = (
    <Stack direction="row" spacing={2} alignItems="center" sx={{ p: 2.5 }}>
      <Avatar
        sx={{
          bgcolor: (t) =>
            t.palette.mode === "dark"
              ? `${color}.dark`
              : `${color}.light`,
          color: (t) =>
            t.palette.mode === "dark" ? "#fff" : `${color}.dark`,
          width: 56,
          height: 56,
        }}
      >
        {icon}
      </Avatar>
      <Box>
        <Typography variant="h4" sx={{ fontWeight: 700, lineHeight: 1 }}>
          {value}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
      </Box>
    </Stack>
  );

  return (
    <Card variant="outlined">
      {to ? (
        <CardActionArea onClick={() => navigate(to)}>{inner}</CardActionArea>
      ) : (
        inner
      )}
    </Card>
  );
}
