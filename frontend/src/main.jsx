/**
 * React entry point.
 *
 *   <BrowserRouter>            ← URL-based routing
 *     <ThemeModeProvider>      ← light/dark, includes ThemeProvider+CssBaseline
 *       <App />
 *     </ThemeModeProvider>
 *   </BrowserRouter>
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import App from "./App.jsx";
import { ThemeModeProvider } from "./theme/ThemeModeContext.jsx";
import "@fontsource-variable/inter";
import "@fontsource-variable/fraunces";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeModeProvider>
        <App />
      </ThemeModeProvider>
    </BrowserRouter>
  </StrictMode>,
);
