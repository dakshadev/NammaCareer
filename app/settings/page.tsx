"use client";

import { useEffect, useState } from "react";
import type { ResumeParsedType } from "@/lib/schemas";

type Connections = {
  gmail: { status: string; label: string };
  notion: { status: string; label: string };
  tavily: { status: string; label: string };
  llm: { status: string; label: string };
};

const MIN_SCORE_OPTIONS = [
  { value: "", label: "All" },
  { value: "40", label: "40+" },
  { value: "60", label: "60+" },
  { value: "75", label: "75+" },
];

export default function SettingsPage() {
  const [resumeRaw, setResumeRaw] = useState("");
  const [parsed, setParsed] = useState<ResumeParsedType | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

  const [rolesText, setRolesText] = useState("AI intern, ML intern");
  const [locationsText, setLocationsText] = useState("Bengaluru, Remote");
  const [international, setInternational] = useState(false);
  const [minScoreDefault, setMinScoreDefault] = useState("");
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);

  const [connections, setConnections] = useState<Connections | null>(null);
  const [unseedBusy, setUnseedBusy] = useState(false);
  const [unseedMsg, setUnseedMsg] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load profile");
        setConfigured(data.configured);
        if (data.profile?.resume_raw) setResumeRaw(data.profile.resume_raw);
        if (data.profile?.resume_parsed) setParsed(data.profile.resume_parsed);
        const prefs = data.profile?.preferences ?? {};
        if (Array.isArray(prefs.roles)) setRolesText(prefs.roles.join(", "));
        if (Array.isArray(prefs.locations))
          setLocationsText(prefs.locations.join(", "));
        setInternational(Boolean(prefs.international));
        if (prefs.min_score_default != null && prefs.min_score_default !== "") {
          setMinScoreDefault(String(prefs.min_score_default));
        }
      })
      .catch((e) => setError(String(e)));

    fetch("/api/settings/connections")
      .then(async (res) => {
        const data = await res.json();
        if (res.ok) setConnections(data);
      })
      .catch(() => undefined);
  }, []);

  async function handleParse() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume_raw: resumeRaw }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Parse failed");
      setParsed(data.resume_parsed);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleSavePreferences() {
    setPrefsSaving(true);
    setPrefsMsg(null);
    setError(null);
    try {
      const roles = rolesText.split(",").map((s) => s.trim()).filter(Boolean);
      const locations = locationsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const min_score_default = minScoreDefault
        ? Number(minScoreDefault)
        : null;
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferences: {
            roles,
            locations,
            international,
            min_score_default,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      setPrefsMsg("Preferences saved.");
    } catch (e) {
      setError(String(e));
    } finally {
      setPrefsSaving(false);
    }
  }

  async function handleUnseed() {
    if (
      !window.confirm(
        "Delete all SEED-tagged demo jobs and related chat/form rows? This cannot be undone."
      )
    ) {
      return;
    }
    setUnseedBusy(true);
    setUnseedMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/settings/unseed", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Unseed failed");
      setUnseedMsg(`Removed ${data.removed} seed job(s).`);
    } catch (e) {
      setError(String(e));
    } finally {
      setUnseedBusy(false);
    }
  }

  function connClass(status: string) {
    return status === "ok" ? "text-good" : "text-warn";
  }

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 py-6 sm:px-8 sm:py-8">
      <h1 className="font-display text-3xl text-ink">Settings</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Resume, preferences, connections, and danger zone.
      </p>

      {configured === false && (
        <p className="mt-4 border border-rule bg-paper-raised px-3 py-2.5 text-sm text-ink">
          Supabase is not configured yet. Add keys to{" "}
          <code className="font-mono text-xs">.env.local</code>, run{" "}
          <code className="font-mono text-xs">supabase/schema.sql</code>, then
          restart.
        </p>
      )}

      {/* Resume */}
      <section className="mt-8">
        <h2 className="section-label">Resume</h2>
        <p className="mt-3 text-sm text-ink-muted">
          Paste once — every evaluation uses this profile.
        </p>
        <textarea
          rows={12}
          value={resumeRaw}
          onChange={(e) => setResumeRaw(e.target.value)}
          placeholder="Paste your full resume here..."
          className="mt-3 w-full resize-y border border-rule bg-paper-raised px-3 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
        />
        <button
          type="button"
          onClick={handleParse}
          disabled={loading || !resumeRaw.trim()}
          className="btn-press mt-3 bg-ink px-5 py-2 text-sm font-medium text-paper hover:bg-accent disabled:opacity-50"
        >
          {loading ? "Parsing…" : "Parse & save"}
        </button>
        {parsed && (
          <div className="mt-6 border-t border-rule pt-4">
            <h3 className="font-display text-xl text-ink">{parsed.name}</h3>
            <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Skills
            </p>
            <p className="mt-1 text-sm text-ink-muted">{parsed.skills.join(" · ")}</p>
            <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Education
            </p>
            <ul className="mt-1 space-y-1 text-sm text-ink-muted">
              {parsed.education.map((e) => (
                <li key={`${e.institute}-${e.degree}`}>
                  {e.degree}, {e.institute}
                  {e.cgpa ? ` — CGPA ${e.cgpa}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Preferences */}
      <section className="mt-10">
        <h2 className="section-label">Preferences</h2>
        <label className="mt-4 block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          Roles
        </label>
        <input
          value={rolesText}
          onChange={(e) => setRolesText(e.target.value)}
          className="mt-1 w-full border border-rule bg-paper-raised px-2 py-1.5 text-sm text-ink"
        />
        <label className="mt-3 block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          Locations
        </label>
        <input
          value={locationsText}
          onChange={(e) => setLocationsText(e.target.value)}
          className="mt-1 w-full border border-rule bg-paper-raised px-2 py-1.5 text-sm text-ink"
        />
        <label className="mt-3 flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={international}
            onChange={(e) => setInternational(e.target.checked)}
            className="h-3.5 w-3.5 border-rule accent-accent"
          />
          Consider international roles
        </label>
        <label className="mt-3 block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          Default min score (Review filter)
        </label>
        <select
          value={minScoreDefault}
          onChange={(e) => setMinScoreDefault(e.target.value)}
          className="mt-1 border border-rule bg-paper-raised px-2 py-1.5 text-sm text-ink"
        >
          {MIN_SCORE_OPTIONS.map((o) => (
            <option key={o.value || "all"} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleSavePreferences}
          disabled={prefsSaving}
          className="btn-press mt-4 border border-ink px-5 py-2 text-sm font-medium text-ink hover:border-accent hover:text-accent disabled:opacity-50"
        >
          {prefsSaving ? "Saving…" : "Save preferences"}
        </button>
        {prefsMsg && <p className="mt-2 text-sm text-good">{prefsMsg}</p>}
      </section>

      {/* Connections */}
      <section className="mt-10">
        <h2 className="section-label">Source connections</h2>
        <p className="mt-2 text-xs text-ink-muted">
          Read-only health indicators (same signals as /api/health presence).
        </p>
        <ul className="mt-4 divide-y divide-rule border border-rule bg-paper-raised">
          {(
            [
              ["Email (Gmail)", connections?.gmail],
              ["Notion watchlist", connections?.notion],
              ["Tavily search", connections?.tavily],
              ["LLM", connections?.llm],
            ] as const
          ).map(([label, c]) => (
            <li
              key={label}
              className="flex items-center justify-between px-3 py-2.5 text-sm"
            >
              <span className="text-ink">{label}</span>
              <span
                className={`font-mono text-[11px] uppercase tracking-wider ${
                  c ? connClass(c.status) : "text-ink-muted"
                }`}
              >
                {c?.label ?? "…"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Danger */}
      <section className="mt-10">
        <h2 className="section-label">Danger zone</h2>
        <p className="mt-3 text-sm text-ink-muted">
          Remove all jobs tagged <code className="font-mono text-xs">SEED</code>{" "}
          (demo data) and related chat/form rows.
        </p>
        <button
          type="button"
          onClick={handleUnseed}
          disabled={unseedBusy}
          className="btn-press mt-3 border border-bad px-5 py-2 text-sm font-medium text-bad hover:bg-bad hover:text-paper disabled:opacity-50"
        >
          {unseedBusy ? "Removing…" : "Unseed demo data"}
        </button>
        {unseedMsg && <p className="mt-2 text-sm text-good">{unseedMsg}</p>}
      </section>

      {error && <p className="mt-6 text-sm text-bad">{error}</p>}
    </div>
  );
}
