import { useEffect } from "react";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Shared modal accessibility behaviour:
 *  - Escape closes (via onEscape)
 *  - initial focus goes to the first focusable element (or container)
 *  - Tab is trapped inside the container
 *
 * @param {React.RefObject<HTMLElement>} ref container element
 * @param {object} [opts]
 * @param {(() => void) | null} [opts.onEscape] called on Escape
 * @param {boolean} [opts.trapFocus=true]
 * @param {boolean} [opts.autoFocus=true]
 */
export function useModalA11y(ref, { onEscape = null, trapFocus = true, autoFocus = true } = {}) {
  useEffect(() => {
    if (!onEscape) return undefined;
    const handler = (e) => {
      if (e.key === "Escape" || e.key === "Esc") onEscape();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onEscape]);

  useEffect(() => {
    const el = ref?.current;
    if (!el) return undefined;

    if (autoFocus) {
      const focusable = el.querySelectorAll(FOCUSABLE);
      (focusable[0] || el).focus?.();
    }
    if (!trapFocus) return undefined;

    const trap = (e) => {
      if (e.key !== "Tab") return;
      const focusable = el.querySelectorAll(FOCUSABLE);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    el.addEventListener("keydown", trap);
    return () => el.removeEventListener("keydown", trap);
  }, [ref, trapFocus, autoFocus]);
}
