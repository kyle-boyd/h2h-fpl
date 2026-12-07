"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * A small "i" that shows extra detail: on hover with a mouse, on tap on a phone. For explanations and secondary
 * numbers that help but are not needed to read the page.
 */
export default function InfoTip({
  children,
  label = "More detail",
  align = "right",
  trigger,
  triggerClass,
}: {
  children: ReactNode;
  label?: string;
  align?: "left" | "right";
  /** Show this (e.g. a short badge) instead of the "i". */
  trigger?: ReactNode;
  triggerClass?: string;
}) {
  const [open, setOpen] = useState(false);
  // When opened by tap or click, place it in screen coordinates, kept inside the screen (hover uses plain CSS).
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const shut = () => setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", shut, { passive: true });
    window.addEventListener("resize", shut);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", shut);
      window.removeEventListener("resize", shut);
    };
  }, [open]);

  const toggle = (e: React.MouseEvent) => {
    // Inside a <summary>, a tap on the tip must not also open or close the row.
    e.preventDefault();
    e.stopPropagation();
    if (open) { setOpen(false); return; }
    const r = ref.current?.getBoundingClientRect();
    if (r) {
      const w = Math.min(300, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
      setPos({ position: "fixed", top: r.bottom + 6, left, right: "auto", width: w, maxWidth: w });
    }
    setOpen(true);
  };

  return (
    <span ref={ref} className={`itip${trigger ? " itip-badge" : ""}${open ? " open" : ""}`}>
      <button type="button" className={triggerClass ?? "itip-btn"} aria-label={label} aria-expanded={open} aria-describedby={id} onClick={toggle}>
        {trigger ?? "i"}
      </button>
      <span id={id} role="tooltip" className={`itip-pop ${align}`} style={open ? pos : undefined}>{children}</span>
    </span>
  );
}
