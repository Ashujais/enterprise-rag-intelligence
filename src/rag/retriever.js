import { cosineSimilarity, hashedVector, tokenize } from "./text.js";
import { routeBoost } from "./router.js";

const VECTOR_DIMENSIONS = 384;

export function buildSearchIndex(chunks) {
  const indexedChunks = [];
  const documentFrequency = {};
  let totalLength = 0;

  for (const chunk of chunks) {
    const tokens = tokenize(`${chunk.metadata.title} ${chunk.metadata.department} ${chunk.text}`);
    const uniqueTokens = new Set(tokens);
    for (const token of uniqueTokens) {
      documentFrequency[token] = (documentFrequency[token] ?? 0) + 1;
    }
    totalLength += tokens.length;

    const tokenCounts = {};
    for (const token of tokens) {
      tokenCounts[token] = (tokenCounts[token] ?? 0) + 1;
    }

    indexedChunks.push({
      ...chunk,
      tokens,
      tokenCounts,
      tokenLength: tokens.length,
      vector: hashedVector(tokens, VECTOR_DIMENSIONS)
    });
  }

  return {
    version: 1,
    createdAt: new Date().toISOString(),
    dimensions: VECTOR_DIMENSIONS,
    chunkCount: indexedChunks.length,
    avgDocumentLength: totalLength / Math.max(1, indexedChunks.length),
    documentFrequency,
    chunks: indexedChunks
  };
}

export function scoreAccessibleChunks(index, query, route, chunks) {
  const queryTokens = route.tokens.length ? route.tokens : tokenize(query);
  const queryVector = hashedVector(queryTokens, index.dimensions ?? VECTOR_DIMENSIONS);
  const raw = chunks.map((chunk) => {
    const bm25 = bm25Score(index, chunk, queryTokens);
    const semantic = Math.max(0, cosineSimilarity(queryVector, chunk.vector));
    const routed = routeBoost(route, chunk.metadata);
    const recency = recencyBoost(chunk.metadata.timestamp);
    const lexical = 1 - Math.exp(-bm25 / 3);
    const finalScore = semantic * 0.4 + lexical * 0.36 + routed * 0.18 + recency * 0.06;

    return {
      chunk,
      score: Number(finalScore.toFixed(6)),
      scoreBreakdown: {
        semantic: Number(semantic.toFixed(4)),
        lexical: Number(lexical.toFixed(4)),
        route: Number(routed.toFixed(4)),
        recency: Number(recency.toFixed(4)),
        bm25: Number(bm25.toFixed(4))
      }
    };
  });

  return raw
    .filter((candidate) => candidate.score > 0.055)
    .sort((left, right) => right.score - left.score);
}

export function diversifyCandidates(candidates, limit = 6) {
  const selected = [];
  const sourceCounts = new Map();
  const typeCounts = new Map();

  for (const candidate of candidates) {
    const sourceId = candidate.chunk.sourceId;
    const sourceType = candidate.chunk.metadata.sourceType;
    const sourceCount = sourceCounts.get(sourceId) ?? 0;
    const typeCount = typeCounts.get(sourceType) ?? 0;

    if (sourceCount >= 2 && selected.length >= Math.ceil(limit / 2)) {
      continue;
    }
    if (typeCount >= 3 && selected.length >= Math.ceil(limit / 2)) {
      continue;
    }

    selected.push(candidate);
    sourceCounts.set(sourceId, sourceCount + 1);
    typeCounts.set(sourceType, typeCount + 1);

    if (selected.length >= limit) {
      break;
    }
  }

  return selected;
}

function bm25Score(index, chunk, queryTokens) {
  const k1 = 1.45;
  const b = 0.72;
  const totalDocs = index.chunkCount || index.chunks.length;
  const avgLength = index.avgDocumentLength || 1;
  let score = 0;

  for (const token of new Set(queryTokens)) {
    const frequency = chunk.tokenCounts[token] ?? 0;
    if (!frequency) {
      continue;
    }

    const documentFrequency = index.documentFrequency[token] ?? 0;
    const idf = Math.log(1 + (totalDocs - documentFrequency + 0.5) / (documentFrequency + 0.5));
    const denominator = frequency + k1 * (1 - b + b * (chunk.tokenLength / avgLength));
    score += idf * ((frequency * (k1 + 1)) / denominator);
  }

  return score;
}

function recencyBoost(timestamp) {
  if (!timestamp) {
    return 0;
  }
  const time = Date.parse(timestamp);
  if (Number.isNaN(time)) {
    return 0;
  }

  const days = (Date.now() - time) / 86_400_000;
  if (days < 0) return 0.06;
  if (days <= 30) return 0.1;
  if (days <= 90) return 0.07;
  if (days <= 180) return 0.04;
  return 0.01;
}
