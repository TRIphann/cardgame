// DefuseModal — premium cinematic "Cứu bom!" Modal.
//   • Bomb glow pulse + screen tint
//   • 5 numbered position buttons (1..5) + 1 dedicated "Ngẫu nhiên" button
//   • Hover/select glow cường đại cao
//   • Sparkle bursts liên tục quanh modal
//
// Slot index semantics (sent to server UseDefuseAsync):
//   1..5  → insert bomb at that position (1 = top, 5 = deeper in deck)
//   -1    → server picks a random valid position
//
// Animation drive bằng anime.js:
import React, { useEffect, useRef, useState } from "react";
import { FxBurst } from "./FxBurst.jsx";
import { cardImageUrl } from "@games/exploding-cats/cardCloudinary.js";
import { getAnime, preloadAnime } from "@shared/animation/useAnimeFx.js";
import { useModalA11y } from "@shared/hooks/useModalA11y.js";

const SLOTS = [
  { idx: 1, label: "Trên cùng", sub: "Rút tiếp", tint: "#ff8a7a" },
  { idx: 2, label: "Vị trí 2", sub: "+1", tint: "#ff8a4a" },
  { idx: 3, label: "Vị trí 3", sub: "+2", tint: "#ffaa5a" },
  { idx: 4, label: "Vị trí 4", sub: "+3", tint: "#ffce7a" },
  { idx: 5, label: "Dưới cùng", sub: "Sâu nhất", tint: "#ffeaa3" },
];
const RANDOM_SLOT = { idx: -1, label: "Ngẫu nhiên", sub: "Hệ thống chọn", tint: "#9a78ff" };

