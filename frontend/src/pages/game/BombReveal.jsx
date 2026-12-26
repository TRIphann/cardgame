// BombReveal / BombExplode — GPU-only timelines.
//
// Fixes vs the previous version ("plastic / jerky"):
//   • The card is centred with negative margins (left/top 50% +
//     marginLeft/marginTop) and NO CSS translate(-50%,-50%) — so
//     anime.js scale/translate keyframes never wipe out the centring.
//   • A single "quake" timeline on the card wrapper, looped with a
//     bounded iteration count (no infinite animation), instead of
//     three competing instances writing transforms at once.
//   • Sparks/shards/puffs start at inline opacity:0 and are driven
//     purely by translate/scale/rotate/opacity — CSS keyframes on these
//     nodes are cancelled by the --anime rules in animations.css.
//   • Exit timings are derived from the timeline so onComplete always
//     fires exactly when the visual finishes.
//
// Reduced motion: static card, fixed short timeout, still completes.

import React, { useEffect, useRef, useState } from "react";
import { cardImageUrl } from "@games/exploding-cats/cardCloudinary.js";
import { getAnime, preloadAnime } from "@shared/animation/useAnimeFx.js";

const REVEAL_MS = 3000;
const FLIP_DELAY = 180;
const FLIP_MS = 300;
const FACE_AT = FLIP_DELAY + FLIP_MS;

function polar(el, fallbackDist) {
  const ang = parseFloat(el.style.getPropertyValue("--ang")) || 0;
  const dist = parseFloat(el.style.getPropertyValue("--dist")) || fallbackDist;
  const rad = (ang * Math.PI) / 180;
  return { ang, tx: Math.cos(rad) * dist, ty: Math.sin(rad) * dist };
}

