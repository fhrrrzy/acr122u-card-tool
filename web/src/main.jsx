import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

// Follow the OS light/dark setting (what people expect from desktop-style tools)
const mq = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => {
  document.documentElement.classList.toggle("dark", mq.matches);
  document.documentElement.setAttribute("data-theme", mq.matches ? "dark" : "light");
};
applyTheme();
mq.addEventListener("change", applyTheme);

createRoot(document.getElementById("root")).render(<App />);
