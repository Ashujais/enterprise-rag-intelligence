import path from "node:path";

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.join(ROOT_DIR, "data");
export const RAW_DIR = path.join(DATA_DIR, "raw");
export const POLICY_DIR = path.join(DATA_DIR, "policies");
export const INDEX_DIR = path.join(DATA_DIR, "index");
export const AUDIT_DIR = path.join(DATA_DIR, "audit");
export const INDEX_FILE = path.join(INDEX_DIR, "enterprise-index.json");
export const ACCESS_FILE = path.join(POLICY_DIR, "access-control.json");
export const SOURCE_METADATA_FILE = path.join(POLICY_DIR, "source-metadata.json");

export function toPortablePath(value) {
  return value.split(path.sep).join("/");
}
