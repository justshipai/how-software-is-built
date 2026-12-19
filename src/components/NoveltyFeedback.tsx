"use client";

import { useState } from "react";

export function NoveltyFeedback({ practiceId }: { practiceId: string }) {
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(rating: "new_to_me" | "heard_learned_more" | "already_knew") {
    setBusy(true);
    try {
      await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ practiceId, noveltyRating: rating }),
      });
      setSubmitted(rating);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hs-sheet hs-sheet-pad">
      <h3
        style={{
          margin: "0 0 6px",
          fontSize: "0.95rem",
          color: "var(--hs-navy)",
        }}
      >
        Was this practice new to you?
      </h3>
      {submitted ? (
        <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--hs-teal)" }}>
          Thank you — your response helps calibrate discovery novelty.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "10px" }}>
          <button
            type="button"
            disabled={busy}
            className="hs-btn-secondary"
            onClick={() => submit("new_to_me")}
          >
            Yes, I hadn&apos;t encountered it before
          </button>
          <button
            type="button"
            disabled={busy}
            className="hs-btn-secondary"
            onClick={() => submit("heard_learned_more")}
          >
            I&apos;d heard of it, but learned something new
          </button>
          <button
            type="button"
            disabled={busy}
            className="hs-btn-secondary"
            onClick={() => submit("already_knew")}
          >
            I already knew about it
          </button>
        </div>
      )}
    </div>
  );
}