export function DefuseModal({ onConfirm, onSkip }) {
  const [tickKey, setTickKey] = useState(0);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const modalRef = useRef(null);
  const scrimRef = useRef(null);
  const dangerRef = useRef(null);
  const bombRef = useRef(null);
  const bombHaloRef = useRef(null);
  const pulseRefs = useRef([]);
  const slotRefs = useRef([]);
  const titleId = "dm-title";

  const [vp, setVp] = useState(() =>
    typeof window !== "undefined" ? { w: window.innerWidth, h: window.innerHeight } : { w: 1280, h: 720 }
  );

  useEffect(() => {
    const measure = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => { preloadAnime(); }, []);

  // Corner sparkle bursts: sparse enough (2.6s) to read as ambient
  // glints without continuously mounting ~25 animated nodes.
  useEffect(() => {
    const id = setInterval(() => setTickKey((k) => k + 1), 2600);
    return () => clearInterval(id);
  }, []);

  useModalA11y(modalRef, { onEscape: onSkip });

  // Anime.js entry + loops
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return undefined;

    let cancelled = false;
    let instances = [];

    (async () => {
      try {
        const animate = await getAnime();
        if (cancelled) return;

        // Scrim shake-in
        if (scrimRef.current) {
          instances.push(animate(scrimRef.current, {
            opacity:  [0, 1],
            duration: 240,
            ease:     "outQuad",
          }));
        }

        // Danger pulse — bounded repeats, then rests (no forever loops).
        if (dangerRef.current) {
          instances.push(animate(dangerRef.current, {
            opacity: [0.7, 1, 0.7],
            duration: 1400,
            loop: 3,
            alternate: true,
            ease: "inOutSine",
          }));
        }

        // Modal pop-in with shake. Entry is a single timeline so the
        // tremble keys ride the SAME transform writes as scale/Y —
        // no second instance fighting for the transform.
        if (modalRef.current) {
          instances.push(animate(modalRef.current, {
            keyframes: [
              { opacity: 0, scale: 0.72, translateX: 0, translateY: 34, duration: 0 },
              { opacity: 1, scale: 1.04, translateX: -2, translateY: 0, duration: 320, ease: "outExpo" },
              { scale: 1, translateX: 2, translateY: -2, duration: 90, ease: "outQuad" },
              { scale: 1, translateX: -1.2, translateY: 1, duration: 80, ease: "inOutSine" },
              { scale: 1, translateX: 1, translateY: -1, duration: 80, ease: "inOutSine" },
              { scale: 1, translateX: 0, translateY: 0, duration: 110, ease: "outQuad" },
            ],
            duration: 680,
          }));
        }

        // Bomb icon: pulse
        if (bombRef.current) {
          instances.push(animate(bombRef.current, {
            scale:   [0.4, 1.12, 1],
            opacity: [0, 1],
            duration: 560,
            delay:    180,
            ease:     "outExpo",
          }));
          instances.push(animate(bombRef.current, {
            scale: [1, 1.1, 1],
            rotate: [0, -3, 3, 0],
            duration: 1600,
            delay: 800,
            loop: 3,
            alternate: true,
            ease: "inOutSine",
          }));
        }

        // Halo rotate + scale
        if (bombHaloRef.current) {
          instances.push(animate(bombHaloRef.current, {
            scale:   [0.4, 1.2],
            opacity: [0, 0.7],
            duration: 700,
            delay:    280,
            ease:     "outExpo",
          }));
          instances.push(animate(bombHaloRef.current, {
            scale:   [1, 1.2, 1],
            opacity: [0.7, 0.4, 0.7],
            rotate:  [0, 360],
            duration: 3500,
            delay:    900,
            loop:     1,
            alternate: true,
            ease:     "linear",
          }));
        }

        // Pulse rings: stagger outward
        const pulses = pulseRefs.current.filter(Boolean);
        pulses.forEach((p, i) => {
          instances.push(animate(p, {
            scale:   [0.6, 2.4],
            opacity: [0.9, 0],
            duration: 1600,
            delay:    500 + i * 280,
            loop:     2,
            ease:     "outCubic",
          }));
        });

        // Slot stagger entry. On complete, clear the inline transform
        // anime.js leaves behind so the CSS :hover transition can own
        // the slot's transform afterwards (hover is pure CSS now).
        const slots = slotRefs.current.filter(Boolean);
        slots.forEach((s, i) => {
          instances.push(animate(s, {
            keyframes: [
              { opacity: 0, translateY: 18, scale: 0.82, duration: 0 },
              { opacity: 1, translateY: 0, scale: 1.03, duration: 300, ease: "outExpo" },
              { opacity: 1, translateY: 0, scale: 1, duration: 140, ease: "outQuad" },
            ],
            duration: 440,
            delay:     320 + i * 70,
            onComplete: () => { s.style.transform = ""; s.style.opacity = ""; },
          }));
        });
      } catch (_) { /* */ }
    })();

    return () => {
      cancelled = true;
      instances.forEach((i) => { try { i?.cancel?.(); } catch (_) { /* */ } });
    };
  }, []);

  // Slot hover is pure CSS (.defuse-slot:hover + transition) — no JS
  // per-hover animation competing with the entry timeline.

  return (
    <div
      ref={scrimRef}
      className="game-modal__scrim defuse-scrim defuse-scrim--anime"
      role="presentation"
    >
      <div ref={dangerRef} className="defuse-scrim__danger" aria-hidden="true" />

      {/* Sparkle bursts at modal corners */}
      {[0, 1].map((corner) => (
        <FxBurst
          key={`${corner}-${tickKey}`}
          anchor={
            corner === 0
              ? { x: vp.w / 2 - 240, y: vp.h / 2 - 140 }
              : { x: vp.w / 2 + 240, y: vp.h / 2 + 140 }
          }
          fxKey="bomb"
          size="md"
          id={`defuse-tick-${corner}`}
        />
      ))}

      <div
        ref={modalRef}
        className="game-modal defuse-modal defuse-modal--anime"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="defuse-modal__bomb" aria-hidden="true">
          <div ref={bombHaloRef} className="defuse-modal__bomb-halo" />
          <img ref={bombRef} src={cardImageUrl("bomb")} alt="" draggable={false} />
          <span
            ref={(el) => { pulseRefs.current[0] = el; }}
            className="defuse-modal__bomb-pulse"
          />
          <span
            ref={(el) => { pulseRefs.current[1] = el; }}
            className="defuse-modal__bomb-pulse defuse-modal__bomb-pulse--late"
          />
          <span
            ref={(el) => { pulseRefs.current[2] = el; }}
            className="defuse-modal__bomb-pulse defuse-modal__bomb-pulse--late2"
          />
        </div>

        <h3 className="game-modal__title defuse-modal__title" id={titleId}>
          <span className="defuse-modal__title-glyph" aria-hidden="true">💣</span>
          Cứu bom!
        </h3>
        <p className="game-modal__sub">
          Bạn sẽ mất 1 lá cứu và hết lượt. Chọn vị trí đặt bom trở lại vào chồng bài
          (1 = trên cùng, 5 = dưới cùng) hoặc để hệ thống chọn ngẫu nhiên.
        </p>

        <div className="defuse-slots" role="group" aria-label="Vị trí đặt bom">
          {SLOTS.map((s) => {
            const isSelected = selectedSlot === s.idx;
            return (
              <button
                key={s.idx}
                ref={(el) => { slotRefs.current[s.idx] = el; }}
                type="button"
                className={`defuse-slot${isSelected ? " defuse-slot--selected" : ""}`}
                onMouseEnter={() => setSelectedSlot(s.idx)}
                onMouseLeave={() => setSelectedSlot(null)}
                onClick={() => onConfirm(s.idx)}
                aria-label={`Vị trí ${s.idx}: ${s.label || s.sub}`}
              >
                <span className="defuse-slot__num">{s.idx}</span>
                <span className="defuse-slot__hint">{s.label || s.sub}</span>
                <span className="defuse-slot__beam" aria-hidden="true" />
                <span className="defuse-slot__ring" aria-hidden="true" />
              </button>
            );
          })}
          <button
            key={RANDOM_SLOT.idx}
            ref={(el) => { slotRefs.current[RANDOM_SLOT.idx] = el; }}
            type="button"
            className={`defuse-slot defuse-slot--random${selectedSlot === RANDOM_SLOT.idx ? " defuse-slot--selected" : ""}`}
            onMouseEnter={() => setSelectedSlot(RANDOM_SLOT.idx)}
            onMouseLeave={() => setSelectedSlot(null)}
            onClick={() => onConfirm(RANDOM_SLOT.idx)}
            aria-label="Đặt bom ở vị trí ngẫu nhiên"
          >
            <span className="defuse-slot__num" aria-hidden="true">🎲</span>
            <span className="defuse-slot__hint">{RANDOM_SLOT.label}</span>
            <span className="defuse-slot__sub">{RANDOM_SLOT.sub}</span>
            <span className="defuse-slot__beam" aria-hidden="true" />
            <span className="defuse-slot__ring" aria-hidden="true" />
          </button>
        </div>

        <div className="game-modal__actions">
          <button
            type="button"
            className="game-action-btn"
            onClick={() => onConfirm(-1)}
            aria-label="Đặt bom ở vị trí ngẫu nhiên (ESC)"
            title="ESC = Ngẫu nhiên"
          >
            🎲 Ngẫu nhiên (ESC)
          </button>
        </div>
      </div>
    </div>
  );
}