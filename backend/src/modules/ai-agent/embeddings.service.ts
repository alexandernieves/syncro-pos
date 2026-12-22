import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EmbeddingsService {
  private readonly logger = new Logger('EmbeddingsService');
  private readonly openrouterApiKey: string;
  private chunksCache: { at: number; rows: { content: string; topic: string; embedding: string | null }[] } | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    this.openrouterApiKey = (this.config.get<string>('OPENROUTER_API_KEY') || process.env.OPENROUTER_API_KEY || '').trim();
  }

  /**
   * Generate an embedding vector for a given text using OpenRouter (strict 2.5s timeout).
   * Immediately returns null when no key is configured so voice commands never stall.
   */
  async embed(text: string): Promise<number[] | null> {
    if (!this.openrouterApiKey) return null;
    try {
      const response = await fetch('https://openrouter.ai/api/v1/embeddings', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.openrouterApiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://syncropos.com',
          'X-Title': 'Syncro POS AI Agent',
        },
        body: JSON.stringify({
          model: 'openai/text-embedding-3-small',
          input: text,
        }),
        signal: AbortSignal.timeout(2_500),
      });

      if (!response.ok) {
        this.logger.warn(`Embedding API failed: ${response.status} — using keyword fallback`);
        return null;
      }

      const data = await response.json();
      return data?.data?.[0]?.embedding ?? null;
    } catch (err: any) {
      this.logger.warn(`Embedding error: ${err?.message || err} — using keyword fallback`);
      return null;
    }
  }

  cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0;
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom === 0 ? 0 : dot / denom;
  }

  private async getChunks() {
    if (this.chunksCache && Date.now() - this.chunksCache.at < 60_000) {
      return this.chunksCache.rows;
    }
    const rows = await this.prisma.knowledgeChunk.findMany({
      select: { content: true, topic: true, embedding: true },
    });
    this.chunksCache = { at: Date.now(), rows };
    return rows;
  }

  /**
   * Find the top-K most relevant knowledge chunks for a query.
   * Voice mode skips external embedding calls so lookups stay <1ms.
   */
  async searchRelevantChunks(
    query: string,
    topK = 3,
    options?: { skipSemantic?: boolean },
  ): Promise<{ content: string; topic: string }[]> {
    const allChunks = await this.getChunks();
    if (allChunks.length === 0) return [];

    if (!options?.skipSemantic && this.openrouterApiKey) {
      const queryEmbedding = await this.embed(query);
      if (queryEmbedding) {
        const scored = allChunks
          .filter((c) => c.embedding)
          .map((chunk) => {
            try {
              const chunkVec = JSON.parse(chunk.embedding!) as number[];
              return { chunk, score: this.cosineSimilarity(queryEmbedding, chunkVec) };
            } catch {
              return { chunk, score: 0 };
            }
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, topK);

        if (scored.length > 0) {
          return scored.map((s) => ({ content: s.chunk.content, topic: s.chunk.topic }));
        }
      }
    }

    const queryWords = query.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const scored = allChunks.map((chunk) => {
      const text = chunk.content.toLowerCase();
      const score = queryWords.reduce((acc, word) => acc + (text.includes(word) ? 1 : 0), 0);
      return { chunk, score };
    });

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, topK)
      .map((s) => ({ content: s.chunk.content, topic: s.chunk.topic }));
  }
}
