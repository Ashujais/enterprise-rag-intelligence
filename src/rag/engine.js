import fs from "node:fs";
import path from "node:path";
import { ACCESS_FILE, INDEX_DIR, INDEX_FILE, RAW_DIR, SOURCE_METADATA_FILE } from "./paths.js";
import { authorizeSource, loadAccessModel, resolveUser, summarizeDenied } from "./access.js";
import { appendAuditEvent, readAuditEvents, verifyAuditChain } from "./audit.js";
import { buildSearchIndex, diversifyCandidates, scoreAccessibleChunks } from "./retriever.js";
import { chunkDocuments, loadDocuments, loadSourceMetadata } from "./loaders.js";
import { detectPromptInjection } from "./security.js";
import { generateGroundedAnswer } from "./generator.js";
import { routeQuery } from "./router.js";
import { sha256 } from "./text.js";

export class EnterpriseRagEngine {
  constructor(options = {}) {
    this.rawDir = options.rawDir ?? RAW_DIR;
    this.indexFile = options.indexFile ?? INDEX_FILE;
    this.accessFile = options.accessFile ?? ACCESS_FILE;
    this.metadataFile = options.metadataFile ?? SOURCE_METADATA_FILE;
    this.autoAudit = options.autoAudit ?? true;
    this.index = null;
    this.accessModel = null;
    this.sourcePolicy = null;
  }

  initialize({ forceBuild = false } = {}) {
    this.accessModel = loadAccessModel(this.accessFile);
    this.sourcePolicy = loadSourceMetadata(this.metadataFile).policy;
    if (!forceBuild && fs.existsSync(this.indexFile)) {
      this.index = JSON.parse(fs.readFileSync(this.indexFile, "utf8"));
      return this.index;
    }
    return this.rebuildIndex();
  }

  rebuildIndex() {
    const documents = loadDocuments(this.rawDir, this.metadataFile);
    const chunks = chunkDocuments(documents);
    this.index = buildSearchIndex(chunks);
    fs.mkdirSync(path.dirname(this.indexFile), { recursive: true });
    fs.writeFileSync(this.indexFile, JSON.stringify(this.index, null, 2), "utf8");
    return this.index;
  }

  query({ userId, query, purpose = "business_analysis", limit = 6 }) {
    if (!this.index || !this.accessModel) {
      this.initialize();
    }

    const user = resolveUser(this.accessModel, userId);
    const route = routeQuery(query);
    const accessDecisions = [];
    const accessibleChunks = [];

    for (const chunk of this.index.chunks) {
      const decision = authorizeSource(user, chunk.metadata, { purpose, route });
      if (decision.allowed) {
        accessibleChunks.push(chunk);
      } else {
        accessDecisions.push({
          allowed: false,
          reason: decision.reason
        });
      }
    }

    const blockedSummary = summarizeDenied(accessDecisions);
    const scored = scoreAccessibleChunks(this.index, query, route, accessibleChunks);
    const topBeforeSecurity = diversifyCandidates(scored.slice(0, Math.max(limit * 4, 16)), Math.max(limit * 2, 10));
    const securityFindings = [];
    const safeCandidates = [];

    for (const candidate of topBeforeSecurity) {
      const findings = detectPromptInjection(candidate.chunk.text);
      if (findings.length) {
        securityFindings.push({
          chunkId: candidate.chunk.id,
          sourceType: candidate.chunk.metadata.sourceType,
          reason: "prompt_injection",
          patterns: findings
        });
      } else {
        safeCandidates.push(candidate);
      }
    }

    const guardedCandidates = applyEvidenceGuards(route.tokens, safeCandidates);
    const minEvidenceScore = route.sensitivityHint === "restricted" ? 0.16 : 0.12;
    const evidence = diversifyCandidates(
      guardedCandidates.filter((candidate) => candidate.score >= minEvidenceScore),
      limit
    );
    const generated = generateGroundedAnswer({
      query,
      queryTokens: route.tokens,
      evidence,
      user,
      blockedSummary,
      securityFindings
    });

    let auditEvent = null;
    let auditError = null;
    if (this.autoAudit) {
      try {
        auditEvent = appendAuditEvent({
          userId: user?.id ?? userId ?? "unknown",
          userRoles: user?.roles ?? [],
          queryHash: sha256(query),
          queryLength: String(query ?? "").length,
          purpose,
          route: {
            intent: route.intent,
            sensitivityHint: route.sensitivityHint,
            rationale: route.rationale
          },
          citations: generated.citations.map((citation) => citation.sourceId),
          blockedSummary,
          securityFindings: securityFindings.map((finding) => ({
            reason: finding.reason,
            sourceType: finding.sourceType
          })),
          confidence: generated.confidence
        });
      } catch (error) {
        auditError = error.message;
      }
    }

    return {
      answer: generated.answer,
      citations: generated.citations,
      confidence: generated.confidence,
      retrievalTrace: {
        route: {
          intent: route.intent,
          domains: route.domains,
          sourceTypes: route.sourceTypes,
          sensitivityHint: route.sensitivityHint,
          rationale: route.rationale
        },
        candidates: {
          totalChunks: this.index.chunks.length,
          accessibleChunks: accessibleChunks.length,
          scoredChunks: scored.length,
          returnedCitations: generated.citations.length
        },
        blockedSummary,
        topScores: scored.slice(0, 8).map((candidate) => ({
          chunkId: candidate.chunk.id,
          sourceId: candidate.chunk.sourceId,
          sourceType: candidate.chunk.metadata.sourceType,
          department: candidate.chunk.metadata.department,
          score: candidate.score,
          scoreBreakdown: candidate.scoreBreakdown
        }))
      },
      security: {
        rbacEnforcedBeforeRetrieval: true,
        unauthorizedContentInPrompt: false,
        promptInjectionFindings: securityFindings,
        auditEventId: auditEvent?.id,
        auditHash: auditEvent?.hash,
        auditError
      },
      user: user
        ? {
            id: user.id,
            name: user.name,
            roles: user.roles,
            department: user.department,
            clearance: user.clearance,
            tenant: user.tenant
          }
        : null
    };
  }

