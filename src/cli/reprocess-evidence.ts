import { closePool, getPool } from "@/db/pool";
import { validateAndCleanEvidence } from "@/pipeline/validate-evidence";
import { recalculateAllTrends } from "@/pipeline/trends";

const STAGE_RANK: Record<string, number> = {
  demonstrated: 1,
  experimented_with: 2,
  implemented: 3,
  regularly_used: 4,
  adopted_by_team: 5,
};

async function main() {
  const pool = getPool();

  // 1. Disable broken / 0-document feeds so inactive feeds are never presented as monitored
  const disabledRes = await pool.query<{ slug: string }>(
    `UPDATE sources s
     SET is_enabled = FALSE,
         last_error_message = COALESCE(last_error_message, 'Feed returned 0 parseable documents during ingestion audit'),
         updated_at = NOW()
     WHERE s.is_enabled = TRUE
       AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.source_id = s.id)
     RETURNING slug`
  );
  console.log(
    `Disabled ${disabledRes.rows.length} inactive/0-doc feeds:`,
    disabledRes.rows.map((r) => r.slug)
  );

  // 2. Reprocess every observation through deterministic evidence validation
  const obsRes = await pool.query<{
    id: string;
    source_url: string;
    source_family: string;
    source_name: string;
    doc_author: string | null;
    practitioner_name: string | null;
    organisation_name: string | null;
    evidence_type: string;
    adoption_stage: string;
    reported_outcome: string | null;
    supporting_excerpt: string;
    content_text: string;
    document_title: string;
    ingested_at: Date;
  }>(
    `SELECT o.id, o.source_url, s.source_family, s.name AS source_name,
            COALESCE(d.author_name, d.author_handle) AS doc_author,
            o.practitioner_name, o.organisation_name, o.evidence_type,
            o.adoption_stage, o.reported_outcome, o.supporting_excerpt,
            d.content_text, d.title AS document_title, d.ingested_at
     FROM observations o
     JOIN documents d ON d.id = o.document_id
     JOIN sources s ON s.id = d.source_id`
  );

  const flagCounts: Record<string, number> = {};
  const originCounts: Record<string, number> = {};
  let outcomesCleared = 0;
  let authorsSeparated = 0;
  let adoptionCapped = 0;

  for (const row of obsRes.rows) {
    const cleaned = validateAndCleanEvidence({
      sourceUrl: row.source_url,
      sourceFamily: row.source_family,
      sourceName: row.source_name,
      sourceAuthor: row.doc_author,
      practitionerName: row.practitioner_name,
      organisationName: row.organisation_name,
      evidenceType: row.evidence_type,
      adoptionStage: row.adoption_stage,
      reportedOutcome: row.reported_outcome,
      supportingExcerpt: row.supporting_excerpt,
      documentText: row.content_text,
      documentTitle: row.document_title,
    });

    originCounts[cleaned.evidenceOrigin] = (originCounts[cleaned.evidenceOrigin] ?? 0) + 1;
    for (const f of cleaned.validationFlags) {
      flagCounts[f] = (flagCounts[f] ?? 0) + 1;
      if (f.includes("outcome")) outcomesCleared++;
      if (f.includes("author") || f.includes("platform")) authorsSeparated++;
      if (f.includes("capped_adoption")) adoptionCapped++;
    }

    await pool.query(
      `UPDATE observations
       SET source_author = $1,
           source_publisher = $2,
           implementing_practitioner = $3,
           implementing_organisation = $4,
           discovered_at = $5,
           evidence_origin = $6,
           commercial_affiliation = $7,
           is_vendor_content = $8,
           adoption_stage = $9,
           reported_outcome = $10,
           validation_flags = $11
       WHERE id = $12`,
      [
        cleaned.sourceAuthor,
        cleaned.sourcePublisher,
        cleaned.implementingPractitioner,
        cleaned.implementingOrganisation,
        row.ingested_at.toISOString(),
        cleaned.evidenceOrigin,
        cleaned.commercialAffiliation,
        cleaned.isVendorContent,
        cleaned.adoptionMaturity,
        cleaned.reportedOutcome,
        cleaned.validationFlags,
        row.id,
      ]
    );
  }

  // 3. Refresh practice-level highest_adoption_stage from validated, deduplicated observations
  const pubRes = await pool.query<{ id: string }>(
    `SELECT id FROM practices WHERE publication_status = 'published'`
  );
  for (const { id: practiceId } of pubRes.rows) {
    const stagesRes = await pool.query<{ adoption_stage: string }>(
      `SELECT o.adoption_stage
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       WHERE po.practice_id = $1
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'`,
      [practiceId]
    );
    let highest = "demonstrated";
    for (const s of stagesRes.rows) {
      if ((STAGE_RANK[s.adoption_stage] ?? 1) > (STAGE_RANK[highest] ?? 1)) {
        highest = s.adoption_stage;
      }
    }
    await pool.query(
      `UPDATE practices SET highest_adoption_stage = $1, updated_at = NOW() WHERE id = $2`,
      [highest, practiceId]
    );
  }

  // 4. Recalculate statistically credible trends with chart-label agreement
  const trendRes = await recalculateAllTrends();

  console.log("\n=== PHASE 1 EVIDENCE REPROCESSING SUMMARY ===");
  console.log(`Observations audited: ${obsRes.rows.length}`);
  console.log(`Unsubstantiated/theoretical outcomes cleared: ${outcomesCleared}`);
  console.log(`Editorial authors/platforms separated from practitioners: ${authorsSeparated}`);
  console.log(`Template/announcement adoption levels capped: ${adoptionCapped}`);
  console.log("Evidence origin distribution:", originCounts);
  console.log("Validation flags triggered:", flagCounts);
  console.log("Trends recalculated:", trendRes);
}

main()
  .catch((err) => {
    console.error("Evidence reprocessing failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
