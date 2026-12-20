import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getTrend, shortDate, type Series } from "@/trends/catalogue";

export const dynamic = "force-dynamic";

const evidenceLabels = {
  existence: "Availability",
  experimentation: "Experimentation",
  implementation: "Implementation",
  independent_adoption: "Independent adoption",
  attention: "Community interest",
  quantitative_growth: "Measured growth",
};

function GrowthChart({ series }: { series: Series }) {
  const points = series.points;
  const start = Date.parse(points[0].day);
  const length = Date.parse(points.at(-1)!.day) - start;
  if (points.length < 3 || length < 7 * 86400000 || points[0].value === points.at(-1)!.value) return null;
  const max = Math.max(1, ...points.map(({ value }) => value));
  const coords = points.map((point) => [
    15 + 570 * (Date.parse(point.day) - start) / length,
    130 - 110 * point.value / max,
  ]);
  const name = new URL(series.subject).pathname.slice(1);
  const last = points.at(-1)!;
  return (
    <figure className="trend-chart">
      <figcaption><a href={series.subject}>{name}</a> · {series.metric}</figcaption>
      <svg role="img" aria-label={`GitHub ${series.metric} from ${points[0].value} to ${last.value}`}
        viewBox="0 0 600 150">
        <path d="M15 130H585" stroke="var(--bt-border-strong)" />
        <polyline fill="none" stroke="var(--bt-accent)" strokeWidth="2"
          points={coords.map((point) => point.join(",")).join(" ")} />
        {coords.map(([x, y], index) => <circle key={points[index].day} cx={x} cy={y} r="3" fill="var(--bt-accent)">
          <title>{shortDate(points[index].day)} · {points[index].value}</title>
        </circle>)}
      </svg>
      <p>{shortDate(points[0].day)} · {points[0].value.toLocaleString("en-GB")}<br />
        {shortDate(last.day)} · {last.value.toLocaleString("en-GB")}</p>
    </figure>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const data = await getTrend((await params).slug);
  return data?.trend
    ? { title: data.trend.title, description: data.trend.summary }
    : {};
}

export default async function TrendPage({ params }: { params: Promise<{ slug: string }> }) {
  const data = await getTrend((await params).slug);
  if (!data) notFound();
  if ("redirectTo" in data) permanentRedirect(`/trends/${data.redirectTo}`);
  const { trend, evidence, series, related } = data;
  return (
    <main className="reading-sheet">
      <Link className="back-to-trends" href="/">← All trends</Link>
      <article>
        <header className="trend-header">
          {trend.classification === "early_signal" && <span className="signal-label">Early signal</span>}
          <h1>{trend.title}</h1>
          <p>{trend.summary}</p>
          <div className="dates">
            <span>Discovered <time dateTime={trend.first_discovered_at.toISOString()}>{shortDate(trend.first_discovered_at)}</time></span>
            <span>Updated <time dateTime={trend.last_meaningful_update.toISOString()}>{shortDate(trend.last_meaningful_update)}</time></span>
          </div>
        </header>
        <section>
          <h2>Why it matters</h2>
          <p>{trend.why_it_matters}</p>
        </section>
        <section>
          <h2>The evidence</h2>
          <ul className="evidence-list">
            {evidence.map((item) => (
              <li key={`${item.url}:${item.claim}`}>
                <p>{item.claim}</p>
                <a href={item.url} rel="noreferrer">{item.source_title}</a>
                <small>{evidenceLabels[item.evidence_type]} · {item.source_owner}
                  {item.published_on ? ` · Published ${shortDate(item.published_on)}` : ""}
                  {` · Found ${shortDate(item.discovered_at)}`}</small>
              </li>
            ))}
          </ul>
          {series.map((item) => <GrowthChart key={`${item.subject}:${item.metric}`} series={item} />)}
          {series.length > 0 && <p className="measurement-note">Repository activity shows public interest and participation over time.</p>}
        </section>
        {trend.resources.length > 0 && (
          <section>
            <h2>Explore it</h2>
            <ul className="reading-links">
              {trend.resources.map(({ label, url }) => <li key={url}><a href={url} rel="noreferrer">{label}</a></li>)}
            </ul>
          </section>
        )}
        {related.length > 0 && (
          <section>
            <h2>Related trends</h2>
            <ul className="reading-links">
              {related.map((item) => <li key={item.slug}>
                <Link href={`/trends/${item.slug}`}>{item.title}</Link><p>{item.summary}</p>
              </li>)}
            </ul>
          </section>
        )}
      </article>
    </main>
  );
}
