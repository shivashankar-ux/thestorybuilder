import React from "react";

/* ============================================================
   CLIENT WALL: the brands we have shot and edited for.
   The number in the heading is the count of names below, so it
   always matches what is shown. Names only: no phone numbers,
   prices or other client details.
   ============================================================ */

export const WORKED_WITH = [
  "Icons Gym",
  "Veto Power Fitness Hub",
  "Veto Power Café",
  "Andromeda",
  "Kebabian Restaurant",
  "Sahara Cafe",
  "Kinnerasani",
  "Modest Forever",
  "Off Beat",
  "OG Motto",
  "Perfect Realtors",
  "Emcee Daya",
  "Farhaan",
  "Neem Tree Farms",
  "Vision Rainbow",
  "Madhura Yoga",
];

const DOTS = ["#FF4D1A", "#2B47FC", "#FFE27A", "#CFF26A", "#E7E3F8", "#FFE7DB"];
const DOT_INK = ["#FFFFFF", "#FFFFFF", "#111111", "#111111", "#111111", "#111111"];

export default function ClientWall({ isMobile = false }) {
  return (
    <section
      id="clients"
      style={{
        maxWidth: 1120,
        margin: "0 auto",
        padding: isMobile ? "8px 16px 32px" : "12px 24px 52px",
        boxSizing: "border-box",
        textAlign: "center",
      }}
    >
      <div
        style={{
          fontSize: isMobile ? 10.5 : 12,
          fontWeight: 800,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: "#FF4D1A",
          marginBottom: 10,
        }}
      >
        ✦ Brands we've worked with
      </div>
      <h2
        style={{
          margin: "0 auto 10px",
          fontSize: isMobile ? "clamp(26px, 7vw, 34px)" : "clamp(34px, 3.8vw, 50px)",
          fontWeight: 700,
          lineHeight: 1.08,
          letterSpacing: "-0.035em",
          color: "#0F2E36",
          maxWidth: 760,
        }}
      >
        <span style={{ color: "#FF4D1A", fontWeight: 800 }}>{WORKED_WITH.length} brands</span> trust us
        with their videos
      </h2>
      <p
        style={{
          margin: "0 auto",
          maxWidth: 560,
          fontSize: isMobile ? 13.5 : 15.5,
          lineHeight: 1.5,
          fontWeight: 500,
          color: "rgba(17, 17, 17, 0.65)",
        }}
      >
        Gyms, cafés, restaurants, real estate, schools, wellness and more.
      </p>

      {/* One strip moving to the right in a loop: two copies side by side,
          sliding from -50% to 0 so the join never shows. Pauses on hover. */}
      <style>{`
        @keyframes clientWallRight {
          from { transform: translate3d(-50%, 0, 0); }
          to { transform: translate3d(0, 0, 0); }
        }
        .client-wall-track {
          display: flex;
          width: max-content;
          animation: clientWallRight ${isMobile ? 28 : 38}s linear infinite;
          will-change: transform;
        }
        .client-wall-strip:hover .client-wall-track { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) {
          .client-wall-track { animation-duration: 120s; }
        }
      `}</style>
      <div
        className="client-wall-strip"
        style={{
          marginTop: isMobile ? 22 : 30,
          overflow: "hidden",
          width: "100%",
          maskImage: "linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent)",
          WebkitMaskImage: "linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent)",
        }}
      >
        <div className="client-wall-track">
          {[0, 1].map((copy) => (
            <ul
              key={copy}
              aria-hidden={copy === 1 ? "true" : undefined}
              style={{
                listStyle: "none",
                padding: isMobile ? "4px 8px 4px 0" : "6px 12px 6px 0",
                margin: 0,
                display: "flex",
                gap: isMobile ? 8 : 12,
                flexShrink: 0,
              }}
            >
              {WORKED_WITH.map((name, i) => (
                <li
                  key={name}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: isMobile ? 8 : 10,
                    padding: isMobile ? "6px 14px 6px 6px" : "8px 18px 8px 8px",
                    borderRadius: 999,
                    background: "rgba(255, 255, 255, 0.85)",
                    border: "1px solid rgba(17, 17, 17, 0.08)",
                    boxShadow: "0 4px 12px rgba(17, 17, 17, 0.04)",
                    fontSize: isMobile ? 13 : 15,
                    fontWeight: 700,
                    color: "#111111",
                    whiteSpace: "nowrap",
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: isMobile ? 26 : 32,
                      height: isMobile ? 26 : 32,
                      borderRadius: 999,
                      background: DOTS[i % DOTS.length],
                      color: DOT_INK[i % DOTS.length],
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: isMobile ? 12 : 14,
                      fontWeight: 800,
                    }}
                  >
                    {name.charAt(0)}
                  </span>
                  {name}
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </section>
  );
}
