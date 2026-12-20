import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { installGlobalErrorHandlers } from "./lib/reportError";

installGlobalErrorHandlers();

async function bootstrap() {
  // Yalnızca geliştirmede: `/?mock` ile Tauri olmadan arayüzü tarayıcıda gör.
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has("mock")) {
    const { installTauriMock } = await import("./dev/tauriMock");
    installTauriMock();
  }

  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
