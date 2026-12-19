import { NextRequest, NextResponse } from "next/server";
import { listPractices } from "@/lib/queries";
import type { Discipline } from "@/lib/types";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const discipline = (sp.get("discipline") || "all") as Discipline | "all";
    const limit = Math.min(Number(sp.get("limit") || "12"), 50);

    const res = await listPractices({
      discipline,
      trendStage: "early_signal",
      sort: "newest",
      limit,
      includeDrafts: true,
    });

    return NextResponse.json(res);
  } catch (err) {
    console.error("GET /api/early-signals error:", err);
    return NextResponse.json({ error: "Failed to load early signals." }, { status: 500 });
  }
}
