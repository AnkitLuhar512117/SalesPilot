"use client";

import { motion, useAnimationControls, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

export type Mood = "idle" | "happy" | "wow" | "sleepy";

const INK = "#1c1b18";
const FUR = "#f2b77c";
const FUR_DARK = "#d98b4c";
const EAR = "#8c5530";
const CREAM = "#fff4e2";
const MOUTH = "#7a2e2a";
const line = { stroke: INK, strokeWidth: 2.2, strokeLinejoin: "round" as const };

/**
 * Beam, the SalesPilot pup: an original cartoon puppy in a pilot cap, with a highlighter tag on its collar.
 * Eyes follow the pointer, it blinks, wags when you hover, hops when clicked and can wave a paw.
 */
export function Beam({
  size = 120,
  mood: forced,
  wave = false,
  interactive = false,
  className = "",
  onHop,
}: {
  size?: number;
  mood?: Mood;
  wave?: boolean;
  interactive?: boolean;
  /** Kept for compatibility; the pup has no glow. */
  glow?: boolean;
  className?: string;
  onHop?: () => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const reduce = useReducedMotion();
  const hop = useAnimationControls();
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [blink, setBlink] = useState(false);
  const [hover, setHover] = useState(false);
  const [wow, setWow] = useState(false);
  const mood: Mood = forced ?? (wow ? "wow" : hover ? "happy" : "idle");

  useEffect(() => {
    let frame = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        const dx = e.clientX - (box.left + box.width / 2);
        const dy = e.clientY - (box.top + box.height * 0.45);
        const length = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, length / 260);
        setLook({ x: (dx / length) * 2.6 * reach, y: (dy / length) * 2.4 * reach });
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
    };
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(() => {
        setBlink(true);
        setTimeout(() => setBlink(false), 140);
        next();
      }, 2200 + Math.random() * 3800);
    };
    next();
    return () => clearTimeout(timer);
  }, []);

  async function bounce() {
    onHop?.();
    if (reduce) return;
    setWow(true);
    await hop.start({ y: [0, -20, 0, -5, 0], scaleY: [1, 1.06, 0.9, 1.02, 1], scaleX: [1, 0.95, 1.08, 0.99, 1], transition: { duration: 0.7, ease: "easeOut" } });
    setWow(false);
  }

  const eyesClosed = blink || mood === "sleepy";
  const excited = mood === "happy" || mood === "wow";
  const breathe = reduce || mood === "sleepy" ? undefined : { y: [0, -2.5, 0] };
  const wagging = !reduce && mood !== "sleepy";
  const pawUp = wave || mood === "wow";

  return (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={`overflow-visible ${interactive ? "cursor-pointer" : ""} ${className}`}
      role="img"
      aria-label="Beam, the SalesPilot pup"
      onPointerEnter={interactive ? () => setHover(true) : undefined}
      onPointerLeave={interactive ? () => setHover(false) : undefined}
      onClick={interactive ? bounce : undefined}
    >
      <ellipse cx="60" cy="115" rx="30" ry="3.6" fill={INK} opacity="0.14" />

      <motion.g animate={hop} style={{ originX: 0.5, originY: 1 }}>
        {/* tail */}
        <motion.g style={{ originX: 0, originY: 1 }}
          animate={wagging ? { rotate: excited ? [-18, 22, -18] : [-6, 10, -6] } : { rotate: -10 }}
          transition={wagging ? { duration: excited ? 0.32 : 1.1, repeat: Infinity, ease: "easeInOut" } : undefined}>
          <path d="M81 101q15-1 17-19" stroke={INK} strokeWidth="10.5" strokeLinecap="round" fill="none" />
          <path d="M81 101q15-1 17-19" stroke={FUR} strokeWidth="6.2" strokeLinecap="round" fill="none" />
        </motion.g>

        {/* body, sitting */}
        <ellipse cx="60" cy="96" rx="25" ry="17.5" fill={FUR} {...line} />
        <ellipse cx="60" cy="100" rx="13" ry="10.5" fill={CREAM} />
        <ellipse cx="47" cy="111" rx="8" ry="5" fill={CREAM} {...line} />
        <path d="M45 109.5v3M49 109.5v3" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
        <motion.g style={{ originX: 0.5, originY: 0 }}
          animate={pawUp && !reduce ? (wave ? { rotate: [-115, -140, -105, -140, -115] } : { rotate: -120 }) : { rotate: 0 }}
          transition={pawUp && wave ? { duration: 1.3, repeat: Infinity, repeatDelay: 0.8 } : { type: "spring", stiffness: 260, damping: 15 }}>
          <path d="M73 97v10" stroke={INK} strokeWidth="9" strokeLinecap="round" />
          <path d="M73 97v10" stroke={FUR} strokeWidth="5" strokeLinecap="round" />
          <ellipse cx="73" cy="111" rx="8" ry="5" fill={CREAM} {...line} />
          <path d="M71 109.5v3M75 109.5v3" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
        </motion.g>

        <motion.g animate={breathe} transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}>
          <motion.g animate={{ rotate: mood === "sleepy" ? 6 : excited ? -3 : 0 }} transition={{ type: "spring", stiffness: 120, damping: 14 }} style={{ originX: 0.5, originY: 0.9 }}>
            {/* head */}
            <ellipse cx="60" cy="54" rx="33" ry="29" fill={FUR} {...line} />
            <ellipse cx="74" cy="53" rx="11" ry="10" fill={FUR_DARK} />

            {/* collar and tag */}
            <path d="M37 78.5Q60 89 83 78.5l1.2 5.4Q60 95 35.8 83.9Z" fill="#e4572e" {...line} />

            {/* floppy ears */}
            <motion.path d="M34 36C20 40 15 62 23 73c5 5 12-1 13-11Z" fill={EAR} {...line}
              style={{ originX: 0.8, originY: 0 }} animate={{ rotate: mood === "wow" ? 18 : excited ? 8 : mood === "sleepy" ? -4 : 0 }}
              transition={{ type: "spring", stiffness: 220, damping: 12 }} />
            <motion.path d="M86 36c14 4 19 26 11 37-5 5-12-1-13-11Z" fill={EAR} {...line}
              style={{ originX: 0.2, originY: 0 }} animate={{ rotate: mood === "wow" ? -18 : excited ? -8 : mood === "sleepy" ? 4 : 0 }}
              transition={{ type: "spring", stiffness: 220, damping: 12 }} />

            {/* pilot cap */}
            <path d="M31.5 40C31 17 89 17 88.5 40Z" fill="#ffd43b" {...line} />
            <path d="M30 37.5Q60 31.5 90 37.5l.4 5.4Q60 37 29.6 42.9Z" fill={INK} />
            <path d="M58 41.5q24-6 44 2.5-16 6-43 3Z" fill={INK} />
            <circle cx="60" cy="27.5" r="6.2" fill={INK} />
            <rect x="55.2" y="25.7" width="9.6" height="3.6" rx="1" fill="#ffd43b" />

            {/* muzzle and cheeks */}
            <ellipse cx="60" cy="70" rx="16" ry="11" fill={CREAM} />
            <motion.ellipse cx="38" cy="68" rx="5" ry="3" fill="#ff8f7a" animate={{ opacity: excited ? 0.9 : 0.5 }} />
            <motion.ellipse cx="82" cy="68" rx="5" ry="3" fill="#ff8f7a" animate={{ opacity: excited ? 0.9 : 0.5 }} />

            {/* brows */}
            <motion.g animate={{ y: mood === "wow" ? -3 : 0 }} stroke={INK} strokeWidth="2" strokeLinecap="round" fill="none">
              <path d="M42 44.5q4-2.5 8 0" /><path d="M70 44.5q4-2.5 8 0" />
            </motion.g>

            {/* eyes */}
            {mood === "happy" ? (
              <g stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
                <path d="M41.5 56q5.5-7 11 0" /><path d="M67.5 56q5.5-7 11 0" />
              </g>
            ) : eyesClosed ? (
              <g stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none">
                <path d="M41.5 55q5.5 4 11 0" /><path d="M67.5 55q5.5 4 11 0" />
              </g>
            ) : (
              <g transform={`translate(${look.x} ${look.y})`}>
                <ellipse cx="47" cy="55" rx={mood === "wow" ? 7.2 : 6.4} ry={mood === "wow" ? 8.6 : 7.6} fill={INK} />
                <ellipse cx="73" cy="55" rx={mood === "wow" ? 7.2 : 6.4} ry={mood === "wow" ? 8.6 : 7.6} fill={INK} />
                <circle cx="49.4" cy="51.6" r="2.6" fill="#fff" /><circle cx="75.4" cy="51.6" r="2.6" fill="#fff" />
                <circle cx="45" cy="58.6" r="1.1" fill="#fff" /><circle cx="71" cy="58.6" r="1.1" fill="#fff" />
              </g>
            )}

            {/* nose */}
            <path d="M54.5 63.2q5.5-3.2 11 0-1.4 5-5.5 6-4.1-1-5.5-6Z" fill={INK} />
            <ellipse cx="58" cy="63.8" rx="1.7" ry="0.9" fill="#fff" opacity="0.8" />

            {/* mouth */}
            {mood === "wow" ? (
              <ellipse cx="60" cy="75.5" rx="3.6" ry="4.2" fill={MOUTH} {...line} strokeWidth={1.6} />
            ) : mood === "happy" ? (
              <g>
                <path d="M52.5 71.5q7.5 11 15 0Z" fill={MOUTH} {...line} strokeWidth={1.8} />
                <path d="M56.2 75.6q3.8 5.4 7.6 0-3.8-2.2-7.6 0Z" fill="#ff8a8a" />
              </g>
            ) : mood === "sleepy" ? (
              <path d="M57 73.5q3 2 6 0" stroke={INK} strokeWidth="2" strokeLinecap="round" fill="none" />
            ) : (
              <path d="M60 69.2v2.6M53.5 71.8q3.25 3.6 6.5 0 3.25 3.6 6.5 0" stroke={INK} strokeWidth="2.1" strokeLinecap="round" fill="none" />
            )}

            {/* tag */}
            <motion.g style={{ originX: 0.5, originY: 0 }} animate={excited && !reduce ? { rotate: [-10, 10, -10] } : { rotate: 0 }} transition={{ duration: 0.6, repeat: excited ? Infinity : 0 }}>
              <circle cx="60" cy="92" r="5.6" fill="#ffd43b" {...line} strokeWidth={1.8} />
              <path d="M57 92h6" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
            </motion.g>
          </motion.g>
        </motion.g>
      </motion.g>

      {mood === "sleepy" && !reduce && (
        <g fill={INK} fontFamily="var(--font-display)" fontWeight="700">
          {[0, 1].map((i) => (
            <motion.text key={i} x={94 + i * 9} y={26 - i * 10} fontSize={11 + i * 3}
              animate={{ opacity: [0, 1, 0], y: [0, -8, -14] }} transition={{ duration: 2.4, repeat: Infinity, delay: i * 1.1 }}>z</motion.text>
          ))}
        </g>
      )}
      {excited && !reduce && (
        <g fill="#ffd43b" stroke={INK} strokeWidth="1.2" strokeLinejoin="round">
          {[[12, 34], [108, 24], [106, 70]].map(([x, y], i) => (
            <motion.path key={i} d={`M${x} ${y - 6}l1.7 4.3 4.3 1.7-4.3 1.7-1.7 4.3-1.7-4.3-4.3-1.7 4.3-1.7Z`}
              initial={{ opacity: 0, scale: 0 }} animate={{ opacity: [0, 1, 0], scale: [0, 1.15, 0] }}
              transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.3 }} style={{ originX: 0.5, originY: 0.5 }} />
          ))}
        </g>
      )}
    </svg>
  );
}
