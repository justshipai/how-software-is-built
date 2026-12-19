import { Suspense } from "react";
import type { Metadata } from "next";
import { listPractices } from "@/lib/queries";
import { ExploreClient } from "@/components/ExploreClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore practices",
  description:
    "Browse and search real ways product managers, designers and engineers are changing how software is built.",
};

export default async function ExplorePage() {
  const initial = await listPractices({
    sort: "evidenced",
    limit: 100,
  });

  return (
    <div className="hs-container">
      <div style={{ marginBottom: "20px" }}>
        <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
          Explore practices
        </h1>
        <p className="hs-hero-sub" style={{ marginBottom: 0 }}>
          Filter by discipline or usage evidence, or search by activity, workflow
          or tool.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="hs-sheet hs-sheet-pad">Loading practices...</div>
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
