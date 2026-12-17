import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function passwordsMatch(input: string, expected: string): boolean {
  if (!expected) return false;
  const left = createHash("sha256").update(input).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export class Sessions {
  private readonly sessions = new Map<string, number>();

  create(ttlMs = 1000 * 60 * 60 * 24 * 30): string {
    const id = randomBytes(32).toString("hex");
    this.sessions.set(id, Date.now() + ttlMs);
    return id;
  }

  has(id: string | undefined): boolean {
    if (!id) return false;
    const expires = this.sessions.get(id);
    if (!expires || expires < Date.now()) {
      this.sessions.delete(id);
      return false;
    }
    return true;
  }

  delete(id: string | undefined): void {
    if (id) this.sessions.delete(id);
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export class RateLimit {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string): boolean {
    const now = Date.now();
    const recent = (this.hits.get(key) ?? []).filter((time) => now - time < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}
