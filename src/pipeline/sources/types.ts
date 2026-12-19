export interface SourceRow {
  id: string;
  slug: string;
  name: string;
  source_family: string;
  access_method: string;
  base_url: string;
  config: Record<string, unknown>;
  is_enabled: boolean;
}

export interface RawDocument {
  externalId: string;
  originalUrl: string;
  canonicalUrl?: string;
  title: string;
  authorName?: string | null;
  authorHandle?: string | null;
  organisationName?: string | null;
  sourceType:
    | "article"
    | "discussion"
    | "repository"
    | "skill_file"
    | "workflow_template"
    | "transcript"
    | "video"
    | "job_description"
    | "submission";
  publishedAt: Date | null;
  contentText: string;
  metadata?: Record<string, unknown>;
}

export interface SourceAdapter {
  readonly family: string;
  fetchDocuments(source: SourceRow, options?: { limitPerQuery?: number }): Promise<RawDocument[]>;
}
