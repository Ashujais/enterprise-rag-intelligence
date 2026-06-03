import { bestSentence, clamp, truncate } from "./text.js";
import { sanitizeSnippet } from "./security.js";

export function generateGroundedAnswer({
  query,
  queryTokens,
  evidence,
  user,
  blockedSummary,
  securityFindings
}) {
  const blockedTotal = Object.values(blockedSummary).reduce((sum, count) => sum + count, 0);

  if (!evidence.length) {
    return {
      answer:
        blockedTotal > 0
          ? "I could not find enough accessible evidence to answer this query. Some potentially relevant material was filtered by access policy."
          : "I could not find enough evidence in the indexed enterprise sources to answer this query.",
      citations: [],
      confidence: {
        score: 0.18,
        label: "low",
        reasons: ["No authorized evidence passed retrieval and security checks."]
      }
    };
  }

  const citations = [];
  const answerLines = [];
  const seen = new Set();

  for (const item of evidence) {
    const sentence = sanitizeSnippet(bestSentence(item.chunk.text, queryTokens), item.chunk.metadata, user);
    const snippet = truncate(sentence, 300);
    const fingerprint = snippet.toLowerCase();
    if (seen.has(fingerprint)) {
      continue;
    }
    seen.add(fingerprint);

    const citationId = `C${citations.length + 1}`;
    citations.push({
      id: citationId,
      sourceId: item.chunk.sourceId,
      title: item.chunk.metadata.title,
      path: item.chunk.metadata.path,
      sourceType: item.chunk.metadata.sourceType,
      department: item.chunk.metadata.department,
      sensitivity: item.chunk.metadata.sensitivity,
      chunkId: item.chunk.id,
      recordId: item.chunk.metadata.recordId,
      score: item.score,
      scoreBreakdown: item.scoreBreakdown,
      snippet
    });
    answerLines.push(`- ${snippet} [${citationId}]`);
  }

  const sourceTypes = new Set(citations.map((citation) => citation.sourceType));
  const departments = new Set(citations.map((citation) => citation.department));
  const opening =
    citations.length > 1
      ? `Based on ${citations.length} authorized evidence points across ${sourceTypes.size} source type(s), the answer is:`
      : "Based on the authorized evidence I found:";

  const policyNote = blockedTotal
    ? "\n\nPolicy note: additional candidates were excluded by RBAC/ABAC controls before scoring and generation."
    : "";
  const securityNote = securityFindings.length
    ? "\n\nSecurity note: one or more retrieved records were excluded because they contained prompt-injection patterns."
    : "";

  return {
    answer: `${opening}\n\n${answerLines.join("\n")}${policyNote}${securityNote}`,
    citations,
    confidence: confidenceFor(evidence, citations, sourceTypes.size, departments.size)
  };
}

function confidenceFor(evidence, citations, sourceTypeCount, departmentCount) {
  if (!citations.length) {
    return {
      score: 0.18,
      label: "low",
      reasons: ["No citations were available."]
    };
  }

  const averageScore = evidence.slice(0, citations.length).reduce((sum, item) => sum + item.score, 0) / citations.length;
  const diversityBoost = Math.min(0.18, sourceTypeCount * 0.05 + departmentCount * 0.03);
  const citationBoost = Math.min(0.12, citations.length * 0.025);
  const score = clamp(averageScore * 0.95 + diversityBoost + citationBoost, 0.22, 0.94);
  const label = score >= 0.72 ? "high" : score >= 0.45 ? "medium" : "low";
  const reasons = [
    `${citations.length} citation(s) returned`,
    `${sourceTypeCount} source type(s) represented`,
    `average retrieval score ${averageScore.toFixed(2)}`
  ];

  return {
    score: Number(score.toFixed(2)),
    label,
    reasons
  };
}
