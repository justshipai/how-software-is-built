/**
 * Semantic overlapping text chunker for long-form articles, newsletters,
 * READMEs, discussions, and transcripts.
 * Eliminates arbitrary 3,500 / 6,500 character truncation while preserving
 * paragraph/sentence boundaries and cross-chunk context.
 */

export interface TextChunk {
  index: number;
  total: number;
  startOffset: number;
  endOffset: number;
  text: string;
}

export function chunkDocumentText(
  content: string,
  options?: {
    chunkSize?: number;
    overlap?: number;
    maxChunks?: number;
  }
): TextChunk[] {
  const text = content.trim();
  const chunkSize = options?.chunkSize ?? 6500;
  const overlap = options?.overlap ?? 700;
  const maxChunks = options?.maxChunks ?? 8;

  if (text.length === 0) return [];
  if (text.length <= chunkSize) {
    return [{ index: 0, total: 1, startOffset: 0, endOffset: text.length, text }];
  }

  const rawChunks: Array<{ start: number; end: number; text: string }> = [];
  let cursor = 0;

  while (cursor < text.length && rawChunks.length < maxChunks) {
    let end = Math.min(cursor + chunkSize, text.length);

    if (end < text.length) {
      // Prefer breaking on paragraph boundary, then sentence boundary, then space
      const windowStart = cursor + Math.floor(chunkSize * 0.72);
      const slice = text.slice(windowStart, end);
      const paraBreak = slice.lastIndexOf("\n\n");
      const sentBreak = Math.max(
        slice.lastIndexOf(". "),
        slice.lastIndexOf("? "),
        slice.lastIndexOf("! ")
      );
      if (paraBreak !== -1) {
        end = windowStart + paraBreak + 2;
      } else if (sentBreak !== -1) {
        end = windowStart + sentBreak + 2;
      }
    }

    const chunkText = text.slice(cursor, end).trim();
    if (chunkText.length > 0) {
      rawChunks.push({ start: cursor, end, text: chunkText });
    }

    if (end >= text.length) break;
    cursor = Math.max(end - overlap, cursor + Math.floor(chunkSize * 0.5));
  }

  const total = rawChunks.length;
  return rawChunks.map((c, idx) => ({
    index: idx,
    total,
    startOffset: c.start,
    endOffset: c.end,
    text: c.text,
  }));
}

/**
 * Deduplicates observations extracted across overlapping chunks of the same document.
 */
export function deduplicateChunkObservations<
  T extends { practice_candidate: string; supporting_excerpt: string; confidence: number }
>(observations: T[]): T[] {
  const kept: T[] = [];

  for (const obs of observations) {
    const normName = obs.practice_candidate
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const normWords = new Set(normName.split(" ").filter((w) => w.length >= 3));
    const normExcerpt = obs.supporting_excerpt
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .slice(0, 80);

    const dupIdx = kept.findIndex((k) => {
      const kName = k.practice_candidate
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (kName === normName) return true;

      const kExcerpt = k.supporting_excerpt
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .slice(0, 80);
      if (normExcerpt.length >= 35 && kExcerpt === normExcerpt) return true;

      const kWords = new Set(kName.split(" ").filter((w) => w.length >= 3));
      if (normWords.size >= 2 && kWords.size >= 2) {
        let overlap = 0;
        for (const w of normWords) if (kWords.has(w)) overlap++;
        const jaccard = overlap / (normWords.size + kWords.size - overlap);
        if (jaccard >= 0.72) return true;
      }
      return false;
    });

    if (dupIdx === -1) {
      kept.push(obs);
    } else if (obs.confidence > kept[dupIdx].confidence) {
      kept[dupIdx] = obs;
    }
  }

  return kept;
}
