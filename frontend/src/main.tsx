import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/figtree/wght.css";
import "@fontsource-variable/estedad/wght.css";
import "./index.css";
import App from "./App";
import { I18nProvider } from "./contexts/I18nContext";
import { BookmarkProvider } from "./contexts/BookmarkContext";
import { ProgressProvider } from "./contexts/ProgressContext";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <BookmarkProvider>
        <ProgressProvider>
          <App />
        </ProgressProvider>
      </BookmarkProvider>
    </I18nProvider>
  </StrictMode>
);
