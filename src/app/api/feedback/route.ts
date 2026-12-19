import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/db/pool";

const FeedbackSchema = z.object({
  practiceId: z.string().uuid(),
  noveltyRating: z.enum(["new_to_me", "heard_learned_more", "already_knew"]),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = FeedbackSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid feedback." }, { status: 400 });
    }

    await query(
      `INSERT INTO practice_feedback (practice_id, novelty_rating) VALUES ($1, $2)`,
      [parsed.data.practiceId, parsed.data.noveltyRating]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/feedback error:", err);
    return NextResponse.json(
      { error: "Failed to save feedback." },
      { status: 500 }
    );
  }
}