export function BombReveal({ memberName, willDefuse, onComplete }) {
  const [phase, setPhase] = useState("back");
  const [mounted, setMounted] = useState(true);
  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const innerRef = useRef(null);
  const auraRef = useRef(null);
  const shockRefs = useRef([]);
  const sparkRefs = useRef([]);
  const pulseRef = useRef(null);
  const countdownRef = useRef(null);
  const labelRef = useRef(null);

  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);
  useEffect(() => { preloadAnime(); }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let cancelled = false;
    const timers = [];
    const later = (fn, ms) => { const t = setTimeout(() => { if (!cancelled) fn(); }, ms); timers.push(t); };
    const finish = () => { if (!cancelled) { setMounted(false); onCompleteRef.current?.(); } };

    if (reduce) {
      later(() => setPhase("face"), FACE_AT);
      later(finish, REVEAL_MS);
      return () => { cancelled = true; timers.forEach(clearTimeout); };
    }

    let instances = [];
    (async () => {
      try {
        const animate = await getAnime();
        if (cancelled || !cardRef.current || !innerRef.current) return;
        const card = cardRef.current;
        const inner = innerRef.current;
        const root = rootRef.current;

        // 1) Pop-in on the wrapper (scale/opacity only; centring is
        //    margin-based so nothing here can shift the card off-centre).
        instances.push(animate(card, {
          keyframes: [
            { scale: 0.3, opacity: 0, duration: 0 },
            { scale: 1.08, opacity: 1, duration: 300, ease: "outCubic" },
            { scale: 1, duration: 140, ease: "outQuad" },
          ],
        }));

        // 2) Aura swell then a slow bounded breathe (2 loops, not infinite).
        if (auraRef.current) {
          instances.push(animate(auraRef.current, {
            keyframes: [
              { scale: 0.6, opacity: 0, duration: 0 },
              { scale: 1.3, opacity: 0.9, duration: 550, ease: "outExpo" },
              { scale: 1.1, opacity: 0.7, duration: 350, ease: "outQuad" },
            ],
          }));
          instances.push(animate(auraRef.current, {
            scale: [1.1, 1.28, 1.1],
            opacity: [0.7, 0.85, 0.7],
            duration: 1100, delay: 900, loop: 2, alternate: true, ease: "inOutSine",
          }));
        }

        // 3) Pre-fire sparks — all layers start in the same frame.
        sparkRefs.current.filter(Boolean).forEach((sp, i) => {
          const { ang, tx, ty } = polar(sp, 280);
          instances.push(animate(sp, {
            keyframes: [
              { translateX: 0, translateY: 0, scale: 0.2, opacity: 0, rotate: 0, duration: 0 },
              { translateX: tx, translateY: ty, scale: 1.15, opacity: 1, rotate: ang, duration: 750, delay: i * 32, ease: "outExpo" },
              { translateX: tx * 1.15, translateY: ty * 1.15, scale: 0.4, opacity: 0, rotate: ang, duration: 300, ease: "outQuad" },
            ],
          }));
        });

        // 4) Flip — inner only, decoupled from wrapper motion.
        later(() => setPhase("flip"), FLIP_DELAY);
        instances.push(animate(inner, {
          keyframes: [
            { rotateY: 0, duration: 0 },
            { rotateY: 180, duration: FLIP_MS, delay: FLIP_DELAY, ease: "inOutCubic" },
          ],
          onComplete: () => { if (!cancelled) inner.style.transform = "rotateY(180deg)"; },
        }));

        // 5) Quake — ONE timeline on the wrapper, bounded loops.
        later(() => setPhase("face"), FACE_AT);
        instances.push(animate(card, {
          keyframes: [
            { translateX: 0, translateY: 0, rotate: 0, duration: 0 },
            { translateX: -4, translateY: -2, rotate: -1.2, duration: 90, ease: "inOutSine" },
            { translateX: 4, translateY: 1, rotate: 1.1, duration: 110, ease: "inOutSine" },
            { translateX: -3, translateY: 2, rotate: -0.8, duration: 100, ease: "inOutSine" },
            { translateX: 2, translateY: -1, rotate: 0.5, duration: 100, ease: "inOutSine" },
            { translateX: 0, translateY: 0, rotate: 0, duration: 120, ease: "inOutSine" },
          ],
          delay: FACE_AT,
          loop: 2,
        }));

        // 6) Pulse ring + shockwaves after the face lands.
        if (pulseRef.current) {
          instances.push(animate(pulseRef.current, {
            keyframes: [
              { scale: 0.55, opacity: 0, duration: 0 },
              { scale: 1.5, opacity: 0.8, duration: 550, delay: FACE_AT, ease: "outCubic" },
              { scale: 1.9, opacity: 0, duration: 450, ease: "outQuad" },
            ],
            loop: 2,
          }));
        }
        shockRefs.current.filter(Boolean).forEach((sh, i) => {
          instances.push(animate(sh, {
            keyframes: [
              { scale: 0.2, opacity: 0, duration: 0 },
              { scale: 2.6, opacity: 0.7, duration: 1050, delay: FACE_AT + i * 240, ease: "outExpo" },
              { scale: 3.1, opacity: 0, duration: 350, ease: "outQuad" },
            ],
          }));
        });

        // 7) Countdown ring drains over the hold.
        if (countdownRef.current) {
          const len = 2 * Math.PI * 54;
          instances.push(animate(countdownRef.current, {
            strokeDashoffset: [0, len],
            duration: REVEAL_MS - FACE_AT,
            delay: FACE_AT,
            ease: "linear",
          }));
        }

        // 8) Label pops in as the face lands.
        if (labelRef.current) {
          instances.push(animate(labelRef.current, {
            keyframes: [
              { translateX: "-50%", translateY: 14, opacity: 0, duration: 0 },
              { translateX: "-50%", translateY: 0, opacity: 1, duration: 380, delay: FACE_AT, ease: "outBack" },
            ],
          }));
        }

        // 9) End: defuse → soft fade; no defuse → blast zoom.
        later(() => setPhase(willDefuse ? "fadeout" : "explode"), REVEAL_MS);
        if (willDefuse) {
          later(() => {
            if (root) instances.push(animate(root, { opacity: 0, scale: 0.88, duration: 420, ease: "inQuad" }));
          }, REVEAL_MS);
          later(finish, REVEAL_MS + 430);
        } else {
          later(() => {
            if (root) instances.push(animate(root, {
              keyframes: [
                { scale: 1, opacity: 1, duration: 0 },
                { scale: 1.18, opacity: 1, duration: 140, ease: "outQuad" },
                { scale: 1.7, opacity: 0, duration: 380, ease: "inQuad" },
              ],
            }));
          }, REVEAL_MS);
          later(finish, REVEAL_MS + 530);
        }
      } catch (_) { /* silent — timers above still complete */ }
    })();

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      instances.forEach((i) => { try { i?.cancel?.(); } catch (_) { /* */ } });
    };
  }, [willDefuse]);

  if (!mounted) return null;

  const backUrl = cardImageUrl("back");
  const faceUrl = cardImageUrl("bomb");
  const CARD_W = 240;
  const CARD_H = 344;
  const hidden = { opacity: 0 };

  return (
    <div ref={rootRef} className="bomb-reveal-root bomb-reveal-root--anime" style={{ willChange: "transform, opacity" }} aria-hidden={!mounted}>
      <div className={`bomb-reveal-scrim bomb-reveal-scrim--${phase}`} aria-hidden="true" />

      <div className="bomb-sparks-field" aria-hidden="true">
        {Array.from({ length: 24 }).map((_, i) => (
          <span
            key={`s-${i}`}
            ref={(el) => { sparkRefs.current[i] = el; }}
            className="bomb-sparks__spark"
            style={{
              ...hidden, position: "absolute", left: "50%", top: "50%",
              marginLeft: -4, marginTop: -4,
              "--ang": `${(i / 24) * 360}deg`,
              "--dist": `${280 + (i % 5) * 80}px`,
              "--delay": `${i * 32}ms`,
              willChange: "transform, opacity",
            }}
          />
        ))}
      </div>

      <div
        ref={cardRef}
        className={`bomb-reveal bomb-reveal--${phase} bomb-reveal--anime`}
        style={{
          position: "fixed", width: CARD_W, height: CARD_H,
          left: "50%", top: "46%",
          marginLeft: -CARD_W / 2, marginTop: -CARD_H / 2,
          transformStyle: "preserve-3d", willChange: "transform, opacity",
        }}
      >
        <div ref={auraRef} className="bomb-reveal__outer-glow" style={hidden} aria-hidden="true" />

        <div ref={innerRef} className="bomb-reveal__inner" style={{ willChange: "transform" }}>
          <div className="bomb-reveal__face bomb-reveal__face--back">
            <img src={backUrl} alt="" draggable={false} />
          </div>
          <div className="bomb-reveal__face bomb-reveal__face--front">
            <img src={faceUrl} alt="💣" draggable={false} />
            <div ref={pulseRef} className="bomb-reveal__pulse-ring" style={hidden} aria-hidden="true" />
          </div>
        </div>

        <div className="bomb-reveal__countdown" aria-hidden="true">
          <svg viewBox="0 0 120 120">
            <defs>
              <linearGradient id="bomb-countdown-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ff8a4a" />
                <stop offset="100%" stopColor="#ff2020" />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="6" />
            <circle
              ref={countdownRef}
              cx="60" cy="60" r="54" fill="none"
              stroke="url(#bomb-countdown-grad)" strokeWidth="6" strokeLinecap="round"
              strokeDasharray={`${2 * Math.PI * 54} ${2 * Math.PI * 54}`}
              style={{ strokeDashoffset: 0 }}
            />
          </svg>
        </div>

        <div ref={labelRef} className="bomb-reveal__label bomb-reveal__label--anime" style={hidden}>
          <div className="bomb-reveal__name">{memberName || "Bạn"}</div>
          <div className="bomb-reveal__text">
            {phase === "back" && "Đang rút..."}
            {(phase === "flip" || phase === "face" || phase === "hold") && "💣 rút trúng bom!"}
            {phase === "explode" && "💥 NỔ!"}
            {phase === "fadeout" && "💚 An toàn"}
          </div>
        </div>
      </div>

      <div className="bomb-shockwaves" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            ref={(el) => { shockRefs.current[i] = el; }}
            className="bomb-shockwave"
            style={{ ...hidden, willChange: "transform, opacity" }}
          />
        ))}
      </div>

      {phase === "explode" && (
        <div className="bomb-camera-flash" aria-hidden="true" />
      )}
    </div>
  );
}

