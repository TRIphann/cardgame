// DrawAnimation — deck → hand. Single GPU timeline (transform+opacity).
import React, { useEffect, useRef } from "react";
import { cardImageUrl } from "@games/exploding-cats/cardCloudinary.js";
import { getAnime, preloadAnime } from "@shared/animation/useAnimeFx.js";

const CARD_W = 110;
const CARD_H = 157;
const FLIGHT_MS = 600;

export function DrawAnimation({ sourceRect, targetRect, revealKey, onComplete }) {
  const cardRef = useRef(null);
  const innerRef = useRef(null);
  const haloRef = useRef(null);
  const burstRef = useRef(null);
  const doneRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);

  useEffect(() => { preloadAnime(); }, []);

  useEffect(() => {
    if (!sourceRect || !targetRect || !cardRef.current) {
      if (!doneRef.current) { doneRef.current = true; onCompleteRef.current?.(); }
      return undefined;
    }
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      const t = setTimeout(() => onCompleteRef.current?.(), 60);
      return () => clearTimeout(t);
    }
    let cancelled = false;
    const insts = [];
    const startX = sourceRect.left + sourceRect.width / 2;
    const startY = sourceRect.top + sourceRect.height / 2;
    const endX = targetRect.left + targetRect.width / 2;
    const endY = targetRect.top + targetRect.height / 2;
    const apexY = Math.min(startY, endY) - 120;

    getAnime().then((animate) => {
      if (cancelled || !cardRef.current) return;
      const card = cardRef.current;
      card.style.left = "0px"; card.style.top = "0px";

      insts.push(animate(card, {
        keyframes: [
          { translateX: startX - CARD_W / 2, translateY: startY - CARD_H / 2, rotate: 4, scale: 0.82, opacity: 0, duration: 0 },
          { translateX: startX - CARD_W / 2, translateY: startY - CARD_H / 2, rotate: 4, scale: 1, opacity: 1, duration: 150, ease: "outCubic" },
          { translateX: (startX + endX) / 2 - CARD_W / 2, translateY: apexY - CARD_H / 2, rotate: -3, scale: 1.05, duration: 260, ease: "outCubic" },
          { translateX: endX - CARD_W / 2, translateY: endY - CARD_H / 2, rotate: 0, scale: 1, duration: FLIGHT_MS - 410, ease: "inOutCubic" },
          { translateX: endX - CARD_W / 2, translateY: endY - CARD_H / 2, scale: 1.06, duration: 90, ease: "outQuad" },
          { translateX: endX - CARD_W / 2, translateY: endY - CARD_H / 2, scale: 0.72, opacity: 0, duration: 160, ease: "inQuad" },
        ],
        duration: FLIGHT_MS + 250,
        onComplete: () => { if (!doneRef.current) { doneRef.current = true; onCompleteRef.current?.(); } },
      }));

      if (innerRef.current && revealKey && revealKey !== "bomb") {
        const inner = innerRef.current;
        inner.style.transform = "rotateY(0deg)";
        insts.push(animate(inner, {
          rotateY: [0, 180], duration: 300, delay: 330, ease: "inOutCubic",
          onComplete: () => { inner.style.transform = "rotateY(180deg)"; },
        }));
      }
      if (haloRef.current) {
        insts.push(animate(haloRef.current, {
          translateX: startX - 90, translateY: startY - 90,
          scale: [0.4, 1.5, 0.9], opacity: [0, 0.8, 0], duration: 420, ease: "outCubic",
        }));
      }
      if (burstRef.current) {
        const burst = burstRef.current;
        burst.style.left = "0px"; burst.style.top = "0px";
        insts.push(animate(burst, {
          translateX: endX - 60, translateY: endY - 60,
          scale: [0.5, 1.5, 1.1], opacity: [0, 0.9, 0], duration: 380, delay: FLIGHT_MS, ease: "outCubic",
        }));
      }
    }).catch(() => { if (!doneRef.current) { doneRef.current = true; onCompleteRef.current?.(); } });

    return () => { cancelled = true; insts.forEach((i) => { try { i?.cancel?.(); } catch (_) { /* */ } }); };
  }, [sourceRect, targetRect, revealKey]);

  if (!sourceRect || !targetRect) return null;
  const startX = sourceRect.left + sourceRect.width / 2;
  const startY = sourceRect.top + sourceRect.height / 2;

  return (
    <>
      <div ref={haloRef} className="draw-source-glow draw-source-glow--anime" style={{ width: 180, height: 180, position: "fixed", left: 0, top: 0, pointerEvents: "none", zIndex: 193, willChange: "transform, opacity" }} aria-hidden="true" />
      <div ref={cardRef} className="draw-card draw-card--anime" style={{ width: CARD_W, height: CARD_H, position: "fixed", left: 0, top: 0, zIndex: 196, pointerEvents: "none", willChange: "transform, opacity", transform: `translate3d(${startX - CARD_W / 2}px, ${startY - CARD_H / 2}px, 0)` }}>
        <div ref={innerRef} className="draw-card__inner" style={{ transformStyle: "preserve-3d" }}>
          <div className="draw-card__face draw-card__face--back"><img src={cardImageUrl("back")} alt="" draggable={false} /></div>
          <div className="draw-card__face draw-card__face--front"><img src={cardImageUrl(revealKey || "back")} alt="" draggable={false} /></div>
        </div>
      </div>
      <div ref={burstRef} className="draw-landing-burst draw-landing-burst--anime" style={{ width: 120, height: 120, position: "fixed", left: 0, top: 0, pointerEvents: "none", zIndex: 197, willChange: "transform, opacity" }} aria-hidden="true" />
    </>
  );
}
