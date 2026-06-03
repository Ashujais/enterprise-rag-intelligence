import fs from "node:fs";
import path from "node:path";
import { RAW_DIR, SOURCE_METADATA_FILE, toPortablePath } from "./paths.js";
import { flattenRecord, normalizeText, stableHash } from "./text.js";

export function loadSourceMetadata(file = SOURCE_METADATA_FILE) {
  if (!fs.existsSync(file)) {
    throw new Error(`Source metadata file not found: ${file}`);
  }

  const policy = JSON.parse(fs.readFileSync(file, "utf8"));
  const byPath = new Map();
  for (const source of policy.sources ?? []) {
    byPath.set(source.path, source);
  }
  return { policy, byPath };
}

export function loadDocuments(rawDir = RAW_DIR, metadataFile = SOURCE_METADATA_FILE) {
  const { byPath } = loadSourceMetadata(metadataFile);
  const files = listFiles(rawDir);
  const documents = [];

  for (const file of files) {
    const relativePath = toPortablePath(path.relative(path.dirname(rawDir), file));
    const rawRelativePath = toPortablePath(path.relative(rawDir, file));
    const metadata =
      byPath.get(relativePath) ??
      byPath.get(`raw/${rawRelativePath}`) ??
      inferMetadata(relativePath, file);

    const extension = path.extname(file).toLowerCase();
    if (extension === ".csv") {
      documents.push(...loadCsv(file, metadata, relativePath));
    } else if (extension === ".sql") {
      documents.push(...loadSql(file, metadata, relativePath));
    } else if (extension === ".jsonl") {
      documents.push(...loadJsonl(file, metadata, relativePath));
    } else if (extension === ".json") {
      documents.push(...loadJson(file, metadata, relativePath));
    } else if (extension === ".pdf") {
      documents.push(loadTextDocument(file, metadata, relativePath, extractSyntheticPdfText));
    } else if (extension === ".md") {
      documents.push(loadTextDocument(file, metadata, relativePath, stripMarkdown));
    } else if ([".txt", ".log"].includes(extension)) {
      documents.push(loadTextDocument(file, metadata, relativePath, (value) => value));
    }
  }

  return documents.filter((document) => normalizeText(document.content));
}

export function chunkDocuments(documents, options = {}) {
  const maxLength = options.maxLength ?? 900;
  const overlap = options.overlap ?? 140;
  const chunks = [];

  for (const document of documents) {
    const text = normalizeText(document.content);
    if (!text) {
      continue;
    }

    if (text.length <= maxLength || document.structured) {
      chunks.push(makeChunk(document, text, 0, 0));
      continue;
    }

    let offset = 0;
    let index = 0;
    while (offset < text.length) {
      let end = Math.min(text.length, offset + maxLength);
      if (end < text.length) {
        const paragraphBreak = text.lastIndexOf("\n\n", end);
        const sentenceBreak = text.lastIndexOf(". ", end);
        if (paragraphBreak > offset + 320) {
          end = paragraphBreak;
        } else if (sentenceBreak > offset + 320) {
          end = sentenceBreak + 1;
        }
      }

      const chunkText = text.slice(offset, end);
      chunks.push(makeChunk(document, chunkText, index, offset));
      if (end >= text.length) {
        break;
      }
      offset = Math.max(end - overlap, offset + 1);
      index += 1;
    }
  }

  return chunks;
}

function makeChunk(document, text, index, offset) {
  return {
    id: `${document.id}#${index}`,
    documentId: document.id,
    sourceId: document.metadata.sourceId,
    chunkIndex: index,
    charStart: offset,
    text: normalizeText(text),
    metadata: document.metadata
  };
}

function loadTextDocument(file, metadata, relativePath, extractor) {
  const raw = fs.readFileSync(file, "utf8");
  return {
    id: documentId(relativePath),
    path: relativePath,
    content: extractor(raw),
    metadata: normalizeMetadata(metadata, relativePath)
  };
}

function loadCsv(file, metadata, relativePath) {
  const lines = fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim());

  if (!lines.length) {
    return [];
  }

  const headers = splitCsvLine(lines[0]);
  return lines.slice(1).map((line, index) => {
    const values = splitCsvLine(line);
    const row = Object.fromEntries(headers.map((header, column) => [header, values[column] ?? ""]));
    const content = [
      `${metadata.title ?? path.basename(file)} row ${index + 1}.`,
      ...Object.entries(row).map(([key, value]) => `${key}: ${value}.`)
    ].join(" ");
    return {
      id: `${documentId(relativePath)}:row-${index + 1}`,
      path: relativePath,
      structured: true,
      content,
      metadata: normalizeMetadata(
        {
          ...metadata,
          recordId: row.id ?? row.employee_id ?? row.account_id ?? row.ticket_id ?? `row-${index + 1}`,
          row
        },
        relativePath
      )
    };
  });
}

