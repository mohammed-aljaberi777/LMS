/**
 * HomePage — the public landing page.
 * Two buttons: Login and Register, which navigate to the auth pages.
 */

import {
  Box,
  Button,
  Container,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";

export default function HomePage() {
  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        bgcolor: "background.default",
        px: 2,
      }}
    >
      <Container maxWidth="sm">
        <Paper sx={{ p: 6, textAlign: "center" }} elevation={1}>
          <SchoolRoundedIcon
            sx={{ fontSize: 72, color: "primary.main", mb: 2 }}
          />
          <Typography variant="h3" gutterBottom>
            Online LMS
          </Typography>
          <Typography
            variant="body1"
            color="text.secondary"
            sx={{ mb: 4, maxWidth: 420, mx: "auto" }}
          >
            A clean, modern Learning Management System — built with FastAPI,
            MongoDB, and React.
          </Typography>

          <Stack direction="row" spacing={2} justifyContent="center">
            <Button
              component={RouterLink}
              to="/login"
              variant="contained"
              size="large"
            >
              Login
            </Button>
            <Button
              component={RouterLink}
              to="/register"
              variant="outlined"
              size="large"
            >
              Register
            </Button>
          </Stack>
        </Paper>
      </Container>
    </Box>
  );
}
