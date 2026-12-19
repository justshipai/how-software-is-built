import { NextResponse } from "next/server";
import { query } from "@/db/pool";

export async function GET() {
  try {
    const res = await query<{
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      editorial_intro: string;
      practice_count: string;
    }>(
      `SELECT c.id, c.slug, c.title, c.subtitle, c.editorial_intro,
              COUNT(cp.practice_id)::text AS practice_count
       FROM collections c
       LEFT JOIN collection_practices cp ON cp.collection_id = c.id
       WHERE c.is_published = TRUE
       GROUP BY c.id
       ORDER BY c.display_order ASC, c.title ASC`
    );

    return NextResponse.json({
      items: res.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        title: r.title,
        subtitle: r.subtitle,
        editorialIntro: r.editorial_intro,
        practiceCount: Number(r.practice_count),
      })),
    });
  } catch (err) {
    console.error("GET /api/collections error:", err);
    return NextResponse.json(
      { error: "Failed to load collections." },
      { status: 500 }
    );
  }
}
