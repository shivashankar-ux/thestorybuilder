import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  motion,
  AnimatePresence,
  LayoutGroup,
  MotionConfig,
  useReducedMotion,
  useInView,
} from "motion/react";

/* ============================================================
   REEL STRIP: one moving row of separate reels (Motion 15)
   · Edge-to-edge row that drifts slowly; stops on hover, swipe,
     arrow tap, or while a reel is open, and when off screen.
   · Desktop: hovering a reel plays a silent preview in place.
   · Tapping a reel grows it (shared layout) into a big player
     with sound, prev/next, keyboard arrows and Esc.
   · Only previews and the open reel load video; the rest are covers.
   ============================================================ */

const SPEED = 34; // pixels per second
const RESUME_AFTER = 2500; // ms after a swipe or arrow tap
// Curved row: the middle card faces you, cards toward the edges turn inward
const CURVE = {
  desk: { angle: 24, depth: 70, perspective: 1300 },
  mob: { angle: 18, depth: 30, perspective: 900 },
};
const spring = { type: "spring", stiffness: 260, damping: 30, mass: 0.9 };

export default function ReelStrip({ reels = [], isMobile = false }) {
  const reduceMotion = useReducedMotion();
  const trackRef = useRef(null);
  const posRef = useRef(0);
  const hoverRef = useRef(false);
  const pausedUntilRef = useRef(0);
  const inViewRef = useRef(true);
  const openRef = useRef(null);
  const [open, setOpen] = useState(null); // card it opened from (index in the doubled list)
  const [shown, setShown] = useState(null); // reel playing in the player
  const [hovered, setHovered] = useState(null);

  const n = reels.length;
  const items = n > 1 ? [...reels, ...reels] : reels;
  const cardW = isMobile ? 172 : 320;
  const gap = isMobile ? 12 : 22;

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  // Bend each card by how far it sits from the middle of the row
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const { angle, depth, perspective } = isMobile ? CURVE.mob : CURVE.desk;
    let raf;
    let lastLeft = -1;
    let lastWidth = -1;
    const bend = () => {
      const left = el.scrollLeft;
      const width = el.clientWidth;
      if (left !== lastLeft || width !== lastWidth) {
        lastLeft = left;
        lastWidth = width;
        const mid = width / 2;
        for (const card of el.children) {
          const face = card.firstElementChild;
          if (!face) continue;
          const off =
            (card.offsetLeft + card.offsetWidth / 2 - left - mid) / mid;
          if (Math.abs(off) > 1.8) continue; // far off screen
          const t = Math.max(-1.3, Math.min(1.3, off));
          face.style.transform = `perspective(${perspective}px) translateZ(${(Math.abs(t) * depth).toFixed(1)}px) rotateY(${(-t * angle).toFixed(2)}deg)`;
        }
      }
      raf = requestAnimationFrame(bend);
    };
    raf = requestAnimationFrame(bend);
    return () => cancelAnimationFrame(raf);
  }, [isMobile, n]);

  // Drift loop
  useEffect(() => {
    const el = trackRef.current;
    if (!el || n < 2 || reduceMotion) return;
    let raf;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(now - last, 64) / 1000;
      last = now;
      const half = el.scrollWidth / 2;
      const moving =
        inViewRef.current &&
        !hoverRef.current &&
        openRef.current === null &&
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
  }, [n, reduceMotion]);

  // Pause when off screen
  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => (inViewRef.current = e.isIntersecting),
      {
        threshold: 0.1,
      },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Follow swipes and arrow scrolls, and loop at the ends
  const onScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    if (Math.abs(el.scrollLeft - posRef.current) > 2)
      posRef.current = el.scrollLeft;
    const half = el.scrollWidth / 2;
    if (n > 1 && openRef.current === null && half > 0) {
      if (el.scrollLeft >= half) {
        el.scrollLeft -= half;
        posRef.current = el.scrollLeft;
      } else if (el.scrollLeft <= 0) {
        el.scrollLeft += half;
        posRef.current = el.scrollLeft;
      }
    }
  }, [n]);

  const holdStill = () => {
    pausedUntilRef.current = performance.now() + RESUME_AFTER;
  };

  const step = (dir) => {
    holdStill();
    trackRef.current?.scrollBy({
      left: dir * (cardW + gap) * 2,
      behavior: "smooth",
    });
  };

  const openAt = (i) => {
    setOpen(i);
    setShown(i % n);
  };

  const close = useCallback(() => {
    setOpen(null);
    setShown(null);
    holdStill();
  }, []);

  // Move between reels in the open player, staying in the same copy of the list
  const dirRef = useRef(1);
  const go = useCallback(
    (dir) => {
      dirRef.current = dir;
      setShown((cur) => (cur === null ? cur : (cur + dir + n) % n));
    },
    [n],
  );

  // Keyboard + scroll lock while the player is open
  useEffect(() => {
    if (open === null) return;
    const onKey = (e) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close, go]);

  if (!n) return null;

  const current = open !== null && shown !== null ? reels[shown] : null;

  return (
    <MotionConfig reducedMotion="user" transition={spring}>
      <LayoutGroup>
        <div
          style={{
            position: "relative",
            width: isMobile ? "100%" : "100vw",
            marginLeft: isMobile ? 0 : "calc(50% - 50vw)",
          }}
        >
          <motion.div
            ref={trackRef}
            layoutScroll
            className="reel-strip-track"
            onScroll={onScroll}
            onMouseEnter={() => (hoverRef.current = true)}
            onMouseLeave={() => {
              hoverRef.current = false;
              setHovered(null);
            }}
            onTouchStart={holdStill}
            onTouchMove={holdStill}
            onWheel={holdStill}
            style={{
              position: "relative",
              display: "flex",
              gap,
              overflowX: "auto",
              overflowY: "hidden",
              padding: isMobile ? "24px 16px 28px" : "56px 3vw 60px",
              scrollbarWidth: "none",
              WebkitOverflowScrolling: "touch",
            }}
          >
            {items.map((reel, i) => (
              <ReelCard
                key={`${reel.id}-${i}`}
                reel={reel}
                index={i}
                cardW={cardW}
                isMobile={isMobile}
                isOpen={open === i}
                isHovered={hovered === i}
                onHover={setHovered}
                onOpen={() => openAt(i)}
              />
            ))}
          </motion.div>
          {!isMobile && (
            <>
              <ArrowButton side="left" onClick={() => step(-1)} />
              <ArrowButton side="right" onClick={() => step(1)} />
            </>
          )}
        </div>

        {typeof document !== "undefined" &&
          createPortal(
            <AnimatePresence>
              {current && (
                <Theatre
                  key="theatre"
                  reel={current}
                  layoutId={`reel-${open}`}
                  dir={dirRef.current}
                  isMobile={isMobile}
                  onClose={close}
                  onPrev={() => go(-1)}
                  onNext={() => go(1)}
                />
              )}
            </AnimatePresence>,
            document.body,
          )}
      </LayoutGroup>
      <style>{`.reel-strip-track::-webkit-scrollbar{display:none}`}</style>
    </MotionConfig>
  );
}

