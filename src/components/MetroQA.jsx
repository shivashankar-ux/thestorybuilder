import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import "./MetroQA.css";

/*
  Project Metro: thestorybuilder.in/qa
  People share a problem they faced on the metro and what would fix it.
  Only a first name or nickname is asked for. Sent through /api/contact
  (type "metro_thought") to the Project Metro Google Sheet.
*/

const STATIONS = [
  { key: "you", label: "You" },
  { key: "problem", label: "Your thought" },
  { key: "idea", label: "The fix" },
  { key: "board", label: "Board" },
];

const SUGGESTION_PROMPTS = [
  "Show live crowd levels for each coach…",
  "Let me book an auto from the app as I reach my stop…",
  "Remind me to top up before my balance runs out…",
  "Alert me one stop before mine…",
  "Show which exit is closest to where I'm going…",
];

const PROMPTS = [
  "I never know when the next train is actually coming…",
  "Recharging my metro card always takes too long…",
  "Finding an auto or bike from the station is a struggle…",
  "I miss my stop when I'm not paying attention…",
  "Planning a trip with a line change is confusing…",
];

const SENT_KEY = "tsb_metro_sent";
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const fingerprint = (f) => [norm(f.name), norm(f.problem), norm(f.idea)].join("|");

function readSent() {
  try { return JSON.parse(localStorage.getItem(SENT_KEY) || "[]"); } catch { return []; }
}
function rememberSent(fp) {
  try { localStorage.setItem(SENT_KEY, JSON.stringify([...readSent(), fp].slice(-50))); } catch { /* private mode */ }
}

const EMPTY = { name: "", kind: "Problem", problem: "", idea: "", honeypot: "" };

