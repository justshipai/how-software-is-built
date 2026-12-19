import { NextResponse } from "next/server";
import { query } from "@/db/pool";

export async function GET() {
  try {
    const res = await query<{
      id: string;
      slug: string;
      name: string;
      discipline: string;
      practice_count: string;
    }>(
      `SELECT c.id, c.slug, c.name, c.discipline,
              COUNT(pc.practice_id)::text AS practice_count
       FROM categories c
       LEFT JOIN practice_categories pc ON pc.category_id = c.id
       WHERE c.is_proposed = FALSE
       GROUP BY c.id
       ORDER BY c.discipline ASC, c.name ASC`
    );

    return NextResponse.json({
      items: res.rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        discipline: r.discipline,
        practiceCount: Number(r.practice_count),
      })),
    });
  } catch (err) {
    console.error("GET /api/categories error:", err);
    return NextResponse.json({ error: "Failed to load categories." }, { status: 500 });
  }
}
