import { EnterpriseRagEngine } from "./rag/engine.js";

const command = process.argv[2] ?? "help";
const args = parseArgs(process.argv.slice(3));
const engine = new EnterpriseRagEngine();

if (command === "index") {
  const index = engine.initialize({ forceBuild: true });
  console.log(`Indexed ${index.chunkCount} chunks at ${index.createdAt}`);
} else if (command === "query") {
  const userId = args.user ?? args.u ?? "u_finance_analyst";
  const query = args.q ?? args.query ?? "Summarize Q4 revenue risk with citations.";
  const purpose = args.purpose ?? "business_analysis";
  const result = engine.query({ userId, query, purpose });
  printQueryResult(result);
} else if (command === "demo") {
  engine.initialize();
  const scenarios = [
    {
      userId: "u_finance_analyst",
      purpose: "business_analysis",
      query: "Summarize Q4 revenue risk and cite the evidence."
    },
    {
      userId: "u_secops",
      purpose: "incident_response",
      query: "Which alerts indicate possible data exfiltration and what systems were involved?"
    },
    {
      userId: "u_contractor",
      purpose: "business_analysis",
      query: "Show executive compensation and investigation notes."
    }
  ];

  for (const scenario of scenarios) {
    console.log(`\n=== ${scenario.userId}: ${scenario.query}`);
    printQueryResult(engine.query(scenario));
  }
} else {
  console.log(`Enterprise RAG Intelligence

Commands:
  npm run seed
  npm run index
  npm run query -- --user u_secops --q "Which alerts indicate possible data exfiltration?"
  npm run demo
  npm run serve
`);
}

function printQueryResult(result) {
  console.log(result.answer);
  console.log(`\nConfidence: ${result.confidence.label} (${result.confidence.score})`);
  if (result.citations.length) {
    console.log("\nCitations:");
    for (const citation of result.citations) {
      console.log(
        `  [${citation.id}] ${citation.title} (${citation.sourceType}, ${citation.department}) ${citation.path} score=${citation.score}`
      );
    }
  }
  console.log("\nTrace:");
  console.log(
    JSON.stringify(
      {
        route: result.retrievalTrace.route,
        candidates: result.retrievalTrace.candidates,
        blockedSummary: result.retrievalTrace.blockedSummary,
        security: result.security
      },
      null,
      2
    )
  );
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith("--")) {
      continue;
    }
    const key = value.slice(2);
    const next = values[index + 1];
    if (next && !next.startsWith("--")) {
      parsed[key] = next;
      index += 1;
    } else {
      parsed[key] = true;
    }
  }
  return parsed;
}
