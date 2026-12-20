# Builder Trends

Discover tools, techniques and ways of building software. The catalogue distinguishes emerging trends with corroborated traction from early signals with a concrete reason to watch. Each entry includes independently reviewed evidence and direct links to primary material.

## Research on the VM

Use Node 24 and the pnpm version in `package.json`. Store credentials in the existing VM secret environment or an ignored `.env.local` file. `.env.example` lists the variables. Use a dedicated database for the new catalogue. The application tables created by `pnpm db:migrate` use plain PostgreSQL. Legacy migrations are kept for recovery.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm research initial
```

Daily follow-up is `pnpm research daily`. Pass a previous UTC date to resume a failed daily run. The initial run resumes under a single run ID. The initial pass uses X full-archive search over 30 days and the daily pass uses recent search. X supplies outbound leads without storing posts or engagement. Exa and GitHub supply independent primary evidence. X reads and their maximum expected charge are reserved before requests. Model and Exa usage are recorded separately.

`pnpm snapshot:export` writes the approved public catalogue to `data/trends-snapshot.json`. It rejects an empty or unsupported export before replacing a prior file. Research and export leave Cloud Run traffic untouched. The previous corpus is archived in `data/archive/`.

## Preview and cutover

Use `DATA_MODE=snapshot pnpm dev` to preview an exported catalogue. Build the included Dockerfile for the Cloud Run revision. It requires the generated catalogue. Verify that the catalogue appears at `.next/standalone/data/trends-snapshot.json`. Keep the existing revision on production traffic until the new revision passes its smoke tests.

The public snapshot contains only published entries, evidence, measurements, redirects and search vectors. Search covers titles, aliases, entities, linked resources and evidence context. An optional Cloud Run OpenAI embedding key enables query vector matching. Keyword and named-entity search work without credentials. Configure the model and X/Exa credentials on the VM only.

Schedule the daily research command on the VM after the first sweep completes. Give snapshot export and Cloud Run traffic promotion their own steps so an unsuccessful run cannot publish an empty page. Set up the existing database backup or a restricted `pg_dump` before cutover.

## Verify

```sh
pnpm lint
TEST_DATABASE_URL=postgresql://user:password@localhost:5432/builder_test pnpm test
pnpm build
```

Use a disposable PostgreSQL database for integration tests. Providers are stubbed during tests. See [X API pricing](https://docs.x.com/x-api/getting-started/pricing) and [X Developer Policy](https://docs.x.com/developer-terms/policy).
