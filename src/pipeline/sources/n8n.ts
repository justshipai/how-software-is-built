import { validatePublishedDate } from "@/pipeline/text-utils";
import type { RawDocument, SourceAdapter, SourceRow } from "./types";

interface N8nWorkflowItem {
  id: number;
  name: string;
  description?: string;
  createdAt?: string;
  totalViews?: number;
  user?: {
    name?: string;
    username?: string;
  };
  nodes?: Array<{
    displayName?: string;
    name?: string;
  }>;
}

interface N8nSearchResponse {
  workflows?: N8nWorkflowItem[];
}

export const n8nAdapter: SourceAdapter = {
  family: "n8n",

  async fetchDocuments(source: SourceRow, options?: { limitPerQuery?: number }): Promise<RawDocument[]> {
    const queries = Array.isArray(source.config.queries)
      ? (source.config.queries as string[])
      : [];
    const rows = Math.min(options?.limitPerQuery ?? 12, 30);
    const docs: RawDocument[] = [];
    const seen = new Set<number>();

    for (const q of queries) {
      const url = new URL(source.base_url);
      url.searchParams.set("search", q);
      url.searchParams.set("rows", String(rows));

      const res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "HowSoftwareIsBuilt/0.1",
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) continue;

      const data = (await res.json()) as N8nSearchResponse;
      for (const wf of data.workflows ?? []) {
        if (seen.has(wf.id)) continue;
        seen.add(wf.id);

        const nodeNames = (wf.nodes ?? [])
          .map((n) => n.displayName || n.name || "")
          .filter(Boolean);
        const uniqueNodes = Array.from(new Set(nodeNames));
        const wfUrl = `https://n8n.io/workflows/${wf.id}/`;

        let publishedAt: Date | null = null;
        try {
          publishedAt = validatePublishedDate(wf.createdAt);
        } catch {
          publishedAt = null;
        }

        const contentText = [
          `Workflow template: ${wf.name}`,
          wf.description ? `Description: ${wf.description}` : null,
          uniqueNodes.length ? `Nodes / Integrations: ${uniqueNodes.join(", ")}` : null,
        ]
          .filter(Boolean)
          .join("\n\n");

        docs.push({
          externalId: `n8n-${wf.id}`,
          originalUrl: wfUrl,
          canonicalUrl: wfUrl,
          title: wf.name,
          authorName: wf.user?.name ?? null,
          authorHandle: wf.user?.username ?? null,
          sourceType: "workflow_template",
          publishedAt,
          contentText,
          metadata: {
            query: q,
            nodes: uniqueNodes,
            totalViews: wf.totalViews ?? 0,
          },
        });
      }
    }

    return docs;
  },
};
