import { execFileSync } from "node:child_process";
import { validatePublishedDate } from "@/pipeline/text-utils";
import type { RawDocument, SourceAdapter, SourceRow } from "./types";

interface GitHubRepoItem {
  id: number;
  full_name: string;
  name: string;
  html_url: string;
  description: string | null;
  topics?: string[];
  stargazers_count: number;
  language: string | null;
  created_at: string;
  pushed_at: string;
  owner?: {
    login?: string;
    type?: string;
  };
}

interface GitHubSearchResponse {
  items?: GitHubRepoItem[];
}

function resolveGitHubToken(): string | null {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    const token = execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      timeout: 5_000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return token || null;
  } catch {
    return null;
  }
}

async function fetchRepoReadme(
  fullName: string,
  headers: Record<string, string>
): Promise<string> {
  try {
    const res = await fetch(`https://api.github.com/repos/${fullName}/readme`, {
      headers: {
        ...headers,
        Accept: "application/vnd.github.raw+json",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return "";
    const text = await res.text();
    return text.slice(0, 6000);
  } catch {
    return "";
  }
}

export const githubAdapter: SourceAdapter = {
  family: "github",

  async fetchDocuments(source: SourceRow, options?: { limitPerQuery?: number }): Promise<RawDocument[]> {
    const queries = Array.isArray(source.config.queries)
      ? (source.config.queries as string[])
      : [];
    const perPage = Math.min(options?.limitPerQuery ?? 8, 25);
    const token = resolveGitHubToken();

    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "HowSoftwareIsBuilt/0.1",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const docs: RawDocument[] = [];
    const seen = new Set<number>();

    for (const q of queries) {
      const url = new URL(`${source.base_url}/search/repositories`);
      url.searchParams.set("q", `${q} stars:>=5`);
      url.searchParams.set("sort", "updated");
      url.searchParams.set("order", "desc");
      url.searchParams.set("per_page", String(perPage));

      const res = await fetch(url.toString(), {
        headers,
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) continue;

      const data = (await res.json()) as GitHubSearchResponse;
      for (const repo of data.items ?? []) {
        if (seen.has(repo.id)) continue;
        seen.add(repo.id);

        const readme = await fetchRepoReadme(repo.full_name, headers);
        const isSkillRepo =
          /skill\.md|agent-skill|claude-skill|mcp|workflow/i.test(
            `${repo.full_name} ${repo.description ?? ""} ${(repo.topics ?? []).join(" ")} ${readme.slice(0, 500)}`
          );

        const contentParts = [
          `Repository: ${repo.full_name}`,
          repo.description ? `Description: ${repo.description}` : null,
          repo.topics?.length ? `Topics: ${repo.topics.join(", ")}` : null,
          `Stars: ${repo.stargazers_count} | Language: ${repo.language ?? "Unknown"}`,
          readme ? `\nREADME excerpt:\n${readme}` : null,
        ].filter(Boolean);

        let publishedAt: Date | null = null;
        try {
          publishedAt = validatePublishedDate(repo.created_at);
        } catch {
          publishedAt = null;
        }

        docs.push({
          externalId: `gh-repo-${repo.id}`,
          originalUrl: repo.html_url,
          canonicalUrl: repo.html_url,
          title: `${repo.full_name}${repo.description ? ` — ${repo.description}` : ""}`.slice(0, 200),
          authorHandle: repo.owner?.login ?? null,
          organisationName: repo.owner?.type === "Organization" ? (repo.owner.login ?? null) : null,
          sourceType: isSkillRepo ? "skill_file" : "repository",
          publishedAt,
          contentText: contentParts.join("\n"),
          metadata: {
            query: q,
            fullName: repo.full_name,
            stars: repo.stargazers_count,
            language: repo.language,
            topics: repo.topics ?? [],
            pushedAt: repo.pushed_at,
          },
        });
      }
    }

    return docs;
  },
};
