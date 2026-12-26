// ActionCardReveal — centre-screen reveal of a played action / Nope card.
//
// GPU-only motion: the card wrapper is pinned at left:0/top:0 and moved
// exclusively with translate3d/scale/rotate keyframes. The previous
// version animated `left`/`top` every frame (layout thrash → the
// "plastic, jerky" feel) and animated `filter: brightness` on the
// flipping inner (expensive repaint). Both are gone:
//   • flight  = translateX/translateY/scale/rotate on the wrapper
//   • punch   = scale pulse on the wrapper (no filter animation)
//   • inner   = static rotateY(180deg) so the FRONT face is visible
//     from mount (see bugfix note below); the pulse gives the flip feel
//     without a 3D spin that can strand the card face-down.
//   • halo    = centred with translate inside its own keyframes so
//     anime.js never drops a CSS translate(-50%,-50%).
//   • label   = full-width centred strip; only translateY/opacity.

import React, { useEffect, useRef, useState } from "react";
import { cardImageUrl } from "@games/exploding-cats/cardCloudinary.js";
import { getCardLabel } from "./cardLabels.js";
import { getAnime, preloadAnime } from "@shared/animation/useAnimeFx.js";

const FLIP_MS = 860;
const HOLD_MS = 0;
const EXIT_MS = 380;
const CARD_W = 220;
const CARD_H = 314;
const HALO_W = CARD_W * 1.5;
const HALO_H = CARD_H * 1.5;

const HALO_COLOR = {
  attack: "rgba(255, 88, 88, 0.55)",
  skip: "rgba(122, 223, 255, 0.55)",
  favor: "rgba(255, 215, 130, 0.55)",
  future: "rgba(154, 120, 255, 0.55)",
  shuffle: "rgba(95, 220, 182, 0.55)",
  nope: "rgba(255, 90, 110, 0.55)",
  general: "rgba(255, 215, 160, 0.55)",
};

