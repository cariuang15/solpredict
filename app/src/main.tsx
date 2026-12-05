import "./polyfills";
import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";

// Dynamic import after the polyfill: ESM imports are hoisted, so a static
// `import App from "./App"` here would run before the Buffer polyfill is
// installed (the pm-AMM kit's own gotcha note).
void import("./App").then(({ default: App }) => {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
