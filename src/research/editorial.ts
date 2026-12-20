import type { Candidate, Measurement, Source } from "./schema";

const clean = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

export function evidencePublisher(url: string): string {
  const source = new URL(url);
  const hostname = source.hostname.replace(/^www\./, "");
  if (hostname === "github.com") return `github.com/${source.pathname.split("/")[1].toLowerCase()}`;
  return hostname;
}

export function supportedEvidence(
  candidate: Candidate,
  freshSources: Source[],
  indices: number[],
  hasComparableGrowth: boolean,
): { evidence: Candidate["evidence"]; reason: string | null } {
  const byUrl = new Map(freshSources.map((source) => [source.url, source]));
  const evidence = candidate.evidence.filter((item, index) => {
    const source = byUrl.get(item.url);
    return indices.includes(index) && source &&
      clean(item.exactExcerpt).length >= 14 && clean(source.body).includes(clean(item.exactExcerpt));
  });
  if (!evidence.some((item) => item.primary)) {
    return { evidence, reason: "No primary evidence independently retrieved and checked." };
  }
  if (candidate.classification === "trend" && candidate.change !== "retire" && candidate.change !== "merge") {
    const traction = evidence.filter((item) =>
      item.type === "independent_adoption" || item.type === "implementation");
    const independentPair = traction.some((item) =>
      evidence.some((other) =>
        evidencePublisher(other.url) !== evidencePublisher(item.url) &&
        clean(other.owner) !== clean(item.owner)));
    const measuredGrowth = hasComparableGrowth && evidence.some((item) => item.type === "quantitative_growth");
    if (!independentPair && !measuredGrowth) {
      return { evidence, reason: "A trend requires independently corroborated use or comparable measured growth." };
    }
  }
  return { evidence, reason: null };
}

export function relatedMeasurements(candidate: Candidate, measurements: Measurement[]): Measurement[] {
  const refs = [...candidate.resources, ...candidate.evidence];
  const repositories = new Set(refs.flatMap(({ url }) => {
    const u = new URL(url);
    const [, owner, repo] = u.pathname.split("/");
    return u.hostname === "github.com" && owner && repo ? [`https://github.com/${owner}/${repo}`.toLowerCase()] : [];
  }));
  return measurements.filter((measurement) => repositories.has(measurement.url.toLowerCase()));
}
