// FxScreenShake — rung nhẹ toàn màn hình. Mount với `active={true}` để kích
// hoạt; tự tắt khi timeout. Drive bằng anime.js với random shake values để
// hiệu ứng tự nhiên hơn (CSS keyframe đều theo pattern cố định).

import React, { useEffect, useRef } from "react";
import { getAnime, preloadAnime } from "@shared/animation/useAnimeFx.js";

export function FxScreenShake({ active, intensity = "md", durationMs = 600 }) {
  const rootRef = useRef(null);

  useEffect(() => { preloadAnime(); }, []);

  useEffect(() => {
    if (!active || !rootRef.current) return undefined;
    if (typeof window === "undefined") return undefined;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return undefined;

    const amp = intensity === "lg" ? 14 : intensity === "sm" ? 5 : 9;
    let cancelled = false;
    let animInstance = null;

    getAnime().then((animate) => {
      if (cancelled || !rootRef.current) return;
      // Damped oscillation with alternating sign (coherent shake, not
      // random jitter) + a tiny rotation for punch. Deterministic
      // pattern reads as impact; pure random looked like a glitch.
      const steps = [
        [-1, 0.9], [1, -0.7], [-0.7, 0.5], [0.5, -0.35], [-0.25, 0.18], [0, 0],
      ];
      const seg = durationMs / steps.length;
      const keyframes = steps.map(([sx, sy], i) => ({
        translateX: sx * amp,
        translateY: sy * amp * 0.6,
        rotate: sx * amp * 0.045,
        duration: Math.round(seg * (i === 0 ? 0.7 : 1.15)),
        ease: i === 0 ? "outQuad" : "inOutSine",
      }));
      animInstance = animate(rootRef.current, {
        keyframes,
        duration: durationMs,
      });
    }).catch(() => { /* */ });

    return () => {
      cancelled = true;
      try { animInstance?.cancel?.(); } catch (_) { /* */ }
    };
  }, [active, intensity, durationMs]);

  if (!active) return null;

  return (
    <div
      ref={rootRef}
      className={`fx-shake fx-shake--${intensity} fx-shake--anime`}
      style={{
        position: "fixed",
        // Oversized by 24px on every side so the shake translate never
        // reveals the viewport edge behind the vignette.
        inset: -24,
        pointerEvents: "none",
        zIndex: 230,
        willChange: "transform",
      }}
      aria-hidden="true"
    />
  );
}