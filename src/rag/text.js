import crypto from "node:crypto";

export const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "how",
  "in",
  "into",
  "is",
  "it",
  "of",
  "on",
  "or",
  "our",
  "show",
  "summarize",
  "tell",
  "that",
  "the",
  "their",
  "this",
  "to",
  "what",
  "when",
  "where",
  "which",
  "with"
]);

export function normalizeText(value) {
  return String(value ?? "")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function tokenize(value) {
  const matches = normalizeText(value)
    .toLowerCase()
    .match(/[a-z0-9][a-z0-9._:/-]{1,}/g);

  if (!matches) {
    return [];
  }

  return matches
    .map((token) => token.replace(/^[-_:/]+|[-_:/]+$/g, ""))
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

export function unique(values) {
  return [...new Set(values)];
}

export function splitSentences(value) {
  return normalizeText(value)
    .replace(/\n+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export function stableHash(value) {
  let hash = 2166136261;
  const input = String(value);
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function hashedVector(tokens, dimensions = 384) {
  const vector = Array(dimensions).fill(0);
  for (const token of tokens) {
    const hash = stableHash(token);
    const index = hash % dimensions;
    const sign = hash & 1 ? 1 : -1;
    vector[index] += sign;
  }
  return normalizeVector(vector);
}

export function normalizeVector(vector) {
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (!magnitude) {
    return vector;
  }
  return vector.map((value) => Number((value / magnitude).toFixed(6)));
}

export function cosineSimilarity(left, right) {
  const length = Math.min(left.length, right.length);
  let score = 0;
  for (let i = 0; i < length; i += 1) {
    score += left[i] * right[i];
  }
  return score;
}

export function bestSentence(text, queryTokens) {
  const querySet = new Set(queryTokens);
  const sentences = splitSentences(text);
  let best = "";
  let bestScore = -1;

  for (const sentence of sentences) {
    const tokens = tokenize(sentence);
    const tokenSet = new Set(tokens);
    let overlap = 0;
    for (const token of querySet) {
      if (tokenSet.has(token)) {
        overlap += 1;
      }
    }
    const density = overlap / Math.max(1, Math.sqrt(tokens.length));
    const score = density + Math.min(0.15, sentence.length / 2000);
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  }

  return best || sentences[0] || normalizeText(text).slice(0, 320);
}

export function truncate(value, maxLength = 320) {
  const text = normalizeText(value);
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength - 1).trim()}...`;
}

export function flattenRecord(value, prefix = "") {
  if (value === null || value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => flattenRecord(item, `${prefix}${index}.`));
  }
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([key, inner]) => flattenRecord(inner, `${prefix}${key}.`));
  }
  return [`${prefix.replace(/\.$/, "")}: ${String(value)}`];
}

export function redactPII(value) {
  return String(value ?? "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[redacted-ssn]")
    .replace(/\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, "[redacted-phone]");
}

export function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export function stableStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(",")}}`;
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
