import React, { useState, useEffect, useRef, useCallback } from "react";

/* ============================================================
   REEL STRIP — one moving row of separate reels
   The row drifts slowly on its own. Tap any reel to play it
   right there with sound; the row stops while it plays and
   while someone hovers, swipes or uses the arrows.
   Only the playing reel loads its video; the rest are covers.
   ============================================================ */

const SPEED = 38; // pixels per second
const RESUME_AFTER = 2500; // ms after a swipe or arrow tap

export default function ReelStrip({ reels = [], isMobile = false }) {
  const trackRef = useRef(null);
  const posRef = useRef(0);
  const hoverRef = useRef(false);
  const pausedUntilRef = useRef(0);
  const inViewRef = useRef(true);
  const playingRef = useRef(null);
  const [playing, setPlaying] = useState(null); // index in the doubled list

  const cardW = isMobile ? 168 : 232;
  const gap = isMobile ? 12 : 18;
  const items = reels.length > 1 ? [...reels, ...reels] : reels;

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  // Drift loop
  useEffect(() => {
    const el = trackRef.current;
    if (!el || reels.length < 2) return;
    let raf;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(now - last, 64) / 1000;
      last = now;
      const half = el.scrollWidth / 2;
      const moving =
        inViewRef.current &&
        !hoverRef.current &&
        playingRef.current === null &&
        now > pausedUntilRef.current;
      if (moving && half > 0) {
        posRef.current += SPEED * dt;
        if (posRef.current >= half) posRef.current -= half;
        el.scrollLeft = posRef.current;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reels.length]);

  // Pause when the strip is off screen
  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => {
        inViewRef.current = entry.isIntersecting;
      },
      { threshold: 0.1 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Keep our position in step with swipes and arrow scrolls, and loop at the ends
  const onScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const half = el.scrollWidth / 2;
    if (Math.abs(el.scrollLeft - posRef.current) > 2) {
      posRef.current = el.scrollLeft;
    }
    if (reels.length > 1 && playingRef.current === null && half > 0) {
      if (el.scrollLeft >= half) {
        el.scrollLeft -= half;
        posRef.current = el.scrollLeft;
      } else if (el.scrollLeft <= 0) {
        el.scrollLeft += half;
        posRef.current = el.scrollLeft;
      }
    }
  }, [reels.length]);

  const holdStill = () => {
    pausedUntilRef.current = performance.now() + RESUME_AFTER;
  };

  const step = (dir) => {
    holdStill();
    trackRef.current?.scrollBy({ left: dir * (cardW + gap) * 2, behavior: "smooth" });
  };

  const play = (i) => {
    setPlaying(i);
    // Bring the tapped reel fully into view
    const el = trackRef.current;
    const card = el?.children[i];
    if (el && card) {
      const left = card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2;
      el.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }
  };

  const stop = () => {
    setPlaying(null);
    holdStill();
  };

  if (!reels.length) return null;

  const arrowStyle = {
    position: "absolute",
    top: "50%",
    transform: "translateY(-50%)",
    zIndex: 3,
    width: 44,
    height: 44,
    borderRadius: "50%",
    border: "none",
    background: "#111111",
    color: "#FFFFFF",
    fontSize: 20,
    cursor: "pointer",
    boxShadow: "0 6px 18px rgba(0,0,0,0.18)",
  };

  return (
    <div style={{ position: "relative", width: "100%" }}>
      {!isMobile && (
        <>
          <button type="button" aria-label="Previous reels" onClick={() => step(-1)} style={{ ...arrowStyle, left: 8 }}>
            ‹
          </button>
          <button type="button" aria-label="Next reels" onClick={() => step(1)} style={{ ...arrowStyle, right: 8 }}>
            ›
          </button>
        </>
      )}

      <div
        ref={trackRef}
        className="reel-strip-track"
        onScroll={onScroll}
        onMouseEnter={() => (hoverRef.current = true)}
        onMouseLeave={() => (hoverRef.current = false)}
        onTouchStart={holdStill}
        onTouchMove={holdStill}
        onWheel={holdStill}
        style={{
          display: "flex",
          gap,
          overflowX: "auto",
          overflowY: "hidden",
          padding: isMobile ? "6px 16px 14px" : "8px 64px 18px",
          scrollbarWidth: "none",
          WebkitOverflowScrolling: "touch",
          WebkitMaskImage: isMobile
            ? "none"
            : "linear-gradient(90deg, transparent 0, #000 56px, #000 calc(100% - 56px), transparent 100%)",
          maskImage: isMobile
            ? "none"
            : "linear-gradient(90deg, transparent 0, #000 56px, #000 calc(100% - 56px), transparent 100%)",
        }}
      >
        {items.map((reel, i) => {
          const isPlaying = playing === i;
          return (
            <div
              key={`${reel.id}-${i}`}
              style={{
                flex: `0 0 ${cardW}px`,
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: cardW,
                  aspectRatio: "9 / 16",
                  borderRadius: isMobile ? 16 : 20,
                  overflow: "hidden",
                  background: "#111111",
                  boxShadow: isPlaying
                    ? "0 0 0 3px #FF4D1A, 0 14px 34px rgba(0,0,0,0.22)"
                    : "0 10px 26px rgba(0,0,0,0.14)",
                }}
              >
                {isPlaying ? (
                  <>
                    <video
                      src={reel.videoSrc}
                      poster={reel.poster}
                      autoPlay
                      controls
                      playsInline
                      preload="auto"
                      onEnded={stop}
                      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                    />
                    <button
                      type="button"
                      aria-label="Close reel"
                      onClick={stop}
                      style={{
                        position: "absolute",
                        top: 8,
                        right: 8,
                        width: 32,
                        height: 32,
                        borderRadius: "50%",
                        border: "none",
                        background: "rgba(0,0,0,0.6)",
                        color: "#FFFFFF",
                        fontSize: 16,
                        cursor: "pointer",
                      }}
                    >
                      ✕
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={`Play ${reel.name}`}
                    onClick={() => play(i)}
                    style={{
                      all: "unset",
                      position: "absolute",
                      inset: 0,
                      cursor: "pointer",
                    }}
                  >
                    {reel.poster ? (
                      <img
                        src={reel.poster}
                        alt={reel.name}
                        loading="lazy"
                        draggable={false}
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    ) : (
                      <video
                        src={`${reel.videoSrc}#t=0.5`}
                        muted
                        playsInline
                        preload="metadata"
                        style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                      />
                    )}
                    <span
                      style={{
                        position: "absolute",
                        inset: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        background: "linear-gradient(180deg, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%)",
                      }}
                    >
                      <span
                        style={{
                          width: isMobile ? 48 : 58,
                          height: isMobile ? 48 : 58,
                          borderRadius: "50%",
                          background: "rgba(255,77,26,0.92)",
                          color: "#FFFFFF",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: isMobile ? 18 : 22,
                          paddingLeft: 4,
                          boxSizing: "border-box",
                          boxShadow: "0 6px 18px rgba(0,0,0,0.3)",
                        }}
                      >
                        ▶
                      </span>
                    </span>
                  </button>
                )}
              </div>
              <div style={{ padding: "0 2px" }}>
                <div
                  style={{
                    fontSize: isMobile ? 13 : 14,
                    fontWeight: 700,
                    color: "#111111",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {reel.client || reel.name}
                </div>
                {reel.tag && (
                  <div style={{ fontSize: 12, color: "rgba(17,17,17,0.6)", fontWeight: 500 }}>{reel.tag}</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <style>{`.reel-strip-track::-webkit-scrollbar{display:none}`}</style>
    </div>
  );
}
