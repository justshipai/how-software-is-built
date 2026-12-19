import { NextRequest, NextResponse } from "next/server";
import { listPractices } from "@/lib/queries";
import type { AdoptionStage, Discipline, TrendStage } from "@/lib/types";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const discipline = (sp.get("discipline") || "all") as Discipline | "all";
    const category = sp.get("category") || undefined;
    const trendStage = (sp.get("trend") || "all") as TrendStage | "all";
    const adoptionStage = (sp.get("adoption") || "all") as AdoptionStage | "all";
    const technologyType = (sp.get("technology") || "all") as
      | "ai_enabled"
      | "non_ai"
      | "hybrid"
      | "all";
    const search = sp.get("q") || undefined;
    const sort = (sp.get("sort") || "momentum") as
      | "momentum"
      | "newest"
      | "evidenced"
      | "fastest"
      | "alphabetical";
    const limit = Math.min(Number(sp.get("limit") || "50"), 200);
    const offset = Math.max(Number(sp.get("offset") || "0"), 0);
    const includeDrafts = sp.get("includeDrafts") === "true";

    const result = await listPractices({
      discipline,
      category,
      trendStage,
      adoptionStage,
      technologyType,
      search,
      sort,
      limit,
      offset,
      includeDrafts,
    });

    return NextResponse.json({
      items: result.items,
      total: result.total,
      limit,
      offset,
    });
  } catch (err) {
    console.error("GET /api/practices error:", err);
    return NextResponse.json(
      { error: "Failed to load practices." },
      { status: 500 }
    );
  }
}
