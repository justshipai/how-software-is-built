import Link from "next/link";
import { ArrowUpRight, Search } from "lucide-react";
import { listTrends, shortDate } from "@/trends/catalogue";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; view?: string | string[] }>;
}) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 160) : "";
  const signalsOnly = params.view === "early-signals";
  const trends = await listTrends(query, signalsOnly);
  const allUrl = query ? `/?${new URLSearchParams({ q: query })}` : "/";
  const signalUrl = `/?${new URLSearchParams({ view: "early-signals", ...(query ? { q: query } : {}) })}`;

  return (
    <main className="bt-container discovery">
      <header className="discovery-intro">
        <h1>Discover what’s next in software development.</h1>
        <p>Emerging tools, techniques and ways of building software, discovered daily.</p>
      </header>
      <section aria-label="Discover trends">
        <div className="discovery-controls">
          <nav aria-label="Filter trends" className="trend-tabs">
            <Link href={allUrl} aria-current={signalsOnly ? undefined : "page"}>All trends</Link>
            <Link href={signalUrl} aria-current={signalsOnly ? "page" : undefined}>Early signals</Link>
          </nav>
          <form action="/" role="search" className="trend-search">
            {signalsOnly && <input name="view" type="hidden" value="early-signals" />}
            <input aria-label="Search trends" name="q" type="search" defaultValue={query}
              maxLength={160} placeholder="Search trends" />
            <button type="submit" aria-label="Search"><Search size={18} aria-hidden="true" /></button>
          </form>
        </div>
        {trends.length > 0 ? (
          <ul className="trend-grid">
            {trends.map((trend) => (
              <li key={trend.slug} className="trend-card">
                <article>
                  {trend.classification === "early_signal" && <span className="signal-label">Early signal</span>}
                  <h2><Link href={`/trends/${trend.slug}`}>
                    {trend.title} <ArrowUpRight size={17} aria-hidden="true" />
                  </Link></h2>
                  <p>{trend.summary}</p>
                  <p className="trend-why">{trend.why_it_matters}</p>
                  {trend.signal && <p className="trend-measurement">
                    {trend.signal.count.toLocaleString("en-GB")} GitHub stars · {shortDate(trend.signal.observed)}
                  </p>}
                </article>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">
            {query ? "No trends match this search." : signalsOnly ? "No early signals published yet." : "The first discoveries will appear here after evidence review."}
          </p>
        )}
      </section>
    </main>
  );
}
