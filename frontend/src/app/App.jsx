import React, { Suspense, lazy, useEffect } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { ROUTES } from "@config/env.js";
import { ErrorBoundary } from "./ErrorBoundary.jsx";
import { LoadingScreen } from "../components/LoadingScreen.jsx";
import { SettingsModalRoot } from "../components/SettingsModalRoot.jsx";
import { RouteAnnouncer } from "../components/RouteAnnouncer.jsx";
import { AmbientBackdrop } from "../components/AmbientBackdrop.jsx";

// Static imports for all routes — eliminates the lazy-loading chunk-404 problem
// on Netlify where the fallback (index.html) may be served for stale chunks.
import LandingPage from "../pages/landing/LandingPage.jsx";
import LobbyPage from "../pages/lobby/LobbyPage.jsx";
const TestLobbyPage = lazy(() => import("../pages/test/TestLobbyPage.jsx"));
const GamePage = lazy(() => import("../pages/game/GamePage.jsx"));

export default function App() {
  const location = useLocation();
  const isGameRoute = location.pathname.startsWith("/game/");

  // Route-scoped performance kill-switch: mark <body> so global CSS can
  // suppress landing/lobby ambient animations ONLY inside the game room,
  // leaving the landing page's motion completely untouched.
  useEffect(() => {
    const route = location.pathname.startsWith("/game/") ? "game" : "other";
    document.body.setAttribute("data-route", route);
    return () => document.body.removeAttribute("data-route");
  }, [location.pathname]);

  return (
    <ErrorBoundary>
      {!isGameRoute && <AmbientBackdrop />}
      <RouteAnnouncer />
      <Suspense fallback={<LoadingScreen />}>
        <Routes location={location} key={location.pathname}>
          <Route path={ROUTES.landing} element={<LandingPage />} />
          <Route path="/test" element={<TestLobbyPage />} />
          <Route path={ROUTES.lobby} element={<LobbyPage />} />
          <Route path="/game/:roomId" element={<GamePage />} />
          <Route path="*" element={<Navigate to={ROUTES.landing} replace />} />
        </Routes>
      </Suspense>
      <SettingsModalRoot />
    </ErrorBoundary>
  );
}