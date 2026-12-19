"use client";

import { useState, type FormEvent } from "react";

export default function SubmitPracticePage() {
  const [activityDescription, setActivityDescription] = useState("");
  const [howPerformed, setHowPerformed] = useState("");
  const [toolsRaw, setToolsRaw] = useState("");
  const [hasTried, setHasTried] = useState(true);
  const [supportingUrl, setSupportingUrl] = useState("");
  const [contributorRole, setContributorRole] = useState("");
  const [contributorOrganisation, setContributorOrganisation] = useState("");
  const [status, setStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/contributions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activityDescription,
          howPerformed,
          toolsUsed: toolsRaw
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          hasTried,
          supportingUrl: supportingUrl.trim(),
          contributorRole: contributorRole.trim() || undefined,
          contributorOrganisation: contributorOrganisation.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setStatus({ type: "err", text: json.error || "Please check your submission fields." });
      } else {
        setStatus({ type: "ok", text: json.message });
        setActivityDescription("");
        setHowPerformed("");
        setToolsRaw("");
        setSupportingUrl("");
      }
    } catch {
      setStatus({ type: "err", text: "Network error submitting contribution." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hs-container" style={{ maxWidth: "720px" }}>
      <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
        Submit a practice or share an example
      </h1>
      <p className="hs-hero-sub">
        Describe a specific, repeatable workflow you or your team use to build
        software. Submissions enter the same evidence classification and
        editorial review pipeline as public sources.
      </p>

      <form onSubmit={onSubmit} className="hs-sheet hs-sheet-pad" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        <div>
          <label htmlFor="activity" style={{ display: "block", fontWeight: 600, fontSize: "0.9rem", marginBottom: "6px" }}>
            What is the specific activity? *
          </label>
          <input
            id="activity"
            required
            minLength={15}
            className="hs-search-input"
            style={{ width: "100%" }}
            placeholder="e.g. Generating regression tests automatically from production bug reports"
            value={activityDescription}
            onChange={(e) => setActivityDescription(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="how" style={{ display: "block", fontWeight: 600, fontSize: "0.9rem", marginBottom: "6px" }}>
            How do you perform it? *
          </label>
          <textarea
            id="how"
            required
            minLength={20}
            rows={5}
            className="hs-search-input"
            style={{ width: "100%", height: "auto", padding: "10px 14px" }}
            placeholder="Describe the inputs, steps, outputs, and any limitations or outcomes you observed..."
            value={howPerformed}
            onChange={(e) => setHowPerformed(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="tools" style={{ display: "block", fontWeight: 600, fontSize: "0.9rem", marginBottom: "6px" }}>
            Tools used (comma-separated, optional)
          </label>
          <input
            id="tools"
            className="hs-search-input"
            style={{ width: "100%" }}
            placeholder="e.g. Git, Playwright, Linear"
            value={toolsRaw}
            onChange={(e) => setToolsRaw(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="url" style={{ display: "block", fontWeight: 600, fontSize: "0.9rem", marginBottom: "6px" }}>
            Supporting public URL (optional)
          </label>
          <input
            id="url"
            type="url"
            className="hs-search-input"
            style={{ width: "100%" }}
            placeholder="https://github.com/..."
            value={supportingUrl}
            onChange={(e) => setSupportingUrl(e.target.value)}
          />
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.9rem" }}>
          <input
            type="checkbox"
            checked={hasTried}
            onChange={(e) => setHasTried(e.target.checked)}
          />
          I have personally tried or implemented this practice
        </label>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <div>
            <label htmlFor="role" style={{ display: "block", fontWeight: 600, fontSize: "0.85rem", marginBottom: "4px" }}>
              Your role (optional)
            </label>
            <input
              id="role"
              className="hs-search-input"
              style={{ width: "100%" }}
              placeholder="e.g. Staff Engineer, Principal PM"
              value={contributorRole}
              onChange={(e) => setContributorRole(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="org" style={{ display: "block", fontWeight: 600, fontSize: "0.85rem", marginBottom: "4px" }}>
              Organisation (optional)
            </label>
            <input
              id="org"
              className="hs-search-input"
              style={{ width: "100%" }}
              placeholder="e.g. Acme Ltd"
              value={contributorOrganisation}
              onChange={(e) => setContributorOrganisation(e.target.value)}
            />
          </div>
        </div>

        {status && (
          <div
            role="status"
            style={{
              padding: "10px 14px",
              borderRadius: "4px",
              fontSize: "0.9rem",
              background: status.type === "ok" ? "var(--hs-teal-soft)" : "#fef2f2",
              color: status.type === "ok" ? "var(--hs-teal)" : "#991b1b",
            }}
          >
            {status.text}
          </div>
        )}

        <div>
          <button type="submit" disabled={busy} className="hs-btn-primary">
            {busy ? "Submitting…" : "Submit for evidence review"}
          </button>
        </div>
      </form>
    </div>
  );
}