function loadSql(file, metadata, relativePath) {
  const sql = fs.readFileSync(file, "utf8");
  const documents = [];
  const insertPattern = /INSERT\s+INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)\s*VALUES\s*\((.*?)\);/gis;
  let match;
  let index = 0;

  while ((match = insertPattern.exec(sql))) {
    const [, table, columnSource, valueSource] = match;
    const columns = columnSource.split(",").map((column) => column.trim().replace(/[`"\[\]]/g, ""));
    const values = splitSqlValues(valueSource);
    const row = Object.fromEntries(columns.map((column, columnIndex) => [column, values[columnIndex] ?? ""]));
    index += 1;
    const content = [
      `${metadata.title ?? table} SQL record ${index} from table ${table}.`,
      ...Object.entries(row).map(([key, value]) => `${key}: ${value}.`)
    ].join(" ");
    documents.push({
      id: `${documentId(relativePath)}:sql-${index}`,
      path: relativePath,
      structured: true,
      content,
      metadata: normalizeMetadata(
        {
          ...metadata,
          table,
          recordId: row.id ?? row.control_id ?? row.system_id ?? `sql-${index}`,
          row
        },
        relativePath
      )
    });
  }

  return documents;
}

function loadJsonl(file, metadata, relativePath) {
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => jsonRecordToDocument(JSON.parse(line), metadata, relativePath, index));
}

function loadJson(file, metadata, relativePath) {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const records = Array.isArray(parsed) ? parsed : parsed.records ?? [parsed];
  return records.map((record, index) => jsonRecordToDocument(record, metadata, relativePath, index));
}

function jsonRecordToDocument(record, metadata, relativePath, index) {
  return {
    id: `${documentId(relativePath)}:json-${index + 1}`,
    path: relativePath,
    structured: true,
    content: `${metadata.title ?? "JSON record"} event ${index + 1}. ${flattenRecord(record).join(". ")}.`,
    metadata: normalizeMetadata(
      {
        ...metadata,
        recordId: record.id ?? record.alert_id ?? record.event_id ?? `json-${index + 1}`,
        timestamp: record.timestamp ?? record.time,
        row: record
      },
      relativePath
    )
  };
}

function extractSyntheticPdfText(raw) {
  const lines = [];
  const textOperatorPattern = /\(([^()]*(?:\\.[^()]*)*)\)\s*Tj/g;
  let match;
  while ((match = textOperatorPattern.exec(raw))) {
    lines.push(
      match[1]
        .replace(/\\\(/g, "(")
        .replace(/\\\)/g, ")")
        .replace(/\\\\/g, "\\")
    );
  }

  if (lines.length) {
    return lines.join("\n");
  }

  return raw.replace(/[^\x20-\x7E\n]/g, " ");
}

function stripMarkdown(raw) {
  return raw
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\[(.*?)\]\((.*?)\)/g, "$1");
}

function normalizeMetadata(metadata, relativePath) {
  return {
    sourceId: metadata.sourceId ?? `src_${stableHash(relativePath).toString(16)}`,
    title: metadata.title ?? path.basename(relativePath),
    path: relativePath,
    sourceType: metadata.sourceType ?? inferSourceType(relativePath),
    department: metadata.department ?? "operations",
    sensitivity: metadata.sensitivity ?? "internal",
    allowedRoles: metadata.allowedRoles ?? ["*"],
    allowedDepartments: metadata.allowedDepartments ?? [metadata.department ?? "*"],
    deniedRoles: metadata.deniedRoles ?? [],
    tenant: metadata.tenant ?? "global",
    pii: Boolean(metadata.pii),
    legalHold: Boolean(metadata.legalHold),
    tags: metadata.tags ?? [],
    purpose: metadata.purpose ?? [],
    ...metadata
  };
}

function inferMetadata(relativePath, file) {
  return {
    sourceId: `src_${stableHash(relativePath).toString(16)}`,
    title: path.basename(file),
    path: relativePath,
    sourceType: inferSourceType(file),
    department: "operations",
    sensitivity: "internal",
    allowedRoles: ["*"],
    allowedDepartments: ["*"],
    tenant: "global",
    tags: []
  };
}

function inferSourceType(file) {
  const extension = path.extname(file).toLowerCase();
  if (extension === ".pdf") return "pdf";
  if (extension === ".csv") return "csv";
  if (extension === ".sql") return "sql";
  if ([".json", ".jsonl", ".log"].includes(extension)) return "json";
  return "report";
}

function listFiles(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }

  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return listFiles(fullPath);
    }
    return [fullPath];
  });
}

function documentId(relativePath) {
  return `doc_${stableHash(relativePath).toString(16)}`;
}

function splitCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      i += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      values.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  values.push(current.trim());
  return values;
}

function splitSqlValues(valueSource) {
  return splitCsvLine(valueSource)
    .map((value) => value.trim())
    .map((value) => {
      if (/^'.*'$/.test(value)) {
        return value.slice(1, -1).replace(/''/g, "'");
      }
      if (/^NULL$/i.test(value)) {
        return "";
      }
      return value;
    });
}
