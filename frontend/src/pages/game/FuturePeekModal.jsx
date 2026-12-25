//
// Per the user-confirmed spec:
//   1. After the 5s Nope window, reveal the next 3 cards in exact draw order
//      (left = next card actor draws, middle = next player, right = next player)
//   2. ALL game actions are blocked while the modal is open
//   3. Auto-close after 3 seconds (mirrors GameService.FuturePeekSeconds)
//   4. Manual 'X' close requires a confirmation dialog if >10s remain
//      (handled by the parent via onRequestClose / confirmClose props)

import React, { useEffect, useRef, useState } from "react";
import { cardImageUrl } from "@games/exploding-cats/cardCloudinary.js";
import { getCardLabel } from "./cardLabels.js";

// Mirrors GameService.FuturePeekSeconds (3).
const FUTURE_PEEK_MS = 3_000;
const FLIP_STAGGER_MS = 120; // ms between each card flip

export function FuturePeekModal({
  peek,
  onClose,
  onRequestClose,
  originRect,
}) {
  const [revealedCount, setRevealedCount] = useState(0);
    const modalRef = useRef(null);

  // Flip all 3 cards face-up as soon as the modal opens (after Nope window)
  useEffect(() => {
    if (!peek || peek.length === 0) return undefined;
    setRevealedCount(0);
    const timers = peek.map((_, idx) =>
      setTimeout(() => setRevealedCount(idx + 1), idx * FLIP_STAGGER_MS)
    );
    return () => timers.forEach(clearTimeout);
  }, [peek]);

  // Auto-close after 3s (mirrors server sweeper)
  useEffect(() => {
    if (!peek || peek.length === 0) return undefined;
    const t = setTimeout(() => onClose?.(), FUTURE_PEEK_MS);
    return () => clearTimeout(t);
  }, [peek, onClose]);

  // ESC / X → ask parent for confirmation when >10s left
  const requestClose = () => {
    if (onRequestClose) onRequestClose();
    else onClose?.();
  };
  useEffect(() => {
    const handler = (e) => {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      requestClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  });

  if (!peek || peek.length === 0) return null;

  const cardW  = 130;
  const cardH  = 186;
  const vw     = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh     = typeof window !== "undefined" ? window.innerHeight : 720;
  const gap    = 28;
  const totalW = peek.length * cardW + (peek.length - 1) * gap;
  const targetX = vw / 2 - totalW / 2;
  const targetY = vh * 0.36;

  const flyFromX = originRect
    ? originRect.left + originRect.width / 2 - cardW / 2
    : vw / 2 - cardW / 2;
  const flyFromY = originRect
    ? originRect.top + originRect.height / 2 - cardH / 2
    : vh * 0.5;

  const shimmerN = 8;
  const shimmers = Array.from({ length: shimmerN }).map((_, i) => ({
    i,
    baseX: vw / 2 - 180 + (i % 4) * 90,
    baseY: vh * 0.28 + Math.floor(i / 4) * 120,
    delay: i * 280,
  }));

  return (
    <div ref={modalRef} className="future-peek-scene" role="dialog" aria-modal="true">
      {/* A11Y: visually hidden */}
      <div id="fpm-desc" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)", whiteSpace: "nowrap" }}>
        Xem trước 3 lá: {peek.map((k) => getCardLabel(k).label).join(", ")}. Trái = bạn rút tiếp.
      </div>

      {/* Purple glow backdrop */}
      <div className="future-peek-glow-backdrop" aria-hidden="true" />

      {/* Floating shimmer particles */}
      {shimmers.map((s) => (
        <div
          key={s.i}
          className="fp-particle"
          style={{
            left: s.baseX,
            top:  s.baseY,
            animationDelay: `${s.delay}ms`,
          }}
        />
      ))}

      {/* Cards — all face-down during mandatory wait, then flip one by one */}
      <div className="future-peek-stage">
        {peek.map((key, i) => {
          // When locked: no card is revealed yet (all face-down)
          // When unlocked: cards flip based on revealedCount
          const revealed = i < revealedCount;
          const cardX = targetX + i * (cardW + gap);
          const cardY = targetY;
          return (
            <div
              key={i}
              className={`fp-card${revealed ? " fp-card--revealed" : ""}`}
              style={{
                left: `${cardX}px`,
                top: `${cardY}px`,
                "--fp-fly-x": `${flyFromX - cardX}px`,
                "--fp-fly-y": `${flyFromY - cardY}px`,
                animationDelay: `${i * 80}ms`,
                zIndex: 246 + i,
              }}
            >
              <div className="fp-card__inner">
                <div className="fp-card__face fp-card__face--back">
                  <img src={cardImageUrl("back")} alt="" draggable={false} />
                </div>
                <div className="fp-card__face fp-card__face--front">
                  <img src={cardImageUrl(key) || cardImageUrl("back")} alt={getCardLabel(key).label} draggable={false} />
                </div>
              </div>
              <div className="fp-card__halo" aria-hidden="true" />
            </div>
          );
        })}
      </div>

      {/* Info pill */}
      <div className="future-peek-info">
        <div className="future-peek-info__title">Xem trước 3 lá</div>
        <div className="future-peek-info__sub">
          <>Lá trái = bạn rút tiếp. Hai lá còn lại = người kế tiếp. Tự đóng sau 3s.</>
        </div>
        <button
          type="button"
          className="future-peek-info__close"
          onClick={requestClose}
          aria-label="Đóng peek"
          aria-describedby="fpm-desc"
        >
          ✕ Đóng
        </button>
      </div>
    </div>
  );
}
