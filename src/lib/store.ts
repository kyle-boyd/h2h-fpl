import "server-only";
import { promises as fs } from "fs";
import path from "path";

/**
 * Minimal key-value store for the live recorder.
 * Production: Upstash Redis over its REST API (no SDK). Vercel's Upstash integration sets
 * KV_REST_API_URL / KV_REST_API_TOKEN; Upstash's own names are accepted too.
 * Without those (local dev), a JSON file under .data/ stands in.
 */
export interface Store {
  kind: "upstash" | "file";
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  rpush(key: string, value: string): Promise<void>;
  lrange(key: string): Promise<string[]>;
}

function upstash(url: string, token: string): Store {
  const call = async (cmd: (string | number)[]) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmd),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`upstash ${cmd[0]} ${res.status}`);
    const body = (await res.json()) as { result?: unknown; error?: string };
    if (body.error) throw new Error(`upstash ${cmd[0]}: ${body.error}`);
    return body.result;
  };
  return {
    kind: "upstash",
    get: async (k) => ((await call(["GET", k])) as string | null) ?? null,
    set: async (k, v) => void (await call(["SET", k, v])),
    rpush: async (k, v) => void (await call(["RPUSH", k, v])),
    lrange: async (k) => ((await call(["LRANGE", k, 0, -1])) as string[] | null) ?? [],
  };
}

function fileStore(): Store {
  const file = path.join(process.cwd(), ".data", "store.json");
  let queue = Promise.resolve();
  const read = async (): Promise<Record<string, string | string[]>> => {
    try {
      return JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      return {};
    }
  };
  const write = (fn: (d: Record<string, string | string[]>) => void) => {
    queue = queue.then(async () => {
      const d = await read();
      fn(d);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(d));
    });
    return queue;
  };
  return {
    kind: "file",
    get: async (k) => {
      await queue;
      const v = (await read())[k];
      return typeof v === "string" ? v : null;
    },
    set: (k, v) => write((d) => void (d[k] = v)),
    rpush: (k, v) => write((d) => void (d[k] = [...((d[k] as string[]) ?? []), v])),
    lrange: async (k) => {
      await queue;
      const v = (await read())[k];
      return Array.isArray(v) ? v : [];
    },
  };
}

let cached: Store | null = null;
export function getStore(): Store {
  if (cached) return cached;
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  cached = url && token ? upstash(url, token) : fileStore();
  return cached;
}
