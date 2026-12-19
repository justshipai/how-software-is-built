import { Suspense } from "react";
import type { Metadata } from "next";
import { listPractices } from "@/lib/queries";
import { ExploreClient } from "@/components/ExploreClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore practices",
  description:
    "Search and filter the complete database of granular, emerging software development practices across product, design, and engineering.",
};

export default async function ExplorePage() {
  const initial = await listPractices({
    sort: "momentum",
    limit: 100,
    includeDrafts: true,
  });

  return (
    <div className="hs-container">
      <div style={{ marginBottom: "20px" }}>
        <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
          Explore practices
        </h1>
        <p className="hs-hero-sub" style={{ marginBottom: 0 }}>
          Filter by discipline, trend stage, adoption evidence level, or
          technology type—or search semantically by workflow, input, or problem.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="hs-sheet hs-sheet-pad">Loading practice database…</div>
        }
      >
        <ExploreClient
          initialPractices={initial.items}
          initialTotal={initial.total}
        />
      </Suspense>
    </div>
  );
}
