import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import { applyDocumentLang, getLang, onLangChange } from "./i18n";
import { App } from "./App";
import "./styles/phase4-a.css";
import "./styles/phase4-b.css";
import "./styles/polish.css";
import "./styles/media.css";
import "./styles/hiring.css";
import "./styles/rtl-auto.css";
import "./styles/rtl.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root not found");
}

applyDocumentLang();

// Switching the language re-renders every screen in the new language
function Root() {
  const [lang, setLangState] = useState(getLang());
  useEffect(() => onLangChange(setLangState) as () => void, []);
  return <App key={lang} />;
}

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
