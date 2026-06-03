import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EnterpriseRagEngine } from "./rag/engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, "../public");
const port = Number(process.env.PORT ?? 8787);
const engine = new EnterpriseRagEngine();

try {
  engine.initialize();
} catch (error) {
  console.error(error.message);
  console.error("Run `npm run seed && npm run index` before starting the server.");
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json(response, {
        ok: Boolean(engine.index),
        stats: engine.index ? engine.stats() : null
      });
    }

    if (request.method === "GET" && url.pathname === "/api/users") {
      return json(response, {
        users: engine.listUsers()
      });
    }

    if (request.method === "GET" && url.pathname === "/api/audit") {
      return json(response, engine.audit(Number(url.searchParams.get("limit") ?? 30)));
    }

    if (request.method === "POST" && url.pathname === "/api/query") {
      const body = await readJson(request);
      if (!body.query || !body.userId) {
        return json(response, { error: "userId and query are required" }, 400);
      }
      return json(
        response,
        engine.query({
          userId: body.userId,
          query: body.query,
          purpose: body.purpose ?? "business_analysis",
          limit: Number(body.limit ?? 6)
        })
      );
    }

    return serveStatic(response, url.pathname);
  } catch (error) {
    console.error(error);
    return json(response, { error: error.message }, 500);
  }
});

server.listen(port, () => {
  console.log(`Enterprise RAG Intelligence running at http://localhost:${port}`);
});

function json(response, payload, status = 200) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  response.end(JSON.stringify(payload, null, 2));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      try {
        const body = Buffer.concat(chunks).toString("utf8");
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function serveStatic(response, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const target = path.normalize(path.join(publicDir, safePath));
  if (!target.startsWith(publicDir)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  const extension = path.extname(target).toLowerCase();
  const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml"
  };
  response.writeHead(200, {
    "content-type": contentTypes[extension] ?? "application/octet-stream",
    "cache-control": "no-store"
  });
  fs.createReadStream(target).pipe(response);
}
