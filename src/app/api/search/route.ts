import { NextRequest, NextResponse } from "next/server";
import { query } from "@/db/pool";
import { formatPgVector, generateEmbedding, isLlmConfigured } from "@/pipeline/llm";
import { listPractices, mapPracticeRow, type PracticeRowDb } from "@/lib/queries";
import { isSnapshotMode } from "@/lib/snapshot";

export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") || "20"), 50);

    if (!q) {
      return NextResponse.json({ query: "", items: [], mode: "empty" });
    }

    if (isSnapshotMode()) {
      const res = await listPractices({ search: q, limit, includeDrafts: true });
      return NextResponse.json({
        query: q,
        mode: "keyword",
        items: res.items.map((p) => ({
          ...p,
          matchReason: "Workflow & description match",
        })),
      });
    }

    // Hybrid search: combine pgvector semantic similarity (when embeddings available) + PostgreSQL full-text search
    let pgVec: string | null = null;
    if (isLlmConfigured()) {
      try {
        const vec = await generateEmbedding(q);
        pgVec = formatPgVector(vec);
      } catch {
        pgVec = null;
      }
    }

    if (pgVec) {
      const res = await query<
        PracticeRowDb & { semantic_score: number; keyword_score: number; combined_score: number }
      >(
        `SELECT p.*,
                COALESCE(1 - (p.embedding <=> $1::vector), 0)::float AS semantic_score,
                COALESCE(ts_rank_cd(p.search_tsv, websearch_to_tsquery('english', $2)), 0)::float AS keyword_score,
                (
                  COALESCE(1 - (p.embedding <=> $1::vector), 0) * 0.65 +
                  LEAST(1.0, COALESCE(ts_rank_cd(p.search_tsv, websearch_to_tsquery('english', $2)), 0) * 2.0) * 0.35 +
                  CASE WHEN p.name ILIKE $3 THEN 0.25 ELSE 0 END
                )::float AS combined_score
         FROM practices p
         WHERE p.publication_status IN ('published', 'draft')
           AND (
             (p.embedding IS NOT NULL AND (1 - (p.embedding <=> $1::vector)) >= 0.32)
             OR p.search_tsv @@ websearch_to_tsquery('english', $2)
             OR p.name ILIKE $3
             OR p.short_description ILIKE $3
           )
         ORDER BY combined_score DESC
         LIMIT $4`,
        [pgVec, q, `%${q}%`, limit]
      );

      return NextResponse.json({
        query: q,
        mode: "hybrid",
        items: res.rows.map((r) => ({
          ...mapPracticeRow(r),
          matchReason:
            r.keyword_score > 0
              ? "Direct keyword & workflow match"
              : `Semantic match (${Math.round(r.semantic_score * 100)}% relevance)`,
        })),
      });
    }

    const res = await query<PracticeRowDb>(
      `SELECT p.*
       FROM practices p
       WHERE p.publication_status IN ('published', 'draft')
         AND (
           p.search_tsv @@ websearch_to_tsquery('english', $1)
           OR p.name ILIKE $2
           OR p.short_description ILIKE $2
         )
       ORDER BY ts_rank_cd(p.search_tsv, websearch_to_tsquery('english', $1)) DESC, p.observation_count DESC
       LIMIT $3`,
      [q, `%${q}%`, limit]
    );

    return NextResponse.json({
      query: q,
      mode: "keyword",
      items: res.rows.map((r) => ({
        ...mapPracticeRow(r),
        matchReason: "Keyword match",
      })),
    });
  } catch (err) {
    console.error("GET /api/search error:", err);
    return NextResponse.json({ error: "Search failed." }, { status: 500 });
  }
}
