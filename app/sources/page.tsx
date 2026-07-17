"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ResumeParsedType } from "@/lib/schemas";

type IngestType = "email" | "jd" | "url";

type SourceStatus = {
  gmail: { configured: boolean; ingested_today: number; last_poll_at: string | null };
  notion: { configured: boolean; active_companies: number };
  search: {
    configured: boolean;
    preferences: { roles: string[]; locations: string[] };
  };
};

export default function SourcesPage() {
  const router = useRouter();
  const [resumeRaw, setResumeRaw] = useState("");
  const [parsed, setParsed] = useState<ResumeParsedType | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

  const [ingestType, setIngestType] = useState<IngestType>("email");
  const [ingestContent, setIngestContent] = useState("");
  const [ingestLoading, setIngestLoading] = useState(false);
  const [ingestMsg, setIngestMsg] = useState<string | null>(null);

  const [sourceStatus, setSourceStatus] = useState<SourceStatus | null>(null);
  const [rolesText, setRolesText] = useState("AI intern, ML intern");
  const [locationsText, setLocationsText] = useState("Bengaluru, Remote");
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);

  const [manualCompany, setManualCompany] = useState("");
  const [manualFundedDate, setManualFundedDate] = useState("");
  const [manualCompanyLoading, setManualCompanyLoading] = useState(false);
  const [manualCompanyMsg, setManualCompanyMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);
  const [quota, setQuota] = useState<{
    weekly_used: number;
    weekly_limit: number;
    manual_allowed: boolean;
    manual_next_allowed_at?: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load profile");
        setConfigured(data.configured);
        if (data.profile?.resume_raw) setResumeRaw(data.profile.resume_raw);
        if (data.profile?.resume_parsed) setParsed(data.profile.resume_parsed);
      })
      .catch((e) => setError(String(e)));

    fetch("/api/sources/status")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load source status");
        setSourceStatus(data);
        const roles = data.search?.preferences?.roles ?? ["AI intern", "ML intern"];
        const locs = data.search?.preferences?.locations ?? ["Bengaluru", "Remote"];
        setRolesText(roles.join(", "));
        setLocationsText(locs.join(", "));
        setSearchQuery(`${roles[0] ?? "AI intern"} ${locs[0] ?? "Bengaluru"}`);
      })
      .catch((e) => setError(String(e)));

    fetch("/api/search/manual")
      .then(async (res) => {
        const data = await res.json();
        if (res.ok && data.configured) setQuota(data);
      })
      .catch(() => {});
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
      const locations = locationsText.split(",").map((s) => s.trim()).filter(Boolean);
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences: { roles, locations } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      setPrefsMsg("Search preferences saved.");
    } catch (e) {
      setError(String(e));
    } finally {
      setPrefsSaving(false);
    }
  }

  async function handleAddManualCompany() {
    setManualCompanyLoading(true);
    setManualCompanyMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/watchlist/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company: manualCompany,
          funded_date: manualFundedDate || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Add failed");
      setManualCompanyMsg(`Added ${manualCompany} to watchlist.`);
      setManualCompany("");
      setManualFundedDate("");
      const statusRes = await fetch("/api/sources/status");
      const statusData = await statusRes.json();
      if (statusRes.ok) setSourceStatus(statusData);
    } catch (e) {
      setError(String(e));
    } finally {
      setManualCompanyLoading(false);
    }
  }

  function formatQuotaTime(iso?: string) {
    if (!iso) return "soon";
    return new Date(iso).toLocaleString();
  }

  async function handleManualSearch() {
    setSearchLoading(true);
    setSearchMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/search/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: searchQuery }),
      });
      const data = await res.json();
      if (res.status === 429) {
        setQuota((q) =>
          q
            ? {
                ...q,
                manual_allowed: false,
                manual_next_allowed_at: data.next_allowed_at,
                weekly_used: data.weekly_used ?? q.weekly_used,
              }
            : q
        );
        throw new Error(data.reason ?? "Manual search quota spent");
      }
      if (!res.ok) throw new Error(data.error ?? "Search failed");
      setSearchMsg(data.message ?? `${data.jobs_inserted} new jobs sent to processing`);
      const quotaRes = await fetch("/api/search/manual");
      const quotaData = await quotaRes.json();
      if (quotaRes.ok && quotaData.configured) setQuota(quotaData);
    } catch (e) {
      setError(String(e));
    } finally {
      setSearchLoading(false);
    }
  }

  async function handleIngest() {
    setIngestLoading(true);
    setIngestMsg(null);
    setError(null);
    try {
      const res = await fetch("/api/ingest/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: ingestType, content: ingestContent }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Ingest failed");

      setIngestMsg(
        `Ingested → ${data.status}${data.company ? ` (${data.company} — ${data.role})` : ""}${
          data.match_score != null ? ` · score ${data.match_score}` : ""
        }`
      );
      setIngestContent("");
      router.push("/review");
    } catch (e) {
      setError(String(e));
    } finally {
      setIngestLoading(false);
    }
  }

  return (
    <div className="px-4 py-8 sm:px-10 sm:py-12">
      <h1 className="font-display text-3xl text-ink">Sources</h1>
      <p className="mt-3 max-w-xl text-ink-muted">
        Paste opportunities manually for the live demo. Resume powers every evaluation.
      </p>

      {configured === false && (
        <p className="mt-6 rounded-md border border-accent/30 bg-accent-soft/40 px-4 py-3 text-sm text-ink">
          Supabase is not configured yet. Add your project URL and service role key
          to <code className="text-xs">.env.local</code>, run{" "}
          <code className="text-xs">supabase/schema.sql</code> in the SQL editor, then
          restart the dev server.
        </p>
      )}

      <section className="mt-10 max-w-3xl">
        <h2 className="font-display text-xl text-ink">Connections</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-ink/10 bg-white/60 p-4">
            <p className="text-sm font-medium text-ink">Gmail</p>
            <p className="mt-1 text-xs text-ink-muted">
              {sourceStatus?.gmail.configured ? "Connected" : "Not configured"}
            </p>
            <p className="mt-2 text-sm text-ink-muted">
              Today: {sourceStatus?.gmail.ingested_today ?? 0} emails
            </p>
            {sourceStatus?.gmail.last_poll_at && (
              <p className="mt-1 text-xs text-ink-muted">
                Last: {new Date(sourceStatus.gmail.last_poll_at).toLocaleString()}
              </p>
            )}
          </div>
          <div className="rounded-lg border border-ink/10 bg-white/60 p-4">
            <p className="text-sm font-medium text-ink">Notion watchlist</p>
            <p className="mt-1 text-xs text-ink-muted">
              {sourceStatus?.notion.configured ? "Public page sync" : "Not configured"}
            </p>
            <p className="mt-2 text-sm text-ink-muted">
              Active: {sourceStatus?.notion.active_companies ?? 0} companies
            </p>
            <p className="mt-3 text-xs font-medium text-ink">Add company manually</p>
            <input
              value={manualCompany}
              onChange={(e) => setManualCompany(e.target.value)}
              placeholder="Company name"
              className="mt-1 w-full rounded border border-ink/15 bg-white/80 px-2 py-1 text-xs"
            />
            <input
              type="date"
              value={manualFundedDate}
              onChange={(e) => setManualFundedDate(e.target.value)}
              className="mt-2 w-full rounded border border-ink/15 bg-white/80 px-2 py-1 text-xs"
            />
            <button
              type="button"
              onClick={handleAddManualCompany}
              disabled={manualCompanyLoading || !manualCompany.trim()}
              className="mt-2 text-xs font-medium text-accent hover:underline disabled:opacity-50"
            >
              {manualCompanyLoading ? "Adding…" : "Add to watchlist"}
            </button>
            {manualCompanyMsg && (
              <p className="mt-1 text-xs text-emerald-700">{manualCompanyMsg}</p>
            )}
          </div>
          <div className="rounded-lg border border-ink/10 bg-white/60 p-4">
            <p className="text-sm font-medium text-ink">JSearch</p>
            <p className="mt-1 text-xs text-ink-muted">
              {sourceStatus?.search.configured ? "Connected" : "Not configured"}
            </p>
            <label className="mt-2 block text-xs font-medium text-ink">Roles (comma-separated)</label>
            <input
              value={rolesText}
              onChange={(e) => setRolesText(e.target.value)}
              className="mt-1 w-full rounded border border-ink/15 bg-white/80 px-2 py-1 text-xs"
            />
            <label className="mt-2 block text-xs font-medium text-ink">Locations</label>
            <input
              value={locationsText}
              onChange={(e) => setLocationsText(e.target.value)}
              className="mt-1 w-full rounded border border-ink/15 bg-white/80 px-2 py-1 text-xs"
            />
            <button
              type="button"
              onClick={handleSavePreferences}
              disabled={prefsSaving}
              className="mt-2 text-xs font-medium text-accent hover:underline disabled:opacity-50"
            >
              {prefsSaving ? "Saving…" : "Save preferences"}
            </button>
            {prefsMsg && <p className="mt-1 text-xs text-emerald-700">{prefsMsg}</p>}
          </div>
        </div>
      </section>

      <section className="mt-8 max-w-2xl">
        <h2 className="font-display text-xl text-ink">Search now</h2>
        <p className="mt-1 text-sm text-ink-muted">
          One manual JSearch call per day. Results are deduped and sent to processing.
        </p>
        <input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="mt-3 w-full rounded-md border border-ink/15 bg-white/60 px-3 py-2 text-sm text-ink"
        />
        <p className="mt-2 text-xs text-ink-muted">
          Weekly API budget: {quota?.weekly_used ?? 0}/{quota?.weekly_limit ?? 14} used
          {quota && !quota.manual_allowed
            ? ` · manual search available again ${formatQuotaTime(quota.manual_next_allowed_at)}`
            : quota
              ? " · manual search available now"
              : ""}
        </p>
        <button
          type="button"
          onClick={handleManualSearch}
          disabled={searchLoading || !searchQuery.trim() || quota?.manual_allowed === false}
          className="mt-3 rounded-md bg-accent px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {searchLoading ? "Searching…" : "Search now"}
        </button>
        {searchMsg && <p className="mt-2 text-sm text-emerald-800">{searchMsg}</p>}
      </section>

      <section className="mt-10 max-w-2xl">
        <h2 className="font-display text-xl text-ink">Manual ingest</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Paste a placement email, JD text, or a public Google Doc / page URL.
        </p>
        <div className="mt-4 flex gap-2">
          {(["email", "jd", "url"] as IngestType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setIngestType(t)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${
                ingestType === t
                  ? "bg-accent/15 text-accent"
                  : "bg-surface-muted text-ink-muted hover:text-ink"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <textarea
          rows={10}
          value={ingestContent}
          onChange={(e) => setIngestContent(e.target.value)}
          placeholder={
            ingestType === "url"
              ? "https://docs.google.com/document/d/..."
              : "Paste email body or job description..."
          }
          className="mt-3 w-full resize-y rounded-md border border-ink/15 bg-white/60 px-4 py-3 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
        />
        <button
          type="button"
          onClick={handleIngest}
          disabled={ingestLoading || !ingestContent.trim()}
          className="mt-4 rounded-md bg-accent px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {ingestLoading ? "Ingesting & scoring…" : "Ingest"}
        </button>
        {ingestMsg && <p className="mt-3 text-sm text-emerald-800">{ingestMsg}</p>}
      </section>

      <hr className="my-12 max-w-2xl border-ink/10" />

      <section className="max-w-2xl">
        <h2 className="font-display text-xl text-ink">Resume profile</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Paste once — every job evaluation uses this profile.
        </p>
        <label htmlFor="resume" className="mt-4 block text-sm font-medium text-ink">
          Resume text
        </label>
        <textarea
          id="resume"
          rows={14}
          value={resumeRaw}
          onChange={(e) => setResumeRaw(e.target.value)}
          placeholder="Paste your full resume here..."
          className="mt-2 w-full resize-y rounded-md border border-ink/15 bg-white/60 px-4 py-3 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
        />
        <button
          type="button"
          onClick={handleParse}
          disabled={loading || !resumeRaw.trim()}
          className="mt-4 rounded-md bg-accent px-5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Parsing…" : "Parse & save"}
        </button>
      </section>

      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}

      {parsed && (
        <div className="mt-10 max-w-2xl">
          <h2 className="font-display text-xl text-ink">{parsed.name}</h2>
          <p className="mt-4 text-sm font-medium text-ink">Skills</p>
          <p className="mt-1 text-sm text-ink-muted">{parsed.skills.join(" · ")}</p>
          <p className="mt-4 text-sm font-medium text-ink">Education</p>
          <ul className="mt-1 list-inside list-disc text-sm text-ink-muted">
            {parsed.education.map((e) => (
              <li key={`${e.institute}-${e.degree}`}>
                {e.degree}, {e.institute}
                {e.cgpa ? ` — CGPA ${e.cgpa}` : ""}
              </li>
            ))}
          </ul>
          {parsed.projects.length > 0 && (
            <>
              <p className="mt-4 text-sm font-medium text-ink">Projects</p>
              <ul className="mt-1 space-y-2 text-sm text-ink-muted">
                {parsed.projects.map((p) => (
                  <li key={p.name}>
                    <span className="font-medium text-ink">{p.name}</span> — {p.summary}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