function ReelCard({
  reel,
  index,
  cardW,
  isMobile,
  isOpen,
  isHovered,
  onHover,
  onOpen,
}) {
  const r = isMobile ? 18 : 26;
  return (
    <motion.div
      initial={{ opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -60px 0px" }}
      transition={{ ...spring, delay: Math.min(index, 6) * 0.06 }}
      style={{
        flex: `0 0 ${cardW}px`,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      {/* Placeholder keeps the row steady while the reel is open in the player */}
      <div
        style={{
          position: "relative",
          width: cardW,
          aspectRatio: "9 / 16",
          willChange: "transform",
        }}
      >
        {!isOpen && (
          <motion.button
            type="button"
            layoutId={`reel-${index}`}
            aria-label={`Watch ${reel.name}`}
            onClick={onOpen}
            onHoverStart={() => !isMobile && onHover(index)}
            onHoverEnd={() => !isMobile && onHover(null)}
            whileHover={isMobile ? undefined : { y: -12, scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            style={{
              position: "absolute",
              inset: 0,
              padding: 0,
              border: "none",
              cursor: "pointer",
              overflow: "hidden",
              borderRadius: r,
              background: "#111111",
              boxShadow: isHovered
                ? "0 28px 60px rgba(17,17,17,0.32)"
                : "0 14px 34px rgba(17,17,17,0.16)",
              transition: "box-shadow 0.3s ease",
            }}
          >
            <Cover reel={reel} />
            <LoopPreview reel={reel} />
          </motion.button>
        )}
      </div>
    </motion.div>
  );
}

// Plays the reel silently on loop while its card is on screen; stops and
// lets go of the video when it scrolls away, so only a few play at once.
function LoopPreview({ reel }) {
  const ref = useRef(null);
  const visible = useInView(ref, { margin: "0px 120px 0px 120px" });
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false); // cover stays until real frames play
  useEffect(() => {
    if (visible) setLoaded(true);
  }, [visible]);
  useEffect(() => {
    const v = ref.current?.querySelector("video");
    if (!v) return;
    if (visible) v.play().catch(() => {});
    else v.pause();
  }, [visible, loaded]);
  return (
    <span ref={ref} style={fill}>
      {loaded && (
        <motion.video
          src={reel.videoSrc}
          muted
          autoPlay
          loop
          playsInline
          preload="auto"
          onTimeUpdate={(e) => {
            if (!ready && e.currentTarget.currentTime > 0.4) setReady(true);
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: ready ? 1 : 0 }}
          transition={{ duration: 0.5 }}
          style={fill}
        />
      )}
    </span>
  );
}

function Cover({ reel }) {
  return reel.poster ? (
    <img
      src={reel.poster}
      alt={reel.name}
      loading="lazy"
      draggable={false}
      style={fill}
    />
  ) : (
    <video
      src={`${reel.videoSrc}#t=0.5`}
      muted
      playsInline
      preload="metadata"
      style={fill}
    />
  );
}

function Theatre({ reel, layoutId, dir, isMobile, onClose, onPrev, onNext }) {
  const arrow = isMobile ? 44 : 64;
  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={reel.name}
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: isMobile ? 0 : 48,
        background: "rgba(10,10,12,0.92)",
        overflow: "hidden",
      }}
    >
      {!isMobile && (
        <RoundButton label="Previous reel" onClick={onPrev} size={arrow} solid>
          ‹
        </RoundButton>
      )}

      <motion.div
        layoutId={layoutId}
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "relative",
          height: isMobile ? "100dvh" : "90vh",
          maxWidth: "100vw",
          aspectRatio: "9 / 16",
          borderRadius: isMobile ? 0 : 28,
          overflow: "hidden",
          background: "#000000",
          boxShadow: "0 40px 120px rgba(0,0,0,0.6)",
          flexShrink: 0,
        }}
      >
        <AnimatePresence initial={false} custom={dir} mode="popLayout">
          <motion.video
            key={reel.videoSrc}
            custom={dir}
            variants={slide}
            initial="enter"
            animate="center"
            exit="leave"
            src={reel.videoSrc}
            poster={reel.poster}
            autoPlay
            controls
            playsInline
            preload="auto"
            onEnded={onNext}
            style={{ ...fill, objectFit: "contain", background: "#000000" }}
          />
        </AnimatePresence>
        {isMobile && (
          <>
            <RoundButton
              label="Previous reel"
              onClick={onPrev}
              size={arrow}
              solid
              style={{
                top: "calc(50% - 22px)",
                left: 10,
                position: "absolute",
              }}
            >
              ‹
            </RoundButton>
            <RoundButton
              label="Next reel"
              onClick={onNext}
              size={arrow}
              solid
              style={{
                top: "calc(50% - 22px)",
                right: 10,
                position: "absolute",
              }}
            >
              ›
            </RoundButton>
          </>
        )}
      </motion.div>

      {!isMobile && (
        <RoundButton label="Next reel" onClick={onNext} size={arrow} solid>
          ›
        </RoundButton>
      )}

      <RoundButton
        label="Close reel"
        onClick={onClose}
        size={isMobile ? 40 : 52}
        style={{
          position: "absolute",
          top: isMobile ? 14 : 28,
          right: isMobile ? 14 : 32,
        }}
      >
        ✕
      </RoundButton>
    </motion.div>
  );
}