export function ActionCardReveal({
  cardKey,
  byMemberName,
  isNopeChain,
  chainCount,
  nopeRemainingMs,
  originRect,
}) {
  const [show, setShow] = useState(true);
  const [phase, setPhase] = useState("in");
  const haloRef = useRef(null);
  const cardRef = useRef(null);
  const labelRef = useRef(null);

  useEffect(() => { preloadAnime(); }, []);

  // `key` on <ActionCardReveal> (set in GamePage) forces a remount per
  // new card, so mount-only timers are correct here.
  useEffect(() => {
    const t1 = setTimeout(() => setPhase("hold"), FLIP_MS);
    const t2 = setTimeout(() => setPhase("out"), FLIP_MS + HOLD_MS);
    const t3 = setTimeout(() => setShow(false), FLIP_MS + HOLD_MS + EXIT_MS);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, []);

  useEffect(() => {
    if (!show || !cardRef.current || !haloRef.current) return undefined;
    if (typeof window === "undefined") return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;

    let cancelled = false;
    const instances = [];

    getAnime().then((animate) => {
      if (cancelled || !cardRef.current) return;
      const card = cardRef.current;
      const halo = haloRef.current;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const endX = vw / 2 - CARD_W / 2;
      const endY = vh / 2 - CARD_H / 2;
      const cx = vw / 2;
      const cy = vh / 2;

      let startX = endX, startY = endY, inFlight = false;
      if (originRect && originRect.width && originRect.height) {
        startX = originRect.left + (originRect.width - CARD_W) / 2;
        startY = originRect.top + (originRect.height - CARD_H) / 2;
        inFlight = true;
      }
      const dist = Math.hypot(endX - startX, endY - startY);
      const apexLift = Math.min(150, Math.max(50, dist * 0.18));
      const apexX = (startX + endX) / 2;
      const apexY = Math.min(startY, endY) - apexLift;
      const tilt = endX >= startX ? 4 : -4;

      // Halo: centred via translate in every keyframe.
      instances.push(animate(halo, {
        keyframes: [
          { translateX: cx - HALO_W / 2, translateY: cy - HALO_H / 2, scale: 0.5, opacity: 0, duration: 0 },
          { translateX: cx - HALO_W / 2, translateY: cy - HALO_H / 2, scale: 1.15, opacity: 0.9, duration: 500, ease: "outExpo" },
          { translateX: cx - HALO_W / 2, translateY: cy - HALO_H / 2, scale: 1, opacity: 0.7, duration: 300, ease: "outQuad" },
        ],
      }));

      if (inFlight) {
        // Arc flight — transform only, never left/top. Durations sum to
        // FLIP_MS (110 + 330 + 240 + 80 + 100) so the entry timeline is
        // fully finished before the exit timeline starts.
        instances.push(animate(card, {
          keyframes: [
            { translateX: startX, translateY: startY, scale: 0.6, rotate: -tilt, opacity: 0, duration: 0 },
            { translateX: startX, translateY: startY, scale: 0.88, rotate: -tilt, opacity: 1, duration: 110, ease: "outQuad" },
            { translateX: apexX, translateY: apexY, scale: 1.07, rotate: tilt, duration: 330, ease: "outQuint" },
            { translateX: endX, translateY: endY, scale: 1.03, rotate: 0, duration: 240, ease: "inOutQuart" },
            // Landing punch (replaces the old filter-brightness pulse
            // on the inner — scale only, so the card never repaints
            // its filter chain and the face never flickers).
            { translateX: endX, translateY: endY, scale: 0.96, duration: 80, ease: "outQuad" },
            { translateX: endX, translateY: endY, scale: 1, duration: 100, ease: "outExpo" },
          ],
        }));
      } else {
        instances.push(animate(card, {
          keyframes: [
            { translateX: endX, translateY: endY, scale: 0.45, opacity: 0, duration: 0 },
            { translateX: endX, translateY: endY, scale: 1.06, opacity: 1, duration: 400, ease: "outExpo" },
            { translateX: endX, translateY: endY, scale: 1, duration: 180, ease: "outQuad" },
          ],
        }));
      }

      if (labelRef.current) {
        instances.push(animate(labelRef.current, {
          keyframes: [
            { translateY: 18, opacity: 0, duration: 0 },
            { translateY: 0, opacity: 1, duration: 420, delay: FLIP_MS - 120, ease: "outExpo" },
          ],
        }));
      }

      // Exit — transform/opacity only.
      const exitId = setTimeout(() => {
        if (cancelled) return;
        instances.push(animate(card, {
          translateX: endX, translateY: endY + 26, scale: 0.82, opacity: 0,
          duration: EXIT_MS, ease: "inCubic",
        }));
        instances.push(animate(halo, {
          translateX: cx - HALO_W / 2, translateY: cy - HALO_H / 2, scale: 1.5, opacity: 0,
          duration: EXIT_MS, ease: "outQuad",
        }));
        if (labelRef.current) {
          instances.push(animate(labelRef.current, { opacity: 0, duration: 180, ease: "outQuad" }));
        }
      }, FLIP_MS + HOLD_MS);
      instances.push({ cancel: () => clearTimeout(exitId) });
    }).catch(() => { /* */ });

    return () => {
      cancelled = true;
      instances.forEach((i) => { try { i?.cancel?.(); } catch (_) { /* */ } });
    };
  }, [show, cardKey, originRect?.left, originRect?.top]);

  if (!show) return null;

  const safeCardKey = cardKey || "general";
  const url = cardImageUrl(safeCardKey);
  const meta = getCardLabel(safeCardKey);
  const haloColor = HALO_COLOR[safeCardKey] || HALO_COLOR.general;
  const remainingSec = nopeRemainingMs != null ? Math.max(0, nopeRemainingMs / 1000) : null;

  return (
    <>
      <div className="card-flip-scene" aria-hidden="true">
        <div
          ref={haloRef}
          className="card-flip-halo card-flip-halo--anime"
          style={{
            left: 0, top: 0,
            width: HALO_W, height: HALO_H,
            background: `radial-gradient(ellipse, ${haloColor} 0%, transparent 60%)`,
            opacity: 0, willChange: "transform, opacity",
          }}
        />
        <div
          ref={cardRef}
          className="card-flip card-flip--anime"
          style={{
            left: 0, top: 0,
            width: CARD_W, height: CARD_H,
            transformStyle: "preserve-3d",
            willChange: "transform, opacity",
          }}
          aria-label={`${byMemberName || ""} vừa dùng ${meta.label}`}
        >
          {/* Static rotateY(180deg): front face visible from mount.
              The previous inner scale/filter pulse is replaced by the
              wrapper landing punch above, so no JS touches this node. */}
          <div className="card-flip__inner" style={{ transform: "rotateY(180deg)" }}>
            <div className="card-flip__face card-flip__face--back">
              <img src={cardImageUrl("back")} alt="" draggable={false} />
            </div>
            <div className="card-flip__face card-flip__face--front">
              <img src={url || cardImageUrl("back")} alt={meta.label} draggable={false} />
            </div>
          </div>
        </div>
      </div>
      {phase !== "out" && (
        <div ref={labelRef} className="card-flip-label card-flip-label--anime" style={{ opacity: 0, willChange: "transform, opacity" }}>
          <span>
            {byMemberName || (isNopeChain ? "Ai đó" : "Bạn")}
            {isNopeChain
              ? ` đã dùng Cản${chainCount > 1 ? ` × ${chainCount}` : ""}`
              : ` đã dùng ${meta.label}`}
          </span>
          {remainingSec != null && (
            <span className="card-flip-label__count">
              {remainingSec.toFixed(1)}s để cản
            </span>
          )}
        </div>
      )}
    </>
  );
}
