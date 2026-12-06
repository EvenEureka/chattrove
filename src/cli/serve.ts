/**
 * chattrove serve: a small server on this machine's loopback address that hands
 * local Claude Code and Codex sessions to the browser extension, which asks for
 * what changed every few minutes. With it running, nothing is imported by hand.
 *
 * It listens on 127.0.0.1 only and answers only requests that carry the token.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { bundleHeader, importText } from "../core/importer.ts";
import { defaultLibrary, mergeIntoLibrary } from "./library.ts";
import { defaultCache, defaultDirs, emptySummary, SESSION_FLAGS, sessionFlag, type SessionOptions, sessions } from "./sessions.ts";

export interface ServeOptions extends SessionOptions {
  port: number;
  token: string;
  /** Where web conversations shared by the extension are kept; undefined refuses them. */
  library?: string;
}

const MAX_BODY = 64 * 1024 * 1024;

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function serve(options: ServeOptions): Promise<Server> {
  let busy: Promise<void> = Promise.resolve();
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    // A page on the web cannot reach this by pointing a hostname at 127.0.0.1: the Host must be the loopback address itself.
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") return void res.writeHead(403).end();
    const given = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (!same(given, options.token)) return void res.writeHead(401, { "content-type": "text/plain" }).end("token required\n");
    if (req.method === "POST" && url.pathname === "/library") {
      // The extension hands over web conversations (only when the user turned sharing on) for terminal search and MCP.
      const library = options.library;
      if (!library) return void res.writeHead(403, { "content-type": "text/plain" }).end("sharing is off on this server\n");
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) req.destroy();
        else chunks.push(c);
      });
      req.on("end", () => {
        busy = busy.then(async () => {
          try {
            const got = importText("shared.ndjson", Buffer.concat(chunks).toString("utf8"));
            if (got.kind !== "bundle") return void res.writeHead(400).end();
            const total = await mergeIntoLibrary(library, got.conversations);
            res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ saved: got.conversations.length, total }));
          } catch (e) {
            options.log?.(`could not save shared conversations: ${e instanceof Error ? e.message : e}`);
            res.writeHead(500).end();
          }
        });
      });
      return;
    }
    if (req.method !== "GET" || url.pathname !== "/sessions") return void res.writeHead(404).end();
    const since = Number(url.searchParams.get("since") ?? 0) || 0;
    // One request at a time: two would both rewrite the cache.
    busy = busy.then(async () => {
      try {
        const startedAt = Date.now();
        res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" });
        res.write(JSON.stringify({ ...JSON.parse(bundleHeader()), now: startedAt }) + "\n");
        for await (const { conv, mtimeMs } of sessions(options, emptySummary())) {
          if (mtimeMs > since) res.write(JSON.stringify(conv) + "\n");
        }
        res.end();
      } catch (e) {
        options.log?.(`request failed: ${e instanceof Error ? e.message : e}`);
        res.destroy();
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => resolve(server));
  });
}

/** The token is made once and kept in a file only the user can read, so the extension is set up once. */
async function storedToken(): Promise<string> {
  const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "chattrove", "token");
  if (existsSync(file)) {
    const t = (await readFile(file, "utf8")).trim();
    if (t.length >= 20) return t;
  }
  const t = randomBytes(24).toString("base64url");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, t + "\n", { mode: 0o600 });
  return t;
}

export async function serveMain(argv: string[]): Promise<void> {
  const o: ServeOptions = { port: 8765, token: "", ...defaultDirs(), cache: defaultCache(), library: defaultLibrary(), log: (l) => console.error(l) };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--port") o.port = Number(next());
    else if (a === "--library") o.library = next();
    else if (a === "--no-library") o.library = undefined;
    else if (a === "-h" || a === "--help") return console.log(`Usage: chattrove serve [--port 8765] [--library FILE] [--no-library]\n    ${SESSION_FLAGS}`);
    else if (!sessionFlag(o, a, next)) throw new Error(`unknown option ${a}`);
  }
  o.token = await storedToken();
  await serve(o);
  console.log(
    `Serving local sessions on http://127.0.0.1:${o.port}\n` +
      `In the extension: Library → Sources → Local sessions, enter\n  address  http://127.0.0.1:${o.port}\n  token    ${o.token}\n` +
      `If the browser is on another machine, forward the port first:  ssh -L ${o.port}:127.0.0.1:${o.port} <this host>\n` +
      `Leave this running. Ctrl+C stops it.`,
  );
}