const slide = {
  enter: (d) => ({ x: d > 0 ? "100%" : "-100%", opacity: 0.4 }),
  center: { x: 0, opacity: 1 },
  leave: (d) => ({ x: d > 0 ? "-100%" : "100%", opacity: 0.4 }),
};

function ArrowButton({ side, onClick }) {
  return (
    <motion.button
      type="button"
      aria-label={side === "left" ? "Previous reels" : "Next reels"}
      onClick={onClick}
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.92 }}
      style={{
        position: "absolute",
        top: "calc(50% - 6px)",
        [side]: "max(16px, 3vw)",
        translateY: "-50%",
        zIndex: 20,
        width: 58,
        height: 58,
        borderRadius: "50%",
        border: "none",
        background: "#FFFFFF",
        color: "#111111",
        fontSize: 28,
        fontWeight: 700,
        cursor: "pointer",
        boxShadow: "0 10px 28px rgba(0,0,0,0.25)",
      }}
    >
      {side === "left" ? "‹" : "›"}
    </motion.button>
  );
}

function RoundButton({ label, onClick, style, size = 42, solid, children }) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      whileHover={{ scale: 1.08 }}
      whileTap={{ scale: 0.9 }}
      style={{
        zIndex: 2,
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: "50%",
        border: "none",
        background: solid ? "#FFFFFF" : "rgba(255,255,255,0.16)",
        backdropFilter: solid ? undefined : "blur(10px)",
        WebkitBackdropFilter: solid ? undefined : "blur(10px)",
        color: solid ? "#111111" : "#FFFFFF",
        fontSize: size * 0.45,
        fontWeight: 700,
        lineHeight: 1,
        cursor: "pointer",
        ...style,
      }}
    >
      {children}
    </motion.button>
  );
}

const fill = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
  display: "block",
};
