import fs from "node:fs";
import path from "node:path";
import type { Practice, TrendSnapshot } from "./types";

export interface SnapshotPractice extends Practice {
  whatWereLearning?: string;
}

export interface CorpusSnapshot {
  exportedAt: string;
  stats: {
    docs: number;
    relevantDocs: number;
    validObs: number;
    practices: number;
    sources: number;
    pendingReview: number;
    lastIngest: string | null;
  };
  redirects?: Record<string, string>;
  relatedByPractice?: Record<string, string[]>;
  practices: SnapshotPractice[];
  observations: Array<{
    id: string;
    practice_id: string;
    candidate_name: string;
    description: string;
    example_headline?: string | null;
    what_they_did?: string | null;
    practitioner_name: string | null;
    practitioner_role: string | null;
    organisation_name: string | null;
    evidence_type: string;
    adoption_stage: string;
    is_vendor_content?: boolean;
    supporting_excerpt: string;
    source_url: string;
    published_at: string | null;
    reported_outcome: string | null;
    extraction_confidence: number;
    tools: string[];
    source_name: string;
    source_family: string;
    document_title: string;
  }>;
  tools: Array<{
    practice_id: string;
    name: string;
    slug: string;
    official_url: string | null;
    observation_count: number;
    independent_source_count: number;
  }>;
  trends: TrendSnapshot[];
  categories: Array<{
    id: string;
    slug: string;
    name: string;
    discipline: string;
  }>;
  collections: Array<{
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    editorial_intro: string;
  }>;
  sources: Array<{
    name: string;
    source_family: string;
    reliability_tier: string;
    historical_availability: string | null;
    doc_count: number;
    last_successful_at: string | null;
    last_error_message: string | null;
  }>;
  reviewQueue: Array<{
    id: string;
    item_type: string;
    reason: string;
    payload: Record<string, unknown>;
    created_at: string;
  }>;
  costLedger: Array<{
    operation: string;
    calls: string;
    total_usd: string;
    input_tokens: string;
    output_tokens: string;
  }>;
}

let cachedSnapshot: CorpusSnapshot | null = null;

export function isSnapshotMode(): boolean {
  return process.env.DATA_MODE === "snapshot" || !process.env.DATABASE_URL;
}

export function loadCorpusSnapshot(): CorpusSnapshot {
  if (cachedSnapshot) return cachedSnapshot;
  const filePath = path.join(process.cwd(), "data", "corpus-snapshot.json");
  if (fs.existsSync(filePath)) {
    cachedSnapshot = JSON.parse(
      fs.readFileSync(filePath, "utf8")
    ) as CorpusSnapshot;
    return cachedSnapshot;
  }
  throw new Error(`Corpus snapshot not found at ${filePath}`);
}
