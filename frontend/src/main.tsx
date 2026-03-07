import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { ThemeProvider } from "./contexts/ThemeContext";
import { I18nProvider } from "./contexts/I18nContext";
import { BookmarkProvider } from "./contexts/BookmarkContext";
import { ProgressProvider } from "./contexts/ProgressContext";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <BookmarkProvider>
          <ProgressProvider>
            <App />
          </ProgressProvider>
        </BookmarkProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>
);
