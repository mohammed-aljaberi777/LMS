/**
 * Shared presentation primitives — the building blocks of the design system.
 *
 *   <Brand />          logo mark + wordmark
 *   <PageHeader />     page title, description and primary actions
 *   <Section />        titled surface with an optional action slot
 *   <EmptyState />     icon + message + optional call to action
 *   <PageSkeleton />   meaningful loading placeholder for a whole page
 *   <BackLink />       quiet "back" navigation
 *   <CourseCover />    thumbnail, or a generated cover when a course has none
 *
 * These are purely visual: no data fetching, no business logic.
 */

import { buildAssetUrl } from "../api/client";
import { Box, ButtonBase, Paper, Skeleton, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";

import { FONT_DISPLAY } from "../theme";

/* ------------------------------------------------------------------ */
/* Brand                                                               */
/* ------------------------------------------------------------------ */

export function BrandMark({ size = 30 }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 32 32"
      aria-hidden
      sx={{ width: size, height: size, flexShrink: 0, display: "block" }}
    >
      <Box component="rect" x="0" y="0" rx="8" sx={{ width: 32, height: 32, fill: (t) => t.palette.primary.main }} />
      <Box
        component="path"
        d="M16 10.2c-2-1.5-4.6-2-7.5-1.7v12.6c2.9-.3 5.5.2 7.5 1.7 2-1.5 4.6-2 7.5-1.7V8.5c-2.9-.3-5.5.2-7.5 1.7ZM16 10.2v12.6"
        sx={{
          fill: "none",
          stroke: (t) => t.palette.primary.contrastText,
          strokeWidth: 1.8,
          strokeLinejoin: "round",
          strokeLinecap: "round",
        }}
      />
    </Box>
  );
}

export function Brand({ size = 30, color = "text.primary" }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", color }}>
      <BrandMark size={size} />
      <Typography
        component="span"
        sx={{
          fontFamily: FONT_DISPLAY,
          fontWeight: 600,
          fontSize: size * 0.62,
          letterSpacing: "-0.02em",
          lineHeight: 1,
          color: "inherit",
          whiteSpace: "nowrap",
        }}
      >
        Online LMS
      </Typography>
    </Stack>
  );
}

/* ------------------------------------------------------------------ */
/* Page scaffolding                                                    */
/* ------------------------------------------------------------------ */

export function PageHeader({ eyebrow, title, description, actions, sx }) {
  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={2}
      sx={{ alignItems: { xs: "flex-start", sm: "flex-end" }, justifyContent: "space-between", mb: { xs: 3, md: 4 }, ...sx }}
    >
      <Box sx={{ minWidth: 0 }}>
        {eyebrow && (
          <Typography variant="overline" sx={{ color: "text.secondary", display: "block", mb: 0.5 }}>
            {eyebrow}
          </Typography>
        )}
        <Typography variant="h4" component="h1">
          {title}
        </Typography>
        {description && (
          <Typography sx={{ color: "text.secondary", mt: 0.75, maxWidth: 640 }}>
            {description}
          </Typography>
        )}
      </Box>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, flexWrap: "wrap", gap: 1 }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

export function Section({ title, icon, action, children, flush = false, sx }) {
  return (
    <Paper sx={{ overflow: "hidden", ...sx }}>
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: "center", justifyContent: "space-between", px: { xs: 2.5, sm: 3 }, py: 2, minHeight: 64, borderBottom: 1, borderColor: "divider" }}
      >
        <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", minWidth: 0 }}>
          {icon}
          <Typography variant="h6" component="h2" noWrap>
            {title}
          </Typography>
        </Stack>
        {action && (
          <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
            {action}
          </Stack>
        )}
      </Stack>
      <Box sx={flush ? undefined : { p: { xs: 2.5, sm: 3 } }}>{children}</Box>
    </Paper>
  );
}

export function EmptyState({ icon: Icon, title, description, action, compact = false }) {
  return (
    <Stack sx={{ alignItems: "center", textAlign: "center", py: compact ? 4 : 7, px: 3 }}>
      {Icon && (
        <Box
          sx={{
            width: compact ? 44 : 56,
            height: compact ? 44 : 56,
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            mb: 2,
            color: "text.secondary",
            bgcolor: (t) => alpha(t.palette.text.primary, 0.05),
            border: 1,
            borderColor: "divider",
          }}
        >
          <Icon sx={{ fontSize: compact ? 20 : 26 }} />
        </Box>
      )}
      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      {description && (
        <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5, maxWidth: 380 }}>
          {description}
        </Typography>
      )}
      {action && <Box sx={{ mt: 2.5 }}>{action}</Box>}
    </Stack>
  );
}

