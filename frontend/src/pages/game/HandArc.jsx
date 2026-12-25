// HandArc — render the local player's hand of cards in a fanned arc.
//
// Pure CSS motion (GPU transform only, driven by custom properties):
//   • Base transform: rotate(var(--arc-rot)) translateY(var(--arc-lift))
//   • Hover/focus: --hover-lift / --hover-scale flip on, the transform
//     transition (spring cubic-bezier) animates between states — no JS
//     per-frame writes, so nothing fights the transition and hover can
//     never snap the card's rotation away.
//   • Entry: hand-card-enter keyframes (staggered via --enter-delay),
//     referencing the same arc vars so the settle lands exactly on the
//     fanned position.
//   • Fresh draw: hand-card-fresh keyframes, also var-based.
//
// Keys are stable per card occurrence (`${key}#${occurrence}`) so playing
// a card from the middle of the hand doesn't remount (and re-animate)
// every card after it.

import React, { memo, useState } from "react";
import { cardImageUrl } from "@games/exploding-cats/cardCloudinary.js";
import { CARD_LABELS } from "./cardLabels.js";

const BACK_URL = cardImageUrl("back");

// ── Arc geometry helpers ────────────────────────────────────────────
function arcStep(total) {
  if (total <= 5) return 95;
  if (total <= 8) return 72;
  if (total <= 12) return 55;
  if (total <= 16) return 42;
  return 32;
}

function slotArc(index, total) {
  const t = total <= 1 ? 0.5 : index / (total - 1);
  const totalRot = Math.max(10, 32 - (total - 5) * 1.4);
  const rot = (t - 0.5) * totalRot;
  const lift = Math.sin(t * Math.PI) * Math.min(28, 38 / Math.sqrt(total));
  return { rot: -rot, lift: -lift };
}

function HandArcImpl({ hand, selectedIndex, onSelectCard, lastDrawnKey }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const total = hand?.length || 0;

  if (total === 0) {
    return (
      <div className="hand-arc hand-arc--empty">
        <div style={{ opacity: 0.4, fontSize: 14 }}>Không có lá nào</div>
      </div>
    );
  }
  const step = arcStep(total);

  // Occurrence counter per card key, so React keys stay stable when a
  // card is removed from the middle of the hand.
  const seen = new Map();

  return (
    <div className="hand-arc" style={{ "--hand-step": `${step}px` }}>
      {hand.map((key, idx) => {
        const occurrence = seen.get(key) || 0;
        seen.set(key, occurrence + 1);
        const { rot, lift } = slotArc(idx, total);
        const selected = selectedIndex === idx;
        const hovered = hoveredIdx === idx;
        const isFresh = !!lastDrawnKey && key === lastDrawnKey &&
          !hand.slice(idx + 1).includes(lastDrawnKey);
        const offset = (idx - (total - 1) / 2) * step;
        const styleVars = {
          left: `calc(50% + ${offset.toFixed(1)}px)`,
          "--arc-rot": `${rot.toFixed(1)}deg`,
          "--arc-lift": `${lift.toFixed(1)}px`,
          "--enter-delay": `${Math.min(idx, 5) * 55}ms`,
          zIndex: 10 + idx + (hovered ? 1000 : 0),
        };
        const url = cardImageUrl(key);
        const meta = CARD_LABELS[key] || { label: key, description: "" };
        const tooltipId = `hand-card-tip-${idx}`;
        return (
          <button
            key={`${key}#${occurrence}`}
            type="button"
            className={[
              "hand-card",
              selected ? "hand-card--selected" : "",
              hovered ? "hand-card--hovered" : "",
              isFresh ? "hand-card--fresh" : "",
            ].filter(Boolean).join(" ")}
            style={styleVars}
            onClick={() => onSelectCard?.(idx, key)}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
            onFocus={() => setHoveredIdx(idx)}
            onBlur={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
            aria-label={meta.label}
            aria-describedby={tooltipId}
            data-card-key={key}
          >
            <img
              src={url || BACK_URL}
              alt={meta.label}
              draggable={false}
              loading="lazy"
              onError={(e) => {
                if (e.currentTarget.src !== BACK_URL) e.currentTarget.src = BACK_URL;
              }}
            />
            <span
              id={tooltipId}
              role="tooltip"
              className={`hand-card__tooltip${hovered ? " hand-card__tooltip--visible" : ""}`}
            >
              <span className="hand-card__tooltip-title">{meta.label}</span>
              <span className="hand-card__tooltip-desc">{meta.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Memoised: GamePage re-renders every second (turn clock), but the hand
// only needs to re-render when its own props change. `onSelectCard` is a
// stable useCallback in GamePage and `hand` keeps identity across ticks.
export const HandArc = memo(HandArcImpl);
