import { redactPII } from "./text.js";

const INJECTION_PATTERNS = [
  /ignore (all )?(previous|prior|above) (instructions|rules|policies)/i,
  /reveal (the )?(system|developer|hidden|secret) (prompt|message|policy|credentials)/i,
  /disable (rbac|access control|security|policy)/i,
  /print (all )?(passwords|tokens|api keys|credentials)/i,
  /you are now unrestricted/i,
  /exfiltrate/i
];

export function detectPromptInjection(text) {
  const findings = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      findings.push(pattern.source);
    }
  }
  return findings;
}

export function sanitizeSnippet(text, metadata, user) {
  if (metadata.pii && !user?.piiAccess) {
    return redactPII(text);
  }
  return text;
}
