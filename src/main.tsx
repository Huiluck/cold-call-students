import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

// A file dropped outside the import dialog must never navigate the webview.
const dragsFiles = (e: DragEvent) =>
  Array.from(e.dataTransfer?.types ?? []).includes("Files");
window.addEventListener("dragover", (e) => { if (dragsFiles(e)) e.preventDefault(); });
window.addEventListener("drop", (e) => { if (dragsFiles(e)) e.preventDefault(); });

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