// ── BombExplode — full-screen fireball overlay ─────────────────────────
const EXPLODE_MS = 2400;

export function BombExplode({ memberName, onComplete }) {
  const [mounted, setMounted] = useState(true);
  const rootRef = useRef(null);
  const flashRef = useRef(null);
  const vignetteRef = useRef(null);
  const coreRef = useRef(null);
  const ringRefs = useRef([]);
  const flameRef = useRef(null);
  const shardRefs = useRef([]);
  const sparkRefs = useRef([]);
  const puffRefs = useRef([]);
  const labelRef = useRef(null);

  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);
  useEffect(() => { preloadAnime(); }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let cancelled = false;
    const timers = [];
    const later = (fn, ms) => { const t = setTimeout(() => { if (!cancelled) fn(); }, ms); timers.push(t); };
    const finish = () => { if (!cancelled) { setMounted(false); onCompleteRef.current?.(); } };

    if (reduce) {
      later(finish, 800);
      return () => { cancelled = true; timers.forEach(clearTimeout); };
    }

    let instances = [];
    (async () => {
      try {
        const animate = await getAnime();
        if (cancelled) return;

        if (flashRef.current) {
          instances.push(animate(flashRef.current, {
            keyframes: [
              { opacity: 0, duration: 0 },
              { opacity: 1, duration: 90, ease: "outQuad" },
              { opacity: 0.55, duration: 160, ease: "outQuad" },
              { opacity: 0, duration: 320, ease: "outQuad" },
            ],
          }));
        }
        if (vignetteRef.current) {
          instances.push(animate(vignetteRef.current, {
            keyframes: [
              { opacity: 0, duration: 0 },
              { opacity: 0.85, duration: 420, delay: 80, ease: "outQuad" },
              { opacity: 0.55, duration: 900, ease: "outQuad" },
            ],
          }));
        }
        if (coreRef.current) {
          instances.push(animate(coreRef.current, {
            keyframes: [
              { scale: 0, opacity: 0, duration: 0 },
              { scale: 1.55, opacity: 1, duration: 380, ease: "outExpo" },
              { scale: 1.15, opacity: 0.95, duration: 300, ease: "outQuad" },
            ],
          }));
          instances.push(animate(coreRef.current, {
            scale: [1.15, 1.32, 1.15],
            opacity: [0.95, 1, 0.95],
            duration: 650, delay: 680, loop: 1, alternate: true, ease: "inOutSine",
          }));
        }
        if (flameRef.current) {
          instances.push(animate(flameRef.current, {
            keyframes: [
              { scale: 0.3, opacity: 0, duration: 0 },
              { scale: 2.3, opacity: 0.9, duration: 700, ease: "outExpo" },
              { scale: 2.7, opacity: 0, duration: 350, ease: "outQuad" },
            ],
          }));
        }
        ringRefs.current.filter(Boolean).forEach((r, i) => {
          instances.push(animate(r, {
            keyframes: [
              { scale: 0.2, opacity: 0, duration: 0 },
              { scale: 3.4, opacity: 0.85, duration: 950, delay: 60 + i * 150, ease: "outExpo" },
              { scale: 3.8, opacity: 0, duration: 300, ease: "outQuad" },
            ],
          }));
        });
        const fly = (el, fallback, extra) => {
          const { ang, tx, ty } = polar(el, fallback);
          const delay = parseFloat(el.style.getPropertyValue("--delay")) || 0;
          instances.push(animate(el, {
            keyframes: [
              { translateX: 0, translateY: 0, scale: 0.25, opacity: 0, rotate: 0, duration: 0 },
              { translateX: tx, translateY: ty, scale: 1.15, opacity: 1, rotate: ang * extra, duration: 850, delay, ease: "outExpo" },
              { translateX: tx * 1.12, translateY: ty * 1.12, scale: 0.4, opacity: 0, rotate: ang * extra * 1.4, duration: 380, ease: "outQuad" },
            ],
          }));
        };
        shardRefs.current.filter(Boolean).forEach((sp) => fly(sp, 320, 2));
        sparkRefs.current.filter(Boolean).forEach((sp) => fly(sp, 200, 1.5));
        puffRefs.current.filter(Boolean).forEach((pf) => {
          const { tx, ty } = polar(pf, 140);
          const delay = parseFloat(pf.style.getPropertyValue("--delay")) || 0;
          instances.push(animate(pf, {
            keyframes: [
              { translateX: 0, translateY: 0, scale: 0.4, opacity: 0, duration: 0 },
              { translateX: tx, translateY: ty - 40, scale: 2, opacity: 0.8, duration: 1000, delay, ease: "outExpo" },
              { translateX: tx * 1.15, translateY: ty - 60, scale: 2.4, opacity: 0, duration: 500, ease: "outQuad" },
            ],
          }));
        });
        if (labelRef.current) {
          instances.push(animate(labelRef.current, {
            keyframes: [
              { translateX: "-50%", translateY: 24, scale: 0.5, opacity: 0, duration: 0 },
              { translateX: "-50%", translateY: 0, scale: 1.06, opacity: 1, duration: 420, delay: 380, ease: "outBack" },
              { translateX: "-50%", translateY: 0, scale: 1, opacity: 1, duration: 160, ease: "outQuad" },
            ],
          }));
        }

        later(() => {
          if (rootRef.current) instances.push(animate(rootRef.current, { opacity: 0, duration: 360, ease: "inQuad" }));
        }, EXPLODE_MS - 360);
        later(finish, EXPLODE_MS);
      } catch (_) { /* silent — timers still complete */ }
    })();

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      instances.forEach((i) => { try { i?.cancel?.(); } catch (_) { /* */ } });
    };
  }, []);

  if (!mounted) return null;

  const hidden = { opacity: 0 };
  const centered = { position: "absolute", left: "50%", top: "50%", willChange: "transform, opacity" };

  return (
    <div ref={rootRef} className="bomb-explode-root bomb-explode-root--anime" style={{ willChange: "opacity" }}>
      <div ref={flashRef} className="bomb-explode-flash" style={hidden} aria-hidden="true" />
      <div ref={vignetteRef} className="bomb-explode-vignette" style={hidden} aria-hidden="true" />
      <div ref={coreRef} className="bomb-explode bomb-explode--core" style={{ ...centered, ...hidden }} aria-hidden="true">
        <div className="bomb-explode__core-inner" />
      </div>
      <div ref={flameRef} className="bomb-explode__flame-ring" style={{ ...centered, ...hidden }} aria-hidden="true" />
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          ref={(el) => { ringRefs.current[i] = el; }}
          className={`bomb-explode bomb-explode__ring bomb-explode__ring--${i}`}
          style={{ ...centered, ...hidden }}
          aria-hidden="true"
        />
      ))}
      {Array.from({ length: 20 }).map((_, i) => (
        <span
          key={`shard-${i}`}
          ref={(el) => { shardRefs.current[i] = el; }}
          className="bomb-explode__shard"
          style={{ ...hidden, ...centered, marginLeft: -7, marginTop: -7, "--ang": `${(i / 20) * 360}deg`, "--dist": `${320 + (i % 4) * 90}px`, "--delay": `${60 + (i % 5) * 50}ms` }}
        />
      ))}
      {Array.from({ length: 32 }).map((_, i) => (
        <span
          key={`sp-${i}`}
          ref={(el) => { sparkRefs.current[i] = el; }}
          className="bomb-explode__spark"
          style={{ ...hidden, ...centered, marginLeft: -4, marginTop: -4, "--ang": `${((i * 17.3) % 360)}deg`, "--dist": `${200 + ((i * 13) % 220)}px`, "--delay": `${30 + (i % 6) * 30}ms`, color: i % 3 === 0 ? "#ffeb6b" : i % 3 === 1 ? "#ff8a4a" : "#ff4242" }}
        />
      ))}
      {Array.from({ length: 8 }).map((_, i) => (
        <span
          key={`puff-${i}`}
          ref={(el) => { puffRefs.current[i] = el; }}
          className="bomb-explode__puff"
          style={{ ...hidden, ...centered, marginLeft: -40, marginTop: -40, "--ang": `${(i / 8) * 360}deg`, "--delay": `${120 + (i % 4) * 80}ms` }}
        />
      ))}
      <div ref={labelRef} className="bomb-explode-label bomb-explode-label--anime" style={hidden}>
        <div className="bomb-explode-label__glyph">💥</div>
        <div className="bomb-explode-label__text">
          {memberName ? `${memberName} đã nổ` : "Bạn đã nổ"}
        </div>
        <div className="bomb-explode-label__sub">Đã bị loại khỏi ván</div>
      </div>
    </div>
  );
}
