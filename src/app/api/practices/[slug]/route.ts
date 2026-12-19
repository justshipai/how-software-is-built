import { NextRequest, NextResponse } from "next/server";
import { query } from "@/db/pool";
import {
  getPracticeTrendSnapshots,
  mapPracticeRow,
  type PracticeRowDb,
} from "@/lib/queries";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;

    // Check permanent slug redirects from merged practices
    const redir = await query<{ slug: string }>(
      `SELECT p.slug
       FROM practice_slug_redirects r
       JOIN practices p ON p.id = r.target_practice_id
       WHERE r.old_slug = $1
       LIMIT 1`,
      [slug]
    );
    if (redir.rows.length > 0) {
      return NextResponse.json(
        { redirectTo: redir.rows[0].slug },
        { status: 301 }
      );
    }

    const res = await query<PracticeRowDb>(
      `SELECT * FROM practices WHERE slug = $1 AND publication_status <> 'merged' LIMIT 1`,
      [slug]
    );
    if (res.rows.length === 0) {
      return NextResponse.json({ error: "Practice not found." }, { status: 404 });
    }

    const row = res.rows[0];
    const [aliasesRes, categoriesRes, obsRes, toolsRes, relatedRes, trends] =
      await Promise.all([
        query<{ alias: string }>(
          `SELECT alias FROM practice_aliases WHERE practice_id = $1 ORDER BY alias`,
          [row.id]
        ),
        query<{ slug: string; name: string }>(
          `SELECT c.slug, c.name
           FROM practice_categories pc
           JOIN categories c ON c.id = pc.category_id
           WHERE pc.practice_id = $1`,
          [row.id]
        ),
        query<{
          id: string;
          candidate_name: string;
          description: string;
          practitioner_name: string | null;
          practitioner_role: string | null;
          organisation_name: string | null;
          evidence_type: string;
          adoption_stage: string;
          supporting_excerpt: string;
          source_url: string;
          published_at: Date | null;
          reported_outcome: string | null;
          extraction_confidence: string;
          tools: string[];
          source_name: string;
          source_family: string;
          document_title: string;
        }>(
          `SELECT o.id, o.candidate_name, o.description, o.practitioner_name,
                  o.practitioner_role, o.organisation_name, o.evidence_type,
                  o.adoption_stage, o.supporting_excerpt, o.source_url,
                  o.published_at, o.reported_outcome, o.extraction_confidence,
                  o.tools, s.name AS source_name, s.source_family, d.title AS document_title
           FROM practice_observations po
           JOIN observations o ON o.id = po.observation_id
           JOIN documents d ON d.id = o.document_id
           JOIN sources s ON s.id = d.source_id
           WHERE po.practice_id = $1 AND o.review_status <> 'rejected'
           ORDER BY o.published_at DESC NULLS LAST, o.extracted_at DESC`,
          [row.id]
        ),
        query<{
          name: string;
          slug: string;
          official_url: string | null;
          observation_count: number;
          independent_source_count: number;
        }>(
          `SELECT t.name, t.slug, t.official_url, pt.observation_count, pt.independent_source_count
           FROM practice_tools pt
           JOIN tools t ON t.id = pt.tool_id
           WHERE pt.practice_id = $1
           ORDER BY pt.independent_source_count DESC, pt.observation_count DESC
           LIMIT 15`,
          [row.id]
        ),
        query<{
          id: string;
          slug: string;
          name: string;
          short_description: string;
          disciplines: string[];
          trend_stage: string;
          observation_count: number;
          independent_source_count: number;
          similarity: number;
        }>(
          `SELECT p.id, p.slug, p.name, p.short_description, p.disciplines,
                  p.trend_stage, p.observation_count, p.independent_source_count,
                  CASE
                    WHEN p.embedding IS NOT NULL AND curr.embedding IS NOT NULL
                    THEN (1 - (p.embedding <=> curr.embedding))::float
                    ELSE 0.5
                  END AS similarity
           FROM practices p
           CROSS JOIN (SELECT embedding FROM practices WHERE id = $1) curr
           WHERE p.id <> $1
             AND p.publication_status IN ('published', 'draft')
             AND p.embedding IS NOT NULL
             AND curr.embedding IS NOT NULL
           ORDER BY p.embedding <=> curr.embedding ASC
           LIMIT 6`,
          [row.id]
        ),
        getPracticeTrendSnapshots(row.id),
      ]);

    const practice = mapPracticeRow(
      row,
      aliasesRes.rows.map((a) => a.alias),
      categoriesRes.rows.map((c) => c.name)
    );

    return NextResponse.json({
      practice,
      observations: obsRes.rows.map((o) => ({
        ...o,
        publishedAt: o.published_at ? o.published_at.toISOString() : null,
        extractionConfidence: Number(o.extraction_confidence),
      })),
      tools: toolsRes.rows,
      related: relatedRes.rows,
      trends,
    });
  } catch (err) {
    console.error("GET /api/practices/[slug] error:", err);
    return NextResponse.json(
      { error: "Failed to load practice details." },
      { status: 500 }
    );
  }
}
