import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { OsvaMotionProvider } from "./components/ui/osva-motion-provider";
import { syncThemeFromPreference } from "./lib/theme-preference";
import "./styles.css";

syncThemeFromPreference();

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("Console root element not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <OsvaMotionProvider>
      <App />
    </OsvaMotionProvider>
  </StrictMode>,
);
