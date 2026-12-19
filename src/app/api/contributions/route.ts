import { NextRequest, NextResponse } from "next/server";
import { query } from "@/db/pool";
import { CommunitySubmissionSchema } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = CommunitySubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid submission.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const inserted = await query<{ id: string }>(
      `INSERT INTO community_submissions (
        activity_description, how_performed, tools_used, has_tried,
        supporting_url, contributor_role, contributor_organisation
      ) VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING id`,
      [
        d.activityDescription.trim(),
        d.howPerformed.trim(),
        d.toolsUsed,
        d.hasTried,
        d.supportingUrl || null,
        d.contributorRole || null,
        d.contributorOrganisation || null,
      ]
    );

    const subId = inserted.rows[0].id;
    await query(
      `INSERT INTO review_queue (item_type, entity_id, reason, payload)
       VALUES ('community_submission', $1, 'User-submitted practice or example', $2)`,
      [subId, JSON.stringify(d)]
    );

    return NextResponse.json(
      { id: subId, status: "pending", message: "Thank you — your contribution has entered the evidence review queue." },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/contributions error:", err);
    return NextResponse.json(
      { error: "Failed to submit contribution." },
      { status: 500 }
    );
  }
}
