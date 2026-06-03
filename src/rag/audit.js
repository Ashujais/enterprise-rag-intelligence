import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { AUDIT_DIR } from "./paths.js";
import { sha256, stableStringify } from "./text.js";

export const AUDIT_FILE = path.join(AUDIT_DIR, "audit.log.jsonl");

export function appendAuditEvent(event, file = AUDIT_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const previousHash = readLastHash(file);
  const body = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    previousHash,
    ...event
  };
  const hash = sha256(stableStringify(body));
  const record = { ...body, hash };
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

export function readAuditEvents(file = AUDIT_FILE, limit = 50) {
  if (!fs.existsSync(file)) {
    return [];
  }
  const lines = fs
    .readFileSync(file, "utf8")
    .split(/\n/)
    .filter(Boolean);
  return lines.slice(-limit).map((line) => JSON.parse(line));
}

export function verifyAuditChain(file = AUDIT_FILE) {
  if (!fs.existsSync(file)) {
    return { valid: true, events: 0 };
  }

  const records = fs
    .readFileSync(file, "utf8")
    .split(/\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  let expectedPrevious = "GENESIS";
  for (const record of records) {
    const { hash, ...body } = record;
    const expectedHash = sha256(stableStringify(body));
    if (record.previousHash !== expectedPrevious || hash !== expectedHash) {
      return { valid: false, events: records.length, failedEventId: record.id };
    }
    expectedPrevious = hash;
  }
  return { valid: true, events: records.length };
}

function readLastHash(file) {
  if (!fs.existsSync(file)) {
    return "GENESIS";
  }
  const lines = fs
    .readFileSync(file, "utf8")
    .split(/\n/)
    .filter(Boolean);
  if (!lines.length) {
    return "GENESIS";
  }
  return JSON.parse(lines.at(-1)).hash;
}
