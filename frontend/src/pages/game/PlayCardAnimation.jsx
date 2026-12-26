// PlayCardAnimation — card flies hand → discard pile, then fades into pile.
// Single GPU timeline: transform (translate/rotate/scale) + opacity only.
// No left/top animation, no filter animation, no competing instances.

import React, { useEffect, useRef } from "react";
import { cardImageUrl } from "@games/exploding-cats/cardCloudinary.js";
import { FxBurst } from "./FxBurst.jsx";
import { getAnime, preloadAnime } from "@shared/animation/useAnimeFx.js";

const FLIGHT_MS = 580; // card touchdown moment (FxBurst anchor)
const CARD_W = 96;
const CARD_H = 137;

export function PlayCardAnimation({ sourceRect, cardKey, targetRect, onComplete }) {
  const cardRef = useRef(null);
  const haloRef = useRef(null);
  const doneRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);

  useEffect(() => { preloadAnime(); }, []);

  useEffect(() => {
    if (!sourceRect || !cardRef.current) {
      if (!doneRef.current) { doneRef.current = true; onCompleteRef.current?.(); }
      return undefined;
    }
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      const t = setTimeout(() => onCompleteRef.current?.(), 60);
      return () => clearTimeout(t);
    }

    let cancelled = false;
    let inst = null;
    let haloInst = null;

    const startX = sourceRect.left + sourceRect.width / 2;
    const startY = sourceRect.top + sourceRect.height / 2;
    const endX = targetRect ? targetRect.left + targetRect.width / 2 : startX;
    const endY = targetRect ? targetRect.top + targetRect.height / 2 : startY;
    const dist = Math.hypot(endX - startX, endY - startY);
    const apexLift = Math.min(110, Math.max(40, dist * 0.14));

    getAnime().then((animate) => {
      if (cancelled || !cardRef.current) return;
      const card = cardRef.current;
      card.style.left = "0px";
      card.style.top = "0px";

      // 120 emerge + 270 rise + 190 descend (= FLIGHT_MS touchdown)
      // + 110 settle-fade = 690ms total.
      inst = animate(card, {
        keyframes: [
          { translateX: startX - CARD_W / 2, translateY: startY - CARD_H / 2, rotate: -7, scale: 0.86, opacity: 0, duration: 0 },
          { translateX: startX - CARD_W / 2, translateY: startY - CARD_H / 2, rotate: -7, scale: 1.02, opacity: 1, duration: 120, ease: "outQuad" },
          { translateX: (startX + endX) / 2 - CARD_W / 2, translateY: Math.min(startY, endY) - apexLift - CARD_H / 2, rotate: -3, scale: 1.06, duration: 270, ease: "outQuint" },
          { translateX: endX - CARD_W / 2, translateY: endY - CARD_H / 2, rotate: 2, scale: 0.94, duration: FLIGHT_MS - 390, ease: "inOutQuart" },
          { translateX: endX - CARD_W / 2, translateY: endY - CARD_H / 2, rotate: 0, scale: 0.74, opacity: 0, duration: 110, ease: "inCubic" },
        ],
        duration: FLIGHT_MS + 110,
        onComplete: () => { if (!doneRef.current) { doneRef.current = true; onCompleteRef.current?.(); } },
      });

      if (haloRef.current) {
        haloInst = animate(haloRef.current, {
          translateX: startX - 60, translateY: startY - 60,
          scale: [0.5, 1.45, 0.9], opacity: [0, 0.75, 0],
          duration: 420, ease: "outCubic",
        });
      }
    }).catch(() => { if (!doneRef.current) { doneRef.current = true; onCompleteRef.current?.(); } });

    return () => {
      cancelled = true;
      try { inst?.cancel?.(); } catch (_) { /* */ }
      try { haloInst?.cancel?.(); } catch (_) { /* */ }
    };
  }, [sourceRect, targetRect]);

  if (!sourceRect) return null;

  const startX = sourceRect.left + sourceRect.width / 2;
  const startY = sourceRect.top + sourceRect.height / 2;
  const endX = targetRect ? targetRect.left + targetRect.width / 2 : startX;
  const endY = targetRect ? targetRect.top + targetRect.height / 2 : startY;

  return (
    <>
      <div
        ref={haloRef}
        className="play-card-anim__halo play-card-anim__halo--anime"
        style={{ position: "fixed", left: 0, top: 0, width: 120, height: 120, zIndex: 194, pointerEvents: "none", willChange: "transform, opacity" }}
        aria-hidden="true"
      />
      <div
        ref={cardRef}
        className="play-card-anim play-card-anim--anime"
        style={{
          position: "fixed", left: 0, top: 0, width: CARD_W, height: CARD_H, zIndex: 195,
          pointerEvents: "none", willChange: "transform, opacity",
          transform: `translate3d(${startX - CARD_W / 2}px, ${startY - CARD_H / 2}px, 0)`,
        }}
      >
        <img src={cardImageUrl(cardKey)} alt="" draggable={false} />
      </div>
      <FxBurst anchor={{ x: endX, y: endY }} fxKey={cardKey} size="lg" id={`play-${cardKey}-${startX}`} delayMs={FLIGHT_MS - 60} />
    </>
  );
}