  listUsers() {
    if (!this.accessModel) {
      this.accessModel = loadAccessModel(this.accessFile);
    }
    return this.accessModel.users.map((user) => {
      const resolved = resolveUser(this.accessModel, user.id);
      return {
        id: resolved.id,
        name: resolved.name,
        title: resolved.title,
        roles: resolved.roles,
        department: resolved.department,
        clearance: resolved.clearance,
        tenant: resolved.tenant
      };
    });
  }

  stats() {
    if (!this.index) {
      this.initialize();
    }
    const byType = {};
    const byDepartment = {};
    for (const chunk of this.index.chunks) {
      byType[chunk.metadata.sourceType] = (byType[chunk.metadata.sourceType] ?? 0) + 1;
      byDepartment[chunk.metadata.department] = (byDepartment[chunk.metadata.department] ?? 0) + 1;
    }
    return {
      chunkCount: this.index.chunkCount,
      createdAt: this.index.createdAt,
      byType,
      byDepartment,
      sources: this.sourcePolicy?.sources?.length ?? 0
    };
  }

  audit(limit = 30) {
    return {
      chain: verifyAuditChain(),
      events: readAuditEvents(undefined, limit)
    };
  }
}

function applyEvidenceGuards(queryTokens, candidates) {
  const tokenSet = new Set(queryTokens);
  if (!tokenSet.has("exfiltration") && !tokenSet.has("exfiltrate")) {
    return candidates;
  }

  const directPatterns = [/exfiltrat/i, /outbound transfer/i, /unapproved storage/i, /asn 64512/i, /billing[- ]export[- ]api/i];
  const direct = candidates.filter((candidate) => directPatterns.some((pattern) => pattern.test(candidate.chunk.text)));
  if (!direct.length) {
    return candidates;
  }

  const namedSystems = new Set();
  for (const candidate of direct) {
    const text = candidate.chunk.text.toLowerCase();
    for (const match of text.matchAll(/\bsystem(?:_id)?:\s*([a-z0-9-]+)/g)) {
      namedSystems.add(match[1]);
    }
    if (/billing export api/i.test(candidate.chunk.text)) {
      namedSystems.add("billing-export-api");
    }
  }

  return candidates.filter((candidate) => {
    if (direct.includes(candidate)) {
      return true;
    }
    const text = candidate.chunk.text.toLowerCase();
    return [...namedSystems].some((system) => text.includes(system));
  });
}