export function BackLink({ onClick, children = "Back" }) {
  return (
    <ButtonBase
      onClick={onClick}
      sx={{
        mb: 2.5,
        ml: -0.75,
        px: 0.75,
        py: 0.5,
        borderRadius: 1.5,
        gap: 0.75,
        color: "text.secondary",
        fontSize: "0.8438rem",
        fontWeight: 500,
        fontFamily: "inherit",
        transition: "color .15s, background-color .15s",
        "& svg": { fontSize: 16, transition: "transform .15s" },
        "&:hover": { color: "text.primary", bgcolor: "action.hover" },
        "&:hover svg": { transform: "translateX(-2px)" },
      }}
    >
      <ArrowBackRoundedIcon />
      {children}
    </ButtonBase>
  );
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

export const cardGrid = {
  display: "grid",
  gridTemplateColumns: {
    xs: "1fr",
    sm: "repeat(2, minmax(0, 1fr))",
    lg: "repeat(3, minmax(0, 1fr))",
  },
  gap: { xs: 2, md: 3 },
};

export function CourseCardSkeleton() {
  return (
    <Paper sx={{ overflow: "hidden" }}>
      <Skeleton variant="rectangular" height={148} sx={{ borderRadius: 0 }} />
      <Box sx={{ p: 2.5 }}>
        <Skeleton width="35%" height={16} />
        <Skeleton width="80%" height={26} sx={{ mt: 1 }} />
        <Skeleton width="100%" sx={{ mt: 1 }} />
        <Skeleton width="60%" />
      </Box>
    </Paper>
  );
}

/**
 * Whole-page placeholder shown while the first request is in flight.
 *   variant="cards"  → header + course-card grid
 *   variant="list"   → header + list rows (default)
 *   variant="detail" → back link + hero block + content blocks
 */
export function PageSkeleton({ variant = "list" }) {
  return (
    <Box aria-busy="true" aria-label="Loading" sx={{ animation: "lms-fade .3s both" }}>
      {variant === "detail" ? (
        <>
          <Skeleton width={70} height={20} sx={{ mb: 3 }} />
          <Paper sx={{ p: { xs: 3, md: 4 }, mb: 3 }}>
            <Skeleton width="20%" height={16} />
            <Skeleton width="55%" height={44} sx={{ mt: 1 }} />
            <Skeleton width="90%" sx={{ mt: 2 }} />
            <Skeleton width="70%" />
            <Skeleton variant="rounded" width={140} height={38} sx={{ mt: 3 }} />
          </Paper>
          <Paper sx={{ p: { xs: 3, md: 4 } }}>
            <Skeleton width="25%" height={26} />
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} variant="rounded" height={56} sx={{ mt: 2 }} />
            ))}
          </Paper>
        </>
      ) : (
        <>
          <Skeleton width={220} height={44} />
          <Skeleton width={340} sx={{ mb: 4, maxWidth: "80%" }} />
          {variant === "cards" ? (
            <Box sx={cardGrid}>
              {[0, 1, 2].map((i) => (
                <CourseCardSkeleton key={i} />
              ))}
            </Box>
          ) : (
            <Paper>
              {[0, 1, 2, 3, 4].map((i) => (
                <Stack
                  key={i}
                  direction="row"
                  spacing={2}
                  sx={{ alignItems: "center", px: 3, py: 2, borderTop: i ? 1 : 0, borderColor: "divider" }}
                >
                  <Skeleton variant="rounded" width={40} height={40} />
                  <Box sx={{ flexGrow: 1 }}>
                    <Skeleton width={`${50 - i * 5}%`} height={20} />
                    <Skeleton width="25%" height={16} />
                  </Box>
                  <Skeleton variant="rounded" width={72} height={22} />
                </Stack>
              ))}
            </Paper>
          )}
        </>
      )}
    </Box>
  );
}

/* ------------------------------------------------------------------ */
/* Course cover                                                        */
/* ------------------------------------------------------------------ */

// Muted, related tones — a course without a thumbnail gets one of these,
// chosen deterministically from its title so it never changes between visits.
const COVER_TONES = [
  { bg: "#DDE8E1", fg: "#1D5C4A" },
  { bg: "#EFE3CF", fg: "#7A4F12" },
  { bg: "#DCE5EE", fg: "#2C5578" },
  { bg: "#EBDDD8", fg: "#8A3F30" },
  { bg: "#E4E1EC", fg: "#4B4374" },
  { bg: "#E3E6D6", fg: "#55612A" },
];

function hash(str = "") {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

export function CourseCover({ title = "", src: rawSrc, height = 148, sx, className }) {
  // Accepts "/static/thumbnails/x.png" or a full URL — every page gets the same result.
  const src = buildAssetUrl(rawSrc);
  if (src) {
    return (
      <Box
        component="img"
        className={className}
        src={src}
        alt=""
        loading="lazy"
        sx={{ width: "100%", height, objectFit: "cover", display: "block", ...sx }}
      />
    );
  }
  const tone = COVER_TONES[hash(title) % COVER_TONES.length];
  const letter = (title.trim()[0] || "C").toUpperCase();
  return (
    <Box
      aria-hidden
      className={className}
      sx={{
        height,
        position: "relative",
        overflow: "hidden",
        bgcolor: (t) => (t.palette.mode === "dark" ? alpha(tone.bg, 0.12) : tone.bg),
        color: (t) => (t.palette.mode === "dark" ? tone.bg : tone.fg),
        // Fine ruled-paper lines: a quiet nod to notebooks.
        backgroundImage:
          "repeating-linear-gradient(0deg, transparent 0 21px, color-mix(in srgb, currentColor 9%, transparent) 21px 22px)",
        ...sx,
      }}
    >
      <Typography
        component="span"
        sx={{
          position: "absolute",
          left: 20,
          bottom: -18,
          fontFamily: FONT_DISPLAY,
          fontWeight: 500,
          fontSize: 112,
          lineHeight: 1,
          letterSpacing: "-0.04em",
          color: "inherit",
          opacity: 0.9,
          userSelect: "none",
        }}
      >
        {letter}
      </Typography>
    </Box>
  );
}
