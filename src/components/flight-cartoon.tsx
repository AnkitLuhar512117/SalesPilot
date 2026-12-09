"use client";

import type { CSSProperties, ReactNode } from "react";
import { Beam } from "./beam";
import s from "./flight-clip.module.css";

/**
 * Flight SP-101, drawn: the characters, props and ten scenes of the cartoon. Each scene is one 1600 × 900 SVG.
 * Everything moves with the CSS animations in flight-clip.module.css, timed by animation-delay from the moment the
 * scene starts, so the player can pause it like a video. Every company and person in it is invented.
 */

const INK = "#1c1b18";
const CREAM = "#fffcf5";
const SUN = "#ffd43b";
const ORANGE = "#c2410c";
const RED = "#e5483b";
const GREEN = "#1d7044";
const SKY = "#c9defc";
const MINT = "#bfe6cf";
const WALL = "#f6eedb";
const FLOOR = "#e6d3ad";
const WOOD = "#c98b4f";
const WOOD_DARK = "#a86c37";
const ink = { stroke: INK, strokeWidth: 6, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const DISPLAY: CSSProperties = { fontFamily: "var(--font-display)" };
const SANS: CSSProperties = { fontFamily: "var(--font-sans)" };
const MONO: CSSProperties = { fontFamily: "var(--font-mono)" };

// ── Building blocks ─────────────────────────────────────────────────────────────────────────────────────────────

type Move =
  | "pop" | "rise" | "drop" | "slideL" | "slideR" | "fadeIn" | "fadeOut" | "jitter" | "wobble" | "spin" | "spinFast"
  | "drip" | "bob" | "type" | "wave" | "suck" | "stamp" | "zoom" | "flyin" | "land" | "nosedive" | "mail" | "feed"
  | "press" | "flipOut" | "flipIn" | "blink" | "confetti" | "drift" | "speed" | "pulse" | "propel" | "shake";
type Origin = "c" | "b" | "t" | "l" | "bl" | "br" | "tl";

/** One moving group: what it does, when it starts (seconds into the scene) and the point it turns around. */
function A({ k, d = 0, o = "c", style, children }: { k: Move; d?: number; o?: Origin; style?: CSSProperties; children: ReactNode }) {
  return <g className={`${s.g} ${s[`o${o}`]} ${s[k]}`} style={{ animationDelay: `${d}s`, ...style }}>{children}</g>;
}

const at = (x: number, y: number, scale = 1) => `translate(${x} ${y})${scale === 1 ? "" : ` scale(${scale})`}`;

function T({ x, y, size = 32, weight = 700, fill = INK, anchor = "start", font = SANS, spacing, opacity, children }: {
  x: number; y: number; size?: number; weight?: number; fill?: string; anchor?: "start" | "middle" | "end"; font?: CSSProperties; spacing?: string; opacity?: number; children: ReactNode;
}) {
  return <text x={x} y={y} fontSize={size} fontWeight={weight} fill={fill} textAnchor={anchor} opacity={opacity} style={{ ...font, letterSpacing: spacing }}>{children}</text>;
}

function Frame({ bg = WALL, children }: { bg?: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 1600 900" className="absolute inset-0 size-full" aria-hidden>
      <rect width="1600" height="900" fill={bg} />
      {children}
    </svg>
  );
}

function Office() {
  return (
    <>
      <rect width="1600" height="900" fill={WALL} />
      <path d="M0 120H1600" stroke={INK} strokeOpacity="0.06" strokeWidth="240" />
      <rect y="780" width="1600" height="120" fill={FLOOR} />
      <path d="M0 780H1600" {...ink} />
    </>
  );
}

function Desk({ x, y, w = 680 }: { x: number; y: number; w?: number }) {
  return (
    <g>
      <rect x={x - w / 2 + 30} y={y + 30} width={w - 60} height={900 - y} fill={WOOD_DARK} {...ink} />
      <rect x={x - w / 2} y={y} width={w} height="34" rx="8" fill={WOOD} {...ink} />
    </g>
  );
}

function Cloud({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return <path transform={at(x, y, scale)} d="M-90 30Q-122 30-112 0Q-100-30-62-20Q-50-62 0-56Q50-62 62-20Q110-26 106 8Q110 30 80 30Z" fill={CREAM} {...ink} />;
}

function Clock({ x, y, r = 70, fast = false }: { x: number; y: number; r?: number; fast?: boolean }) {
  return (
    <g transform={at(x, y)}>
      <circle r={r} fill={CREAM} {...ink} />
      {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M0 ${-r + 10}V${-r + 20}`} stroke={INK} strokeWidth="5" strokeLinecap="round" transform={`rotate(${i * 30})`} />)}
      <A k="spin" o="b" style={{ animationDuration: fast ? "2.4s" : "40s" }}><path d={`M0 0V${-r * 0.42}`} stroke={INK} strokeWidth="9" strokeLinecap="round" /></A>
      <A k="spinFast" o="b" style={{ animationDuration: fast ? "0.5s" : "8s" }}><path d={`M0 0V${-r * 0.68}`} stroke={RED} strokeWidth="6" strokeLinecap="round" /></A>
      <circle r="7" fill={INK} />
    </g>
  );
}

function Sticky({ x, y, rot = 0, lines, color = SUN, w = 230, h = 130, d = 0, shake = true }: {
  x: number; y: number; rot?: number; lines: string[]; color?: string; w?: number; h?: number; d?: number; shake?: boolean;
}) {
  const note = (
    <g>
      <rect x={-w / 2 + 6} y={-h / 2 + 8} width={w} height={h} fill={INK} opacity="0.18" />
      <rect x={-w / 2} y={-h / 2} width={w} height={h} fill={color} {...ink} />
      <rect x={-34} y={-h / 2 - 12} width="68" height="24" fill={CREAM} opacity="0.75" transform="rotate(-4)" />
      {lines.map((t, i) => <T key={t} x={0} y={(i - (lines.length - 1) / 2) * 36 + 11} size={30} anchor="middle">{t}</T>)}
    </g>
  );
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <A k="pop" d={d}>{shake ? <A k="jitter" d={d * 0.37}>{note}</A> : note}</A>
    </g>
  );
}

/** A speech bubble whose tail points down at tailX. */
function Bubble({ x, y, w, h, lines, tailX, size = 32, d = 0 }: { x: number; y: number; w: number; h: number; lines: string[]; tailX: number; size?: number; d?: number }) {
  const line = size * 1.35;
  return (
    <A k="pop" d={d} o="b">
      <rect x={x} y={y} width={w} height={h} rx="30" fill={CREAM} {...ink} />
      <path d={`M${tailX - 30} ${y + h - 6}L${tailX - 10} ${y + h + 52}L${tailX + 34} ${y + h - 6}Z`} fill={CREAM} />
      <path d={`M${tailX - 30} ${y + h}L${tailX - 10} ${y + h + 52}L${tailX + 34} ${y + h}`} fill="none" {...ink} />
      {lines.map((t, i) => <T key={t} x={x + w / 2} y={y + h / 2 + (i - (lines.length - 1) / 2) * line + size * 0.35} size={size} anchor="middle">{t}</T>)}
    </A>
  );
}

function Board({ x, y, flipAt }: { x: number; y: number; flipAt?: number }) {
  return (
    <g transform={at(x, y)}>
      <rect width="660" height="180" rx="20" fill="#141311" stroke="#3a3732" strokeWidth="6" />
      <T x={34} y={50} size={24} fill={SUN} spacing="0.25em" weight={800}>DEPARTURES</T>
      <T x={626} y={50} size={22} fill={CREAM} anchor="end" opacity={0.5} spacing="0.2em">GATE 0</T>
      {[["FLIGHT", 34], ["TO", 180], ["STATUS", 460]].map(([t, x0]) => <T key={t} x={x0 as number} y={90} size={18} fill={CREAM} opacity={0.45} spacing="0.2em">{t}</T>)}
      <T x={34} y={146} size={38} fill={CREAM} font={MONO}>SP101</T>
      <T x={180} y={146} size={38} fill={CREAM} font={MONO}>CLOSED DEAL</T>
      {flipAt === undefined ? (
        <A k="blink"><T x={460} y={146} size={38} fill={RED} font={MONO}>DELAYED</T></A>
      ) : (
        <>
          <A k="flipOut" d={flipAt}><T x={460} y={146} size={38} fill={RED} font={MONO}>DELAYED</T></A>
          <A k="flipIn" d={flipAt + 0.25}><T x={460} y={146} size={38} fill="#7be0a4" font={MONO}>ON TIME</T></A>
        </>
      )}
    </g>
  );
}

/** A wall calendar for March. highlight paints one day yellow; circle rings one day in red. */
function Calendar({ x, y, header = RED, highlight, circle, circleAt = 0.5, children }: {
  x: number; y: number; header?: string; highlight?: number; circle?: number; circleAt?: number; children?: ReactNode;
}) {
  const cell = (n: number) => ({ cx: 42 + ((n - 1) % 7) * 56, cy: 139 + Math.floor((n - 1) / 7) * 58 });
  return (
    <g transform={at(x, y)}>
      <rect x="10" y="12" width="420" height="430" rx="14" fill={INK} opacity="0.15" />
      <rect width="420" height="430" rx="14" fill={CREAM} {...ink} />
      <path d="M0 14Q0 0 14 0H406Q420 0 420 14V84H0Z" fill={header} {...ink} />
      <T x={210} y={58} size={40} fill={CREAM} anchor="middle" font={DISPLAY} weight={600}>March</T>
      {highlight && <A k="pop" d={0.3}><rect x={cell(highlight).cx - 26} y={cell(highlight).cy - 26} width="52" height="52" rx="10" fill={SUN} {...ink} strokeWidth={4} /></A>}
      {Array.from({ length: 31 }, (_, i) => {
        const c = cell(i + 1);
        return <T key={i} x={c.cx} y={c.cy + 8} size={22} anchor="middle" opacity={i + 1 === highlight ? 1 : 0.55} weight={i + 1 === highlight ? 800 : 600}>{i + 1}</T>;
      })}
      {circle && <ellipse className={s.draw} style={{ animationDelay: `${circleAt}s` }} pathLength={1} cx={cell(circle).cx} cy={cell(circle).cy - 1} rx="30" ry="25" fill="none" stroke={RED} strokeWidth="6" />}
      {children}
    </g>
  );
}

function Monitor({ x, y, w, h, deskY, children }: { x: number; y: number; w: number; h: number; deskY: number; children?: ReactNode }) {
  return (
    <g>
      <rect x={x + w / 2 - 12} y={y + h} width="24" height={deskY - y - h} fill="#5b574f" {...ink} strokeWidth={5} />
      <rect x={x + w / 2 - 50} y={deskY - 12} width="100" height="14" rx="5" fill="#5b574f" {...ink} strokeWidth={5} />
      <rect x={x} y={y} width={w} height={h} rx="14" fill={INK} {...ink} />
      <rect x={x + 12} y={y + 12} width={w - 24} height={h - 24} rx="6" fill={CREAM} />
      {children}
    </g>
  );
}

function Mug({ x, y, d = 0 }: { x: number; y: number; d?: number }) {
  return (
    <g transform={at(x, y)}>
      <A k="pop" d={d} o="b">
        <A k="bob" d={d}><path d="M-10-74q-8-12 0-24M8-78q-8-12 0-24" fill="none" stroke={INK} strokeOpacity="0.4" strokeWidth="5" strokeLinecap="round" /></A>
        <path d="M24-48q22 0 22 18t-22 18" fill="none" {...ink} strokeWidth={5} />
        <path d="M-24-60H24V-8Q24 0 16 0H-16Q-24 0-24-8Z" fill={CREAM} {...ink} strokeWidth={5} />
        <path d="M-24-42H24" stroke={ORANGE} strokeWidth="8" />
      </A>
    </g>
  );
}

function Bin({ x, y }: { x: number; y: number }) {
  return (
    <g transform={at(x, y)}>
      <path d="M-56-110H56L44 0H-44Z" fill="#8a9bb5" {...ink} />
      <path d="M-30-90L-24-14M0-90V-14M30-90L24-14" stroke={INK} strokeOpacity="0.35" strokeWidth="5" />
      <rect x="-64" y="-124" width="128" height="18" rx="6" fill="#6f7f99" {...ink} />
    </g>
  );
}

// ── People ──────────────────────────────────────────────────────────────────────────────────────────────────────

type Look = { skin: string; hair: string; hairStyle: "bun" | "short" | "bob"; shirt: string; glasses?: boolean };
const MAYA: Look = { skin: "#f1c27d", hair: "#3b2a20", hairStyle: "bun", shirt: ORANGE };
const DEV: Look = { skin: "#a86b45", hair: INK, hairStyle: "short", shirt: "#4a6fa5", glasses: true };
const PRIYA: Look = { skin: "#c68a5a", hair: "#2a1d17", hairStyle: "bob", shirt: GREEN };

type Mood = "happy" | "calm" | "stressed" | "sad" | "wow";
type Pose = "desk" | "head" | "phone" | "press" | "wave" | "cheer";

/** Left and right arm paths, from the shoulders to where the hands are. */
const ARMS: Record<Pose, [string, string]> = {
  desk: ["M-95 -200Q-160 -120 -90 -70", "M95 -200Q160 -120 90 -70"],
  head: ["M-95 -200Q-200 -290 -100 -400", "M95 -200Q200 -290 100 -400"],
  phone: ["M-95 -200Q-160 -120 -90 -70", "M95 -200Q175 -250 92 -330"],
  press: ["M-95 -200Q-160 -120 -90 -70", "M95 -200Q200 -160 215 -70"],
  wave: ["M-95 -200Q-160 -120 -90 -70", "M95 -200Q210 -240 195 -390"],
  cheer: ["M-95 -200Q-210 -250 -190 -400", "M95 -200Q210 -250 190 -400"],
};
const handOf = (d: string) => {
  const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  return [n[n.length - 2]!, n[n.length - 1]!] as const;
};

function Arm({ d, look }: { d: string; look: Look }) {
  const [hx, hy] = handOf(d);
  return (
    <g>
      <path d={d} fill="none" stroke={INK} strokeWidth="46" strokeLinecap="round" />
      <path d={d} fill="none" stroke={look.shirt} strokeWidth="33" strokeLinecap="round" />
      <circle cx={hx} cy={hy} r="23" fill={look.skin} {...ink} />
    </g>
  );
}

function Face({ mood }: { mood: Mood }) {
  const eyes =
    mood === "happy" ? (
      <g fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round"><path d="M-44-338q14-16 28 0" /><path d="M16-338q14-16 28 0" /></g>
    ) : mood === "wow" ? (
      <g><circle cx="-30" cy="-342" r="13" fill={INK} /><circle cx="30" cy="-342" r="13" fill={INK} /><circle cx="-26" cy="-346" r="4" fill={CREAM} /><circle cx="34" cy="-346" r="4" fill={CREAM} /></g>
    ) : (
      <g fill={INK}><ellipse cx="-30" cy="-340" rx="8" ry="11" /><ellipse cx="30" cy="-340" rx="8" ry="11" /></g>
    );
  const worried = mood === "stressed" || mood === "sad";
  const brows = worried
    ? <path d="M-48-364L-16-378M48-364L16-378" stroke={INK} strokeWidth="7" strokeLinecap="round" />
    : <path d="M-46-374q14-8 28 0M18-374q14-8 28 0" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />;
  const mouth = {
    happy: <path d="M-34-308Q0-262 34-308Z" fill={INK} stroke={INK} strokeWidth="4" strokeLinejoin="round" />,
    calm: <path d="M-24-302q24 18 48 0" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" />,
    stressed: <path d="M-30-298q7.5-10 15 0t15 0t15 0t15 0" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />,
    sad: <path d="M-24-290q24-20 48 0" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" />,
    wow: <ellipse cx="0" cy="-296" rx="13" ry="17" fill={INK} />,
  }[mood];
  return (
    <g>
      {eyes}
      {brows}
      {!worried && <g fill="#f08a6c" opacity="0.45"><circle cx="-54" cy="-310" r="13" /><circle cx="54" cy="-310" r="13" /></g>}
      {mouth}
    </g>
  );
}

const FRONT_HAIR = {
  bun: "M-84-350Q-88-430 0-430Q88-430 84-350Q56-398 0-396Q-56-398-84-350Z",
  short: "M-86-346Q-90-432 0-432Q90-432 86-346Q74-384 34-390Q0-372-34-394Q-70-382-86-346Z",
  bob: "M-86-346Q-84-428 0-428Q84-428 86-346Q40-394-6-384Q-50-396-86-346Z",
};

/** A person from the waist up, with the waist at (x, y). busy makes desk hands type. */
function Person({ look, mood, pose, x, y, scale = 1, flip = false, busy = false }: {
  look: Look; mood: Mood; pose: Pose; x: number; y: number; scale?: number; flip?: boolean; busy?: boolean;
}) {
  const [left, right] = ARMS[pose];
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale})`}>
      {look.hairStyle === "bob" && <path d="M-104-330Q-110-446 0-446Q110-446 104-330V-262Q70-250 52-272H-52Q-70-250-104-262Z" fill={look.hair} {...ink} />}
      {look.hairStyle === "bun" && <circle cx="0" cy="-440" r="36" fill={look.hair} {...ink} />}
      <rect x="-25" y="-272" width="50" height="50" fill={look.skin} {...ink} />
      <path d="M-118 10V-168Q-118-234-52-240H52Q118-234 118-168V10Z" fill={look.shirt} {...ink} />
      <path d="M-34-240L0-198L34-240" fill={CREAM} {...ink} />
      <circle cx="-82" cy="-336" r="17" fill={look.skin} {...ink} />
      <circle cx="82" cy="-336" r="17" fill={look.skin} {...ink} />
      <circle cx="0" cy="-340" r="82" fill={look.skin} {...ink} />
      <path d={FRONT_HAIR[look.hairStyle]} fill={look.hair} {...ink} />
      <Face mood={mood} />
      {look.glasses && <g fill="none" stroke={INK} strokeWidth="5"><circle cx="-30" cy="-340" r="23" /><circle cx="30" cy="-340" r="23" /><path d="M-7-342h14" /></g>}
      {mood === "stressed" && (
        <>
          <A k="drip"><path transform="translate(-104 -404)" d="M0-16Q12 0 0 9Q-12 0 0-16Z" fill={SKY} {...ink} strokeWidth={3} /></A>
          <A k="drip" d={0.5}><path transform="translate(110 -380)" d="M0-16Q12 0 0 9Q-12 0 0-16Z" fill={SKY} {...ink} strokeWidth={3} /></A>
        </>
      )}
      {pose === "desk" && busy ? <A k="type"><Arm d={left} look={look} /></A> : <Arm d={left} look={look} />}
      {pose === "desk" && busy ? <A k="type" d={0.1}><Arm d={right} look={look} /></A>
        : pose === "wave" ? <A k="wave" o="bl"><Arm d={right} look={look} /></A>
        : <Arm d={right} look={look} />}
      {pose === "phone" && <rect x="66" y="-392" width="40" height="84" rx="9" fill={INK} transform="rotate(12 86 -350)" />}
    </g>
  );
}

// ── The plane ───────────────────────────────────────────────────────────────────────────────────────────────────

/** SalesPilot's plane, facing right, centred on (0, 0), with Beam at the controls. */
function Plane({ banner }: { banner?: string }) {
  return (
    <g>
      {banner && (
        <g>
          <path d="M-262-50H-340" stroke={INK} strokeWidth="4" />
          <path d="M-880-108H-340L-360-58L-340-8H-880Z" fill={CREAM} {...ink} />
          <T x={-615} y={-44} size={40} anchor="middle" weight={800}>{banner}</T>
        </g>
      )}
      <path d="M-230-20L-282-150H-204L-150-30Z" fill={SUN} {...ink} />
      <g transform="translate(92 -196)"><Beam size={160} mood="happy" wave /></g>
      <path d="M-262-36Q-262-80-180-80H150Q262-80 284 0Q262 72 150 72H-180Q-262 72-262 30Z" fill={SUN} {...ink} />
      <path d="M-250 16H272" stroke={ORANGE} strokeWidth="12" />
      <path d="M214-80L238-136L262-130L256-80Z" fill={SKY} opacity="0.75" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
      {[-170, -110, -50, 10].map((cx) => <circle key={cx} cx={cx} cy={-30} r="15" fill={SKY} {...ink} strokeWidth={5} />)}
      <T x={110} y={58} size={34} anchor="middle" weight={800} spacing="0.08em">SALESPILOT</T>
      <path d="M-20 72V112M200 72V112" stroke={INK} strokeWidth="8" />
      <circle cx="-20" cy="120" r="18" fill={INK} /><circle cx="200" cy="120" r="18" fill={INK} />
      <path d="M-190 4L-60 4L-110 150H-240Z" fill="#f2b705" {...ink} />
      <circle cx="288" cy="0" r="15" fill={INK} />
      <A k="propel"><ellipse cx="296" cy="0" rx="10" ry="96" fill={INK} opacity="0.45" /></A>
    </g>
  );
}

// ── The scenes ──────────────────────────────────────────────────────────────────────────────────────────────────

export function SceneCity() {
  const back: Array<[number, number, number]> = [[60, 160, 300], [240, 130, 390], [1110, 160, 350], [1290, 170, 280], [1460, 140, 370]];
  const lit = [0, 3, 5, 6, 9, 10, 12, 15];
  return (
    <Frame bg={SKY}>
      <A k="zoom" d={3.3} style={{ transformBox: "view-box", transformOrigin: "855px 525px" }}>
        <A k="pop"><circle cx="1330" cy="170" r="90" fill={SUN} {...ink} /></A>
        <A k="drift"><Cloud x={980} y={130} /><Cloud x={1480} y={330} scale={0.8} /></A>
        {back.map(([x, w, h], i) => (
          <A key={x} k="rise" d={0.1 + i * 0.08}>
            <rect x={x} y={780 - h} width={w} height={h} fill="#9fb6dc" {...ink} />
            {Array.from({ length: Math.floor(h / 70) }, (_, r) => <rect key={r} x={x + 24} y={780 - h + 30 + r * 70} width={w - 48} height="26" fill={CREAM} opacity="0.5" />)}
          </A>
        ))}
        <rect y="780" width="1600" height="120" fill="#9cc79f" />
        <path d="M0 780H1600" {...ink} />
        <A k="rise" d={0.35}>
          <rect x="560" y="250" width="480" height="530" fill={CREAM} {...ink} />
          {Array.from({ length: 16 }, (_, i) => {
            const x = 600 + (i % 4) * 110;
            const y = 300 + Math.floor(i / 4) * 92;
            return (
              <g key={i}>
                <rect x={x} y={y} width="70" height="60" rx="6" fill="#e9e2d0" {...ink} strokeWidth={4} />
                {lit.includes(i) && <A k="fadeIn" d={1 + lit.indexOf(i) * 0.12}><rect x={x} y={y} width="70" height="60" rx="6" fill={SUN} {...ink} strokeWidth={4} /></A>}
              </g>
            );
          })}
          <rect x="755" y="676" width="90" height="104" rx="8" fill={ORANGE} {...ink} />
        </A>
        <A k="drop" d={0.9}>
          <rect x="580" y="164" width="440" height="108" rx="16" fill={INK} />
          <T x={800} y={222} size={48} fill={CREAM} anchor="middle" font={DISPLAY} weight={600}>Kestrel &amp; Vale</T>
          <T x={800} y={256} size={20} fill={SUN} anchor="middle" spacing="0.35em" weight={800}>CONSULTING</T>
        </A>
        {[[470, 760], [1110, 760], [1190, 770]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="44" fill="#5f9e6a" {...ink} />)}
        <A k="pop" d={1.6}><Board x={50} y={40} /></A>
      </A>
    </Frame>
  );
}

export function SceneBusywork() {
  return (
    <Frame>
      <Office />
      <Clock x={150} y={150} fast />
      <Sticky x={320} y={320} rot={-6} lines={["Research:", "23 tabs"]} d={0.5} />
      <Sticky x={560} y={150} rot={4} lines={["Write the", "brief"]} d={1} />
      <Sticky x={1060} y={150} rot={-4} lines={["Call notes:", "3 places"]} d={1.5} />
      <Sticky x={1340} y={300} rot={6} lines={["Follow-up", "email?"]} d={2} />
      <Sticky x={1360} y={520} rot={-5} lines={["Update", "the CRM"]} d={2.5} />
      <Sticky x={260} y={540} rot={5} lines={["120k or", "150k??"]} color="#ffb4a2" d={3} />
      <Person look={MAYA} mood="stressed" pose="head" x={800} y={760} />
      <Monitor x={950} y={470} w={240} h={170} deskY={700}>
        {Array.from({ length: 6 }, (_, i) => <A key={i} k="pop" d={0.4 + i * 0.3}><rect x={968 + i * 34} y={488} width="28" height="20" rx="4" fill={i % 2 ? SKY : MINT} stroke={INK} strokeWidth="3" /></A>)}
        <A k="pop" d={2.3}><T x={1070} y={580} size={30} anchor="middle" weight={800} fill={RED}>+17 tabs</T></A>
      </Monitor>
      <Desk x={800} y={700} />
      <A k="wobble" d={3} o="b">
        {Array.from({ length: 10 }, (_, i) => (
          <A key={i} k="drop" d={0.3 + i * 0.26}><rect x={500 + (i % 3) * 6} y={684 - i * 16} width="150" height="16" fill={CREAM} {...ink} strokeWidth={4} /></A>
        ))}
      </A>
      <Mug x={700} y={700} d={1.2} />
      <Mug x={760} y={700} d={2.2} />
    </Frame>
  );
}

export function SceneMissed() {
  return (
    <Frame>
      <Office />
      <Calendar x={140} y={110} circle={14} circleAt={0.5}>
        <A k="stamp" d={2}>
          <g transform="translate(210 245)">
            <rect x="-180" y="-62" width="360" height="124" rx="16" fill={CREAM} fillOpacity="0.85" stroke={RED} strokeWidth="10" />
            <T x={0} y={26} size={76} anchor="middle" fill={RED} font={DISPLAY} weight={700} spacing="0.08em">MISSED</T>
          </g>
        </A>
      </Calendar>
      <Sticky x={640} y={260} rot={6} lines={["Budget", "sign-off!"]} w={190} h={120} d={0.9} shake={false} />
      <Person look={MAYA} mood="sad" pose="phone" x={1050} y={770} />
      <Desk x={1050} y={710} />
      <Bubble x={1150} y={110} w={400} h={150} lines={["We’ve signed with", "another firm."]} tailX={1200} d={2.8} />
      <A k="nosedive" d={3.6}>
        <g transform="translate(780 400)">
          <path d="M-80-24L90 0L-80 24L-50 0Z" fill={CREAM} {...ink} />
          <path d="M-50 0H90" stroke={INK} strokeWidth="4" />
          <T x={-10} y={-10} size={22} weight={800} anchor="middle">DEAL</T>
        </g>
      </A>
      <Bin x={1500} y={800} />
    </Frame>
  );
}

export function SceneRescue() {
  return (
    <Frame bg={SKY}>
      {[150, 300, 520, 690, 820].map((y, i) => (
        <A key={y} k="speed" d={i * 0.13}><rect x={1300} y={y} width={220} height="10" rx="5" fill={CREAM} /></A>
      ))}
      <Cloud x={260} y={180} scale={1.2} />
      <Cloud x={1360} y={760} />
      <g transform={at(980, 430)}>
        <A k="flyin"><A k="bob" d={2.2}><Plane banner="SalesPilot to the rescue" /></A></A>
      </g>
      <A k="rise" d={2.4}><T x={800} y={830} size={60} anchor="middle" font={DISPLAY} weight={600}>Now boarding: SalesPilot</T></A>
    </Frame>
  );
}

export function SceneBrief() {
  const clutter: Array<[number, number, number, string]> = [[260, 300, -6, "Research"], [560, 170, 4, "Brief"], [1180, 330, 5, "Notes"], [380, 560, -4, "CRM"]];
  const rows: Array<[string, string]> = [["Who’s coming: Priya, Leo", "CRM"], ["Goal: fewer stock-outs", "last call"], ["Ask: is the budget approved?", "open question"], ["Risk: a rival pitched", "notes"]];
  return (
    <Frame>
      <Office />
      {clutter.map(([x, y, r, t], i) => (
        <A key={t} k="suck" d={0.2 + i * 0.14} style={{ "--tx": `${1440 - x}px`, "--ty": `${740 - y}px` } as CSSProperties}>
          <g transform={`translate(${x} ${y}) rotate(${r})`}>
            <rect x="-110" y="-60" width="220" height="120" fill={SUN} {...ink} />
            <T x={0} y={11} size={30} anchor="middle">{t}</T>
          </g>
        </A>
      ))}
      <Bin x={1440} y={800} />
      <Person look={MAYA} mood="happy" pose="desk" x={420} y={760} busy />
      <Desk x={430} y={700} w={660} />
      <g transform={at(600, 480)}><A k="drop" d={0.8} o="b"><Beam size={230} mood="happy" wave /></A></g>
      <A k="slideR" d={1.4}>
        <rect x="912" y="132" width="600" height="520" rx="24" fill={SUN} {...ink} />
        <rect x="900" y="120" width="600" height="520" rx="24" fill={CREAM} {...ink} />
        <T x={940} y={190} size={44} font={DISPLAY} weight={600}>Brief · Larkspur Foods</T>
        <T x={940} y={228} size={22} opacity={0.6}>Thu 10:00 · prepared by SalesPilot</T>
        <path d="M930 252H1470" stroke={INK} strokeOpacity="0.3" strokeWidth="4" strokeDasharray="12 10" />
        {rows.map(([label, source], i) => {
          const y = 310 + i * 86;
          return (
            <A key={label} k="rise" d={2 + i * 0.45}>
              <circle cx="956" cy={y - 10} r="20" fill={GREEN} />
              <path d={`M946 ${y - 10}l7 7l13-14`} fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
              <T x={990} y={y} size={30}>{label}</T>
              <rect x="990" y={y + 12} width={source.length * 12 + 28} height="30" rx="15" fill="#efe9dc" stroke={INK} strokeOpacity="0.3" strokeWidth="2" />
              <T x={1004} y={y + 34} size={19} weight={700}>{source}</T>
            </A>
          );
        })}
      </A>
    </Frame>
  );
}

export function SceneDebrief() {
  const cards: Array<[string, string, string]> = [["BUDGET", "$120,000", "“Budget is $120,000.”"], ["DEADLINE", "14 March", "“sign-off by 14 March”"], ["DECIDES", "Priya Shah", "“I make the final call.”"]];
  return (
    <Frame>
      <Office />
      {cards.map(([label, value, quote], i) => {
        const y = 170 + i * 180;
        return (
          <A key={label} k="slideL" d={3 + i * 0.6}>
            <rect x="1130" y={y} width="420" height="146" rx="18" fill={CREAM} {...ink} />
            <T x={1154} y={y + 38} size={20} opacity={0.55} spacing="0.15em" weight={800}>{label}</T>
            <T x={1154} y={y + 88} size={42} font={DISPLAY} weight={600}>{value}</T>
            <T x={1154} y={y + 124} size={20} opacity={0.7} weight={600}>{quote}</T>
            <rect x="1404" y={y + 16} width="128" height="36" rx="18" fill={GREEN} />
            <path d={`M1420 ${y + 34}l6 6l11-12`} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <T x={1446} y={y + 42} size={19} fill="#fff" weight={800}>quote</T>
          </A>
        );
      })}
      <A k="feed" d={2}>
        <g transform="translate(590 500)">
          <rect width="160" height="70" rx="6" fill={CREAM} {...ink} strokeWidth={4} />
          <path d="M18 22H140M18 38H120M18 54H132" stroke={INK} strokeOpacity="0.35" strokeWidth="5" />
        </g>
      </A>
      <g transform={at(850, 196)}><Beam size={120} mood="happy" /></g>
      <A k="shake" d={2.6}>
        <path d="M820 360L790 300H1030L1000 360Z" fill={CREAM} {...ink} />
        <rect x="770" y="360" width="280" height="330" rx="24" fill={SUN} {...ink} />
        <circle cx="910" cy="480" r="72" fill={CREAM} {...ink} />
        <A k="spinFast" style={{ animationDuration: "1.6s" }}><circle cx="910" cy="480" r="40" fill="none" stroke={INK} strokeWidth="16" strokeDasharray="12 10" /></A>
        <circle cx="910" cy="480" r="22" fill={SKY} {...ink} strokeWidth={5} />
        <T x={910} y={620} size={34} anchor="middle" weight={800}>SalesPilot</T>
        <T x={910} y={656} size={20} anchor="middle" opacity={0.6} weight={700}>checks every quote</T>
      </A>
      <Desk x={380} y={700} w={600} />
      <rect x="170" y="400" width="420" height="270" rx="16" fill={INK} />
      <clipPath id="flight-call-screen"><rect x="186" y="416" width="388" height="238" rx="6" /></clipPath>
      <rect x="186" y="416" width="388" height="238" rx="6" fill={SKY} />
      <g clipPath="url(#flight-call-screen)"><Person look={PRIYA} mood="calm" pose="desk" x={380} y={720} scale={0.55} /></g>
      <circle cx="210" cy="440" r="9" fill={RED} />
      <path d="M130 670H630L600 704H160Z" fill="#d9d4c7" {...ink} />
      <Bubble x={70} y={70} w={640} h={220} lines={["Budget is $120,000.", "We need sign-off by 14 March.", "And I make the final call."]} tailX={420} size={34} d={0.5} />
    </Frame>
  );
}

export function SceneFollowUp() {
  return (
    <Frame>
      <Office />
      <A k="pop" d={0.1}>
        <rect x="652" y="102" width="620" height="380" rx="22" fill={SUN} {...ink} />
        <rect x="640" y="90" width="620" height="380" rx="22" fill={CREAM} {...ink} />
        <path d="M640 112Q640 90 662 90H1238Q1260 90 1260 112V150H640Z" fill={INK} />
        <T x={670} y={130} size={24} fill={CREAM} weight={700}>Follow-up email</T>
        <rect x="1010" y="104" width="232" height="34" rx="17" fill={SUN} />
        <T x={1126} y={128} size={19} anchor="middle" weight={800}>drafted by SalesPilot</T>
        <T x={670} y={198} size={24} opacity={0.6}>To: priya@larkspur.example</T>
        <T x={670} y={242} size={28} weight={800}>Next steps for phase one</T>
        <T x={670} y={296} size={24} opacity={0.75}>Thanks, Priya. As agreed:</T>
        <T x={670} y={336} size={24} opacity={0.75}>· $120,000 for phase one</T>
        <T x={670} y={376} size={24} opacity={0.75}>· sign-off by 14 March</T>
        <T x={670} y={416} size={24} opacity={0.75}>· next call on 11 March</T>
      </A>
      <Bubble x={110} y={150} w={340} h={110} lines={["Looks right."]} tailX={330} d={0.9} />
      <Person look={MAYA} mood="happy" pose="press" x={430} y={760} />
      <Desk x={430} y={700} />
      <A k="press" d={1.6}>
        <rect x="606" y="640" width="196" height="58" rx="16" fill={INK} />
        <T x={728} y={680} size={30} anchor="middle" fill={CREAM} weight={800}>Send</T>
      </A>
      <circle cx="645" cy="690" r="23" fill={MAYA.skin} {...ink} />
      <A k="mail" d={1.9}>
        <g transform="translate(640 600)">
          <rect x="-55" y="-36" width="110" height="72" rx="6" fill={CREAM} {...ink} strokeWidth={5} />
          <path d="M-55-36L0 8L55-36" fill="none" {...ink} strokeWidth={5} />
        </g>
      </A>
      <rect x="1428" y="640" width="16" height="140" fill="#5b574f" {...ink} strokeWidth={4} />
      <path d="M1376 560Q1376 520 1416 520H1456Q1496 520 1496 560V650H1376Z" fill="#4a6fa5" {...ink} />
      <A k="pop" d={3} o="bl"><path d="M1496 600V540H1530V560H1506" fill={RED} {...ink} strokeWidth={4} /></A>
      <T x={1436} y={612} size={24} anchor="middle" fill={CREAM} weight={800}>Priya</T>
      <A k="rise" d={3.2}><T x={960} y={560} size={34} anchor="middle" weight={800}>Drafted by SalesPilot. Sent by Maya.</T></A>
    </Frame>
  );
}

export function SceneApproval() {
  return (
    <Frame>
      <Office />
      <rect x="700" y="80" width="800" height="530" rx="26" fill={INK} stroke="#3a3732" strokeWidth="8" />
      <T x={740} y={142} size={28} fill={SUN} weight={800}>CRM update · waiting for approval</T>
      {[["Budget", "$120,000", "“Budget is $120,000.”", 214], ["Close date", "14 Mar", "“sign-off by 14 March”", 296]].map(([label, value, quote, y]) => (
        <A key={label as string} k="rise" d={0.3}>
          <T x={740} y={y as number} size={32} fill={CREAM}>{label}</T>
          <T x={1460} y={y as number} size={32} fill={CREAM} anchor="end"><tspan opacity="0.45">empty → </tspan>{value}</T>
          <T x={740} y={(y as number) + 30} size={20} fill={CREAM} opacity={0.5} weight={600}>{quote}</T>
        </A>
      ))}
      <T x={740} y={396} size={22} fill={CREAM} opacity={0.6} weight={700}>One-time code</T>
      {"482913".split("").map((n, i) => (
        <g key={i}>
          <rect x={740 + i * 72} y="412" width="58" height="72" rx="10" fill="none" stroke={CREAM} strokeOpacity="0.5" strokeWidth="4" />
          <A k="pop" d={1.6 + i * 0.18}><T x={769 + i * 72} y={462} size={42} fill={SUN} anchor="middle" font={MONO}>{n}</T></A>
        </g>
      ))}
      <A k="press" d={3}>
        <rect x="1200" y="412" width="260" height="72" rx="16" fill={GREEN} />
        <T x={1330} y={460} size={32} fill="#fff" anchor="middle" weight={800}>Approve</T>
      </A>
      <A k="rise" d={4}>
        <rect x="740" y="514" width="720" height="60" rx="14" fill="#2b2925" />
        <path d="M766 544l9 9l17-18" fill="none" stroke="#7be0a4" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <T x={806} y={553} size={26} fill="#7be0a4" weight={800}>Written to the CRM · read back · audited</T>
      </A>
      <A k="stamp" d={3.4}>
        <g transform="translate(1080 300)">
          <rect x="-220" y="-64" width="440" height="128" rx="18" fill={CREAM} stroke={GREEN} strokeWidth="10" />
          <T x={0} y={26} size={72} anchor="middle" fill={GREEN} font={DISPLAY} weight={700} spacing="0.06em">APPROVED</T>
        </g>
      </A>
      <Bubble x={90} y={160} w={380} h={110} lines={["Matches the quote."]} tailX={320} d={1} />
      <Person look={DEV} mood="calm" pose="press" x={380} y={770} />
      <Desk x={380} y={710} />
      <g transform="translate(540 652)">
        <rect width="150" height="54" rx="10" fill="#5b574f" {...ink} strokeWidth={4} />
        {Array.from({ length: 8 }, (_, i) => <rect key={i} x={14 + (i % 4) * 32} y={10 + Math.floor(i / 4) * 20} width="24" height="14" rx="3" fill={CREAM} opacity="0.8" />)}
      </g>
      <circle cx="595" cy="700" r="23" fill={DEV.skin} {...ink} />
    </Frame>
  );
}

export function SceneOnTime() {
  const colours = [SUN, RED, SKY, MINT, ORANGE, GREEN];
  return (
    <Frame>
      <Office />
      <Calendar x={110} y={110} header={INK} highlight={11}>
        <A k="rise" d={0.5}><T x={210} y={414} size={22} anchor="middle" weight={800}>Tue 11 · next meeting</T></A>
      </Calendar>
      <g transform="translate(470 640) rotate(-4)">
        <A k="drop" d={0.7}>
          <rect x="-150" y="-80" width="300" height="160" fill={SUN} {...ink} />
          <circle cx="0" cy="-70" r="12" fill={RED} {...ink} strokeWidth={4} />
          <T x={0} y={-14} size={20} anchor="middle" opacity={0.6} weight={800} spacing="0.12em">ON THE AGENDA</T>
          <T x={0} y={24} size={30} anchor="middle">Budget sign-off</T>
          <T x={0} y={60} size={30} anchor="middle">due 14 March</T>
        </A>
      </g>
      <Board x={860} y={90} flipAt={1.4} />
      <Person look={MAYA} mood="happy" pose="cheer" x={1180} y={790} />
      <Desk x={1180} y={730} w={600} />
      {Array.from({ length: 26 }, (_, i) => (
        <A key={i} k="confetti" d={2 + (i % 7) * 0.22} style={{ "--dx": `${(i % 2 ? 1 : -1) * (30 + (i * 13) % 70)}px` } as CSSProperties}>
          <rect x={560 + ((i * 397) % 1040)} y={-30} width="16" height="28" rx="3" fill={colours[i % colours.length]} stroke={INK} strokeWidth="2" />
        </A>
      ))}
    </Frame>
  );
}

export function SceneLanding() {
  return (
    <Frame bg={SKY}>
      <defs>
        <linearGradient id="flight-dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={SKY} /><stop offset="1" stopColor="#ffe9a8" /></linearGradient>
      </defs>
      <rect width="1600" height="900" fill="url(#flight-dusk)" />
      <circle cx="800" cy="720" r="260" fill={SUN} opacity="0.85" />
      <Cloud x={220} y={330} />
      <Cloud x={1400} y={300} scale={0.9} />
      <rect y="720" width="1600" height="180" fill="#5b574f" />
      <path d="M0 720H1600" {...ink} />
      {Array.from({ length: 8 }, (_, i) => <rect key={i} x={40 + i * 200} y="800" width="110" height="14" rx="4" fill={CREAM} />)}
      <g transform={at(830, 618, 0.8)}><A k="land"><Plane /></A></g>
      <A k="rise" d={1.8}>
        <T x={800} y={150} size={80} anchor="middle" font={DISPLAY} weight={600}>Walk in prepared.</T>
        <T x={800} y={248} size={80} anchor="middle" font={DISPLAY} weight={600} fill={ORANGE}>Walk out with proof.</T>
      </A>
    </Frame>
  );
}

export const CARTOON = [SceneCity, SceneBusywork, SceneMissed, SceneRescue, SceneBrief, SceneDebrief, SceneFollowUp, SceneApproval, SceneOnTime, SceneLanding];
