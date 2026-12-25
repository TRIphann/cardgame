// FxBurst — particle burst. ALL layers start in the same frame (parallel),
// CSS keyframes are cancelled immediately on mount so JS never fights CSS.
// Children start at inline opacity:0 so nothing flashes at the anchor point
// while anime.js is still loading; anime.js writes opacity from frame one.
import React, { useEffect, useMemo, useRef } from "react";
import { fxFor } from "./cardFx.js";
import { getAnime } from "@shared/animation/useAnimeFx.js";

const PARTICLE_COUNT = 20;
function seedAngle(i, n) { return (i / n) * Math.PI * 2 + Math.sin(i * 11.3) * 0.18; }
function seedDistance(i) { return 80 + Math.sin(i * 7.7) * 30; }
function seedSize(i) { return 7 + Math.sin(i * 3.1) * 3; }

export function FxBurst({ anchor, fxKey = "general", size = "md", id = "burst", delayMs = 0 }) {
  const fx = fxFor(fxKey);
  const count = Math.min(PARTICLE_COUNT, fx.count || 14);
  const variant = fxKey;
  const seeds = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i += 1) {
      arr.push({
        i, angle: seedAngle(i, count), dist: seedDistance(i), size: seedSize(i),
        dur: 800 + Math.sin(i * 5.3) * 120 + i * 8,
        glyph: i % 3 === 0 ? fx.glyph : fx.particle,
      });
    }
    return arr;
  }, [count, fx]);

  const rootRef = useRef(null);
  const flashRef = useRef(null);
  const glyphRef = useRef(null);
  const ringRefs = useRef([]);
  const beamRefs = useRef([]);
  const streakRefs = useRef([]);

  useEffect(() => {
    if (!rootRef.current) return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    let cancelled = false;
    const insts = [];
    getAnime().then((animate) => {
      if (cancelled || !rootRef.current) return;
      const d = delayMs;
      if (flashRef.current) insts.push(animate(flashRef.current, { scale: [0, 2.2], opacity: [0, 0.85, 0], duration: 480, delay: d, ease: "outExpo" }));
      if (glyphRef.current) insts.push(animate(glyphRef.current, { translateY: [24, -64], scale: [0.4, 1.12, 1], rotate: [0, 200], opacity: [0, 1, 0.9, 0], duration: 950, delay: d, ease: "outQuart" }));
      ringRefs.current.filter(Boolean).forEach((el, i) => {
        insts.push(animate(el, { scale: [0.25, 2.4], opacity: [0.95, 0], duration: 760, delay: d + i * 110, ease: "outCubic" }));
      });
      beamRefs.current.filter(Boolean).forEach((el, i) => {
        insts.push(animate(el, { scale: [0.2, 1.3], opacity: [0, 1, 0], duration: 340, delay: d + i * 50, ease: "outExpo" }));
      });
      const particles = rootRef.current.querySelectorAll(".fx-burst__particle");
      if (particles.length) {
        insts.push(animate(particles, {
          translateX: (el) => [0, parseFloat(el.style.getPropertyValue("--ang-x")) || 0],
          translateY: (el) => [0, parseFloat(el.style.getPropertyValue("--ang-y")) || 0],
          scale: [0.2, 1.35, 0.55], opacity: [0, 1, 0],
          rotate: (_el, i) => [0, i % 2 ? 220 : -220],
          duration: (_el, i) => 680 + (i % 5) * 55,
          delay: (_el, i) => d + (i % 7) * 14,
          ease: "outExpo",
        }));
      }
      streakRefs.current.filter(Boolean).forEach((el, i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        // Orient once via inline transform; anime.js then owns
        // translate/scaleX/opacity. (A [deg,deg] rotate array is a
        // no-op in anime.js and would leave streaks unrotated.)
        el.style.transform = `rotate(${(a * 180) / Math.PI}deg)`;
        insts.push(animate(el, {
          translateX: [0, Math.cos(a) * 105], translateY: [0, Math.sin(a) * 105],
          scaleX: [0, 1.5], opacity: [0, 0.9, 0], duration: 420, delay: d + i * 35, ease: "outQuart",
        }));
      });
    }).catch(() => { /* stay hidden */ });
    return () => { cancelled = true; insts.forEach((i) => { try { i?.cancel?.(); } catch (_) { /* */ } }); };
  }, [seeds, variant, delayMs]);

  if (!anchor) return null;
  const cx = "left" in anchor && anchor.width != null ? anchor.left + anchor.width / 2 : anchor.x;
  const cy = "top" in anchor && anchor.height != null ? anchor.top + anchor.height / 2 : anchor.y;
  const scale = size === "lg" ? 1.55 : size === "sm" ? 0.6 : 1;
  const hidden = { opacity: 0 };

  return (
    <div ref={rootRef} className={`fx-burst fx-burst--${variant} anime-driven`} style={{ position: "fixed", left: cx, top: cy, width: 0, height: 0, pointerEvents: "none", zIndex: 220, willChange: "transform" }} data-burst-id={id}>
      <span ref={flashRef} className="fx-burst__flash" style={{ ...hidden, background: `radial-gradient(circle, ${fx.color} 0%, ${fx.accent} 50%, transparent 80%)`, willChange: "transform, opacity" }} />
      <span ref={glyphRef} className="fx-burst__glyph" style={{ ...hidden, color: fx.accent, textShadow: `0 0 22px ${fx.color}, 0 0 44px ${fx.color}`, willChange: "transform, opacity" }}>{fx.glyph}</span>
      {fx.ring && [0, 1, 2].map((i) => (
        <span key={i} ref={(el) => { ringRefs.current[i] = el; }} className={`fx-burst__ring${i === 1 ? " fx-burst__ring--delay" : i === 2 ? " fx-burst__ring--late" : ""}`} style={{ ...hidden, borderColor: i === 1 ? fx.accent : fx.color, boxShadow: `0 0 36px ${fx.color}`, willChange: "transform, opacity" }} />
      ))}
      {fxKey === "attack" && (
        <>
          <span ref={(el) => { beamRefs.current[0] = el; }} className="burst-beam-h" style={{ ...hidden, background: fx.color }} />
          <span ref={(el) => { beamRefs.current[1] = el; }} className="burst-beam-v" style={{ ...hidden, background: fx.accent }} />
        </>
      )}
      {seeds.map((p) => (
        <span key={p.i} className="fx-burst__particle"
          style={{
            ...hidden,
            color: p.i % 2 === 0 ? fx.color : fx.accent, textShadow: `0 0 14px ${fx.color}, 0 0 26px ${fx.accent}`,
            fontSize: `${p.size * 4 * scale}px`,
            marginLeft: `${-p.size * 2 * scale}px`, marginTop: `${-p.size * 2 * scale}px`,
            willChange: "transform, opacity",
            "--ang-x": `${Math.cos(p.angle) * p.dist * scale}px`,
            "--ang-y": `${Math.sin(p.angle) * p.dist * scale}px`,
            "--dur": `${p.dur}ms`,
          }}>{p.glyph}</span>
      ))}
      {Array.from({ length: 4 }).map((_, i) => (
        <span key={`streak-${i}`} ref={(el) => { streakRefs.current[i] = el; }} className="fx-burst__streak" style={{ ...hidden, background: i % 2 === 0 ? fx.color : fx.accent, willChange: "transform, opacity" }} />
      ))}
    </div>
  );
}
