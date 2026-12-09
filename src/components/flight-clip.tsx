"use client";

import { Maximize, Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { StartDemoButton } from "./actions";
import { CARTOON } from "./flight-cartoon";
import s from "./flight-clip.module.css";
import { STORY } from "./flight-story";

/**
 * The player for "Flight SP-101", the cartoon opened from the code on the landing page's boarding pass. A made-up B2B
 * consulting firm drowns in research, briefs, call notes, follow-ups and CRM updates, misses a deadline, then boards
 * SalesPilot. It shows only what the product does: the follow-up is sent by a person, and the CRM change waits for a
 * manager's approval.
 *
 * It plays like a video: pause (click the picture, Space or K), step with the arrow keys or the scene buttons, replay.
 * The animations are CSS, so pausing freezes them mid-move; with reduced motion each scene shows its finished picture.
 */

const SCENES = STORY.map((story, i) => ({ ...story, Scene: CARTOON[i]! }));
const TOTAL = Math.round(SCENES.reduce((t, x) => t + x.seconds, 0));

export function FlightClip() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [ended, setEnded] = useState(false);
  const [run, setRun] = useState(0);
  const [canFill, setCanFill] = useState(false);
  const elapsed = useRef(0);
  const bar = useRef<HTMLSpanElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const scene = SCENES[index]!;
  const last = index === SCENES.length - 1;

  // The clock: advances only while playing, and moves the current scene's bar without re-rendering the scene.
  useEffect(() => {
    if (!playing) return;
    let then = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      elapsed.current += now - then;
      then = now;
      const length = SCENES[index]!.seconds * 1000;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, elapsed.current / length)})`;
      if (elapsed.current >= length) {
        if (index < SCENES.length - 1) { elapsed.current = 0; setIndex(index + 1); return; }
        setPlaying(false); setEnded(true); return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, index, run]);

  // Full screen where the browser allows it (most phones but iPhone; there the subtitles below tell the story).
  useEffect(() => setCanFill(Boolean(document.fullscreenEnabled)), []);

  // A hidden tab pauses the cartoon, like a video.
  useEffect(() => {
    const onHide = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  const goTo = useCallback((i: number) => {
    elapsed.current = 0;
    if (bar.current) bar.current.style.transform = "scaleX(0)";
    setIndex(Math.max(0, Math.min(SCENES.length - 1, i)));
    setRun((r) => r + 1);
    setEnded(false);
    setPlaying(true);
  }, []);
  const toggle = useCallback(() => {
    if (ended) { goTo(0); return; }
    setPlaying((p) => !p);
  }, [ended, goTo]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === " " || e.key.toLowerCase() === "k") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); goTo(index + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); goTo(index - 1); }
  };

  const Scene = scene.Scene;
  return (
    <figure className="mx-auto w-full max-w-[64rem]">
      <div
        ref={stage}
        role="region"
        aria-roledescription="cartoon"
        aria-label={`Flight SP-101, scene ${index + 1} of ${SCENES.length}: ${scene.title}. ${playing ? "Playing" : "Paused"}. Space pauses, arrow keys change scene.`}
        tabIndex={0}
        onKeyDown={onKey}
        onClick={toggle}
        data-paused={!playing}
        className={`${s.stage} relative aspect-video w-full cursor-pointer overflow-hidden rounded-[1.4rem] border-2 border-ink bg-[#f6eedb] shadow-[8px_8px_0_#ffd43b] outline-offset-4 select-none`}
      >
        {/* The scene, restarted from its first frame whenever it is entered. */}
        <div key={`${index}-${run}`} className="absolute inset-0"><Scene /></div>

        {/* Scene bar, like a story. */}
        <div className="absolute inset-x-[3%] top-[3%] z-10 flex gap-1" aria-hidden>
          {SCENES.map((_, i) => (
            <span key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-ink/15 sm:h-1">
              {i < index || ended ? <span className="block h-full w-full bg-ink" /> : i === index ? <span ref={bar} className="block h-full w-full origin-left bg-ink" style={{ transform: "scaleX(0)" }} /> : null}
            </span>
          ))}
        </div>

        {!playing && !ended && (
          <span className="absolute top-1/2 left-1/2 z-20 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-ink bg-sun text-ink shadow-[4px_4px_0_var(--ink)] sm:size-20" aria-hidden><Play size={30} /></span>
        )}
      </div>

      {/* Subtitles. */}
      <p aria-live="polite" className="mx-auto mt-4 min-h-[3.5rem] max-w-3xl text-center text-base leading-snug font-semibold sm:text-lg">
        <span className="mb-1 block text-xs font-bold tracking-[0.2em] text-ink-faint uppercase">Scene {index + 1} of {SCENES.length} · {scene.title}</span>
        <span key={`${index}-${run}`} className="rise">{scene.caption}</span>
      </p>

      {(last || ended) && (
        <div className="rise mt-4 flex flex-wrap items-start justify-center gap-3">
          <StartDemoButton className="btn-sun btn-lg">Try it with sample data</StartDemoButton>
          <Link href="/login?tab=signup" className="btn-secondary btn-lg">Get started free</Link>
        </div>
      )}

      {/* Controls. */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn-secondary" onClick={toggle}>
          {ended ? <><RotateCcw size={16} aria-hidden /> Watch again</> : playing ? <><Pause size={16} aria-hidden /> Pause</> : <><Play size={16} aria-hidden /> Play</>}
        </button>
        <button type="button" className="btn-secondary" onClick={() => goTo(0)} aria-label="Start again"><RotateCcw size={16} aria-hidden /></button>
        <button type="button" className="btn-secondary" onClick={() => goTo(index + 1)} disabled={last} aria-label="Next scene"><SkipForward size={16} aria-hidden /></button>
        {canFill && <button type="button" className="btn-secondary" onClick={() => void stage.current?.requestFullscreen().catch(() => undefined)} aria-label="Full screen"><Maximize size={16} aria-hidden /></button>}
        <span className="ml-1 text-xs text-ink-faint">About {TOTAL} seconds · no sound</span>
      </div>
      <nav aria-label="Scenes" className="mt-3 flex flex-wrap justify-center gap-1.5">
        {SCENES.map((x, i) => (
          <button key={x.title} type="button" onClick={() => goTo(i)} aria-current={i === index ? "step" : undefined}
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${i === index ? "border-ink bg-ink text-on-brand" : "border-ink/25 text-ink-soft hover:border-ink"}`}>
            {i + 1}. {x.title}
          </button>
        ))}
      </nav>
    </figure>
  );
}
