import fs from "node:fs";
import { ACCESS_FILE } from "./paths.js";

export const SENSITIVITY_RANK = {
  public: 0,
  internal: 1,
  confidential: 2,
  restricted: 3,
  secret: 4
};

const PRIVILEGED_CROSS_DEPARTMENT_ROLES = new Set([
  "executive",
  "compliance_officer",
  "security_analyst"
]);

export function loadAccessModel(file = ACCESS_FILE) {
  if (!fs.existsSync(file)) {
    throw new Error(`Access-control file not found: ${file}`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function resolveUser(accessModel, userId) {
  const raw = accessModel.users.find((user) => user.id === userId);
  if (!raw) {
    return null;
  }

  const roleRecords = raw.roles.map((role) => accessModel.roles[role] ?? {});
  const clearance = maxSensitivity([raw.clearance, ...roleRecords.map((role) => role.clearance)]);
  const departments = new Set([raw.department, ...roleRecords.flatMap((role) => role.departments ?? [])]);
  const allowedPurposes = new Set(roleRecords.flatMap((role) => role.allowedPurposes ?? []));
  const piiAccess = Boolean(raw.piiAccess || roleRecords.some((role) => role.piiAccess));
  const legalHoldAccess = Boolean(raw.legalHoldAccess || roleRecords.some((role) => role.legalHoldAccess));
  const globalAccess = Boolean(raw.globalAccess || roleRecords.some((role) => role.globalAccess));

  return {
    ...raw,
    clearance,
    departments: [...departments].filter(Boolean),
    allowedPurposes: [...allowedPurposes],
    piiAccess,
    legalHoldAccess,
    globalAccess
  };
}

export function authorizeSource(user, metadata, context = {}) {
  if (!user) {
    return deny("unknown_user", "User identity was not found.");
  }

  const controls = [];
  const roles = new Set(user.roles ?? []);
  const sourceSensitivity = metadata.sensitivity ?? "internal";
  const userClearance = user.clearance ?? "internal";

  if ((SENSITIVITY_RANK[sourceSensitivity] ?? 1) > (SENSITIVITY_RANK[userClearance] ?? 1)) {
    return deny("clearance", "User clearance is lower than source sensitivity.");
  }
  controls.push("clearance");

  if (metadata.tenant && metadata.tenant !== "global" && metadata.tenant !== user.tenant && !user.globalAccess) {
    return deny("tenant", "Source belongs to a different tenant.");
  }
  controls.push("tenant");

  if (intersects(metadata.deniedRoles, user.roles)) {
    return deny("denied_role", "User role is explicitly denied.");
  }

  if (Array.isArray(metadata.allowedRoles) && !metadata.allowedRoles.includes("*") && !intersects(metadata.allowedRoles, user.roles)) {
    return deny("role", "User role is not allowed for this source.");
  }
  controls.push("role");

  const allowedDepartments = metadata.allowedDepartments ?? [metadata.department ?? "*"];
  const crossDepartment = user.roles.some((role) => PRIVILEGED_CROSS_DEPARTMENT_ROLES.has(role));
  if (!allowedDepartments.includes("*") && !allowedDepartments.includes(user.department) && !crossDepartment) {
    return deny("department", "User department lacks need-to-know access.");
  }
  controls.push("department");

  if (metadata.pii && !user.piiAccess) {
    return deny("pii", "Source contains PII and user lacks PII privilege.");
  }
  controls.push("pii");

  if (metadata.legalHold && !user.legalHoldAccess) {
    return deny("legal_hold", "Source is under legal hold.");
  }
  controls.push("legal_hold");

  if (
    context.purpose &&
    user.allowedPurposes.length &&
    !user.allowedPurposes.includes("*") &&
    !user.allowedPurposes.includes(context.purpose)
  ) {
    return deny("purpose", "Query purpose is not allowed for this user.");
  }
  controls.push("purpose");

  return {
    allowed: true,
    reason: "allowed",
    controls
  };
}

export function summarizeDenied(decisions) {
  const summary = {};
  for (const decision of decisions) {
    if (decision.allowed) {
      continue;
    }
    summary[decision.reason] = (summary[decision.reason] ?? 0) + 1;
  }
  return summary;
}

function deny(reason, message) {
  return {
    allowed: false,
    reason,
    message,
    controls: []
  };
}

function intersects(left = [], right = []) {
  const rightSet = new Set(right);
  return left.some((value) => rightSet.has(value));
}

function maxSensitivity(values) {
  return values
    .filter(Boolean)
    .sort((left, right) => (SENSITIVITY_RANK[right] ?? 0) - (SENSITIVITY_RANK[left] ?? 0))[0] ?? "internal";
}
