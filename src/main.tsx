import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import { LiveBoard } from "./pages/LiveBoard.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import "./index.css";

// The Live Board is a separate public, no-login route meant to be kept open
// on a shared monitor/TV. It intentionally bypasses the App shell (Navbar,
// auth, view-state) entirely so it never requires staff to log in.
const isLiveBoardRoute = window.location.pathname.replace(/\/+$/, "") === "/live-board";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {isLiveBoardRoute ? <LiveBoard /> : <App />}
    </ErrorBoundary>
  </React.StrictMode>
);