export default function MetroQA() {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("idle"); // idle | sending | done | duplicate
  const [ref, setRef] = useState("");
  const [promptIdx, setPromptIdx] = useState(0);
  const firstField = useRef(null);

  const set = (k) => (e) => { setError(""); setForm((f) => ({ ...f, [k]: typeof e === "string" ? e : e.target.value })); };

  useEffect(() => {
    const t = setInterval(() => setPromptIdx((i) => (i + 1) % PROMPTS.length), 3200);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => firstField.current && firstField.current.focus({ preventScroll: true }), 380);
    return () => clearTimeout(t);
  }, [step, status]);

  const nameOk = norm(form.name).length >= 2;
  const problemOk = form.problem.trim().length >= 10;

  const check = (s) => {
    if (s === 0 && !nameOk) return "Add a first name or nickname, so we can tell thoughts apart.";
    if (s === 1 && !problemOk) return form.kind === "Suggestion" ? "Tell us a little more about your suggestion: a sentence is enough." : "Tell us a little more: a sentence is enough.";
    return "";
  };

  const go = (to) => {
    if (to > step) {
      const msg = check(step);
      if (msg) { setError(msg); return; }
    }
    setError("");
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

  const submit = async () => {
    for (let s = 0; s < 3; s++) {
      const msg = check(s);
      if (msg) { setDir(-1); setStep(s); setError(msg); return; }
    }
    const fp = fingerprint(form);
    if (readSent().includes(fp)) { setStatus("duplicate"); return; }

    setStatus("sending");
    setError("");
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "metro_thought", ...form, topic: form.kind }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      rememberSent(fp);
      if (data.duplicate) { setStatus("duplicate"); return; }
      setRef(data.ref || "");
      setStatus("done");
    } catch (err) {
      setStatus("idle");
      setError(err.message);
    }
  };

  const another = () => {
    setForm((f) => ({ ...EMPTY, name: f.name, kind: f.kind }));
    setStatus("idle");
    setDir(-1);
    setStep(1);
  };

  const onKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey && e.target.tagName !== "TEXTAREA") {
      e.preventDefault();
      step < 3 ? go(step + 1) : submit();
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      step < 3 ? go(step + 1) : submit();
    }
  };

  const progress = status === "done" || status === "duplicate" ? 1 : step / (STATIONS.length - 1);

  const slide = {
    initial: (d) => ({ opacity: 0, x: d * 40 }),
    animate: { opacity: 1, x: 0, transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] } },
    exit: (d) => ({ opacity: 0, x: d * -40, transition: { duration: 0.2 } }),
  };

  return (
    <main className="mq">
      <div className="mq-bg" aria-hidden="true">
        <span className="mq-rail mq-rail--a" />
        <span className="mq-rail mq-rail--b" />
        <span className="mq-rail mq-rail--c" />
      </div>

      <div className="mq-wrap">
        <header className="mq-head">
          <span className="mq-badge"><span className="mq-dot" /> Project Metro · Open line</span>
          <h1>What should our metro<br />app <em>solve for you?</em></h1>
          <p>
            We're building Project Metro, a mobile app for Android and iOS. Tell us a problem you face with the metro, or a suggestion for the app. Takes a minute.
            We only ask for a first name or nickname; no phone, no email.
          </p>
        </header>

        {/* The line map doubles as the progress bar */}
        <nav className="mq-line" aria-label="Steps">
          <div className="mq-track"><motion.div className="mq-fill" animate={{ width: `${progress * 100}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} /></div>
          <motion.div className="mq-train" animate={{ left: `${progress * 100}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} aria-hidden="true">🚇</motion.div>
          {STATIONS.map((s, i) => {
            const state = status === "done" || i < step ? "past" : i === step ? "here" : "next";
            return (
              <button
                key={s.key}
                type="button"
                className={`mq-stop mq-stop--${state}`}
                style={{ left: `${(i / (STATIONS.length - 1)) * 100}%` }}
                onClick={() => status === "idle" && i <= step && go(i)}
                disabled={status !== "idle" || i > step}
                aria-current={i === step ? "step" : undefined}
              >
                <span className="mq-stop-dot" />
                <span className="mq-stop-label">{s.label}</span>
              </button>
            );
          })}
        </nav>

        <section className="mq-card" onKeyDown={onKey}>
          {/* Bots fill this; people never see it */}
          <input className="mq-hp" tabIndex={-1} autoComplete="off" value={form.honeypot} onChange={set("honeypot")} aria-hidden="true" />

          <AnimatePresence mode="wait" custom={dir}>
            {status === "done" || status === "duplicate" ? (
              <motion.div key="done" className="mq-done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.4 }}>
                <div className="mq-ticket">
                  <div className="mq-ticket-top">
                    <span>PROJECT METRO</span>
                    <span>{ref ? `#${ref}` : "✓"}</span>
                  </div>
                  <div className="mq-ticket-body">
                    <div className="mq-ticket-icon">{status === "done" ? "🎉" : "🙌"}</div>
                    <h2>{status === "done" ? `Thank you, ${form.name.trim().split(/\s+/)[0]}!` : "We already have this one"}</h2>
                    <p>
                      {status === "done"
                        ? "Your thought is on board. Every problem shared helps us pick what to solve first."
                        : "You've shared this exact thought before, so we didn't add it twice. Got a different one?"}
                    </p>
                  </div>
                  <div className="mq-ticket-perf" aria-hidden="true" />
                  <div className="mq-ticket-foot">
                    <span>{form.kind === "Suggestion" ? "💡 Suggestion" : "😣 Problem"}</span>
                    <span>Admit one idea</span>
                  </div>
                </div>
                <button type="button" className="mq-btn mq-btn--primary" onClick={another} ref={firstField}>Share another thought →</button>
              </motion.div>
            ) : (
              <motion.div key={step} custom={dir} variants={slide} initial="initial" animate="animate" exit="exit" className="mq-step">
                {step === 0 && (
                  <>
                    <span className="mq-kicker">Station 1 of 4</span>
                    <h2>What should we call you?</h2>
                    <p className="mq-hint">First name or a nickname is perfect. It's only used so we don't count the same thought twice. It's never shown publicly.</p>
                    <label className="mq-field">
                      <span>Name or nickname</span>
                      <input ref={firstField} value={form.name} onChange={set("name")} maxLength={60} placeholder="e.g. Priya, or MetroRider42" autoComplete="nickname" />
                    </label>
                  </>
                )}

                {step === 1 && (
                  <>
                    <span className="mq-kicker">Station 2 of 4</span>
                    <h2>What would you like to share?</h2>
                    <div className="mq-kind" role="radiogroup" aria-label="Problem or suggestion">
                      {[["Problem", "😣", "A problem I face"], ["Suggestion", "💡", "A suggestion for the app"]].map(([k, icon, label]) => (
                        <button key={k} type="button" role="radio" aria-checked={form.kind === k} className={form.kind === k ? "is-on" : ""} onClick={() => set("kind")(k)}>
                          <span aria-hidden="true">{icon}</span>{label}
                        </button>
                      ))}
                    </div>
                    <label className="mq-field">
                      <span>{form.kind === "Suggestion" ? "Your suggestion" : "The problem"}</span>
                      <textarea ref={firstField} value={form.problem} onChange={set("problem")} maxLength={1500} rows={5} placeholder={(form.kind === "Suggestion" ? SUGGESTION_PROMPTS : PROMPTS)[promptIdx]} />
                      <small className={problemOk ? "ok" : ""}>{form.problem.trim().length < 10 ? `${10 - form.problem.trim().length} more characters` : "Got it ✓"}</small>
                    </label>
                  </>
                )}

                {step === 2 && (
                  <>
                    <span className="mq-kicker">Station 3 of 4</span>
                    <h2>{form.kind === "Suggestion" ? "Why would it help?" : "If our app solved this, what would it do?"}</h2>
                    <p className="mq-hint">{form.kind === "Suggestion" ? "Who it helps, when you'd use it, anything that makes it clearer. Skip it if you've said it all." : "A feature, an alert, a button, anything. Wild ideas welcome. Skip it if nothing comes to mind."}</p>
                    <label className="mq-field">
                      <span>{form.kind === "Suggestion" ? "More detail" : "Your idea"} <i>(optional)</i></span>
                      <textarea ref={firstField} value={form.idea} onChange={set("idea")} maxLength={1500} rows={5} placeholder={form.kind === "Suggestion" ? "This would help when…" : "It would be great if…"} />
                    </label>
                  </>
                )}

                {step === 3 && (
                  <>
                    <span className="mq-kicker">Last stop</span>
                    <h2>Ready to board?</h2>
                    <div className="mq-review">
                      <div><span>Name</span><p>{form.name}</p></div>
                                            <div><span>{form.kind}</span><p>{form.problem}</p></div>
                      {form.idea.trim() && <div><span>{form.kind === "Suggestion" ? "More detail" : "Idea"}</span><p>{form.idea}</p></div>}
                    </div>
                    <p className="mq-hint mq-privacy">🔒 We don't record your phone, email or location. Your name is only used to avoid duplicates.</p>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {status !== "done" && status !== "duplicate" && (
            <>
              <AnimatePresence>
                {error && (
                  <motion.p className="mq-error" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{error}</motion.p>
                )}
              </AnimatePresence>
              <div className="mq-actions">
                {step > 0 ? (
                  <button type="button" className="mq-btn mq-btn--ghost" onClick={() => go(step - 1)} disabled={status === "sending"}>← Back</button>
                ) : <span />}
                {step < 3 ? (
                  <button type="button" className="mq-btn mq-btn--primary" onClick={() => go(step + 1)}>
                    {step === 2 && !form.idea.trim() ? "Skip →" : "Next station →"}
                  </button>
                ) : (
                  <button type="button" className="mq-btn mq-btn--primary" onClick={submit} disabled={status === "sending"} ref={firstField}>
                    {status === "sending" ? <><span className="mq-spin" /> Boarding…</> : "Share my thought 🚇"}
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        <p className="mq-foot">Project Metro by The Story Builder · <a href="/privacy-policy">Privacy</a></p>
      </div>
    </main>
  );
}
