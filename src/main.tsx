import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./design-system/tokens.css";
import "./styles.css";
import "./design-system/v31-overrides.css";
import "./design-system/v32-workspace.css";
import "./design-system/v4-3d.css";
import "./design-system/v4-app.css";
import "./design-system/v4-fullscreen.css";
import "./design-system/v4-atelier.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if (import.meta.env.PROD && typeof window !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service worker registration is optional enhancement.
    });
  });
}

