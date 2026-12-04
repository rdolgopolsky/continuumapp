import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export function safeEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function extractSessionCookie(request: IncomingMessage): string {
  const header = request.headers.cookie;
  if (!header) return '';
  const match = /(?:^|;\s*)test_center_session=([a-f0-9]{64})(?:;|$)/u.exec(header);
  return match ? match[1] : '';
}

export class SessionManager {
  private readonly launchKey: string;
  private readonly keyExpiresAt: number;
  private keyUsed = false;
  private readonly sessions = new Map<string, number>();

  constructor(ttlMinutes = 15) {
    this.launchKey = randomBytes(32).toString('hex');
    this.keyExpiresAt = Date.now() + ttlMinutes * 60_000;
  }

  getLaunchKey(): string {
    return this.launchKey;
  }

  isAuthorized(request: IncomingMessage): boolean {
    const token = extractSessionCookie(request);
    if (!token) return false;
    return (this.sessions.get(token) ?? 0) > Date.now();
  }

  exchangeKey(providedKey: string, response: ServerResponse): boolean {
    if (this.keyUsed || Date.now() > this.keyExpiresAt) {
      return false;
    }
    if (!safeEqual(providedKey, this.launchKey)) {
      return false;
    }
    this.keyUsed = true;
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, Date.now() + 12 * 3_600_000);
    response.setHeader(
      'Set-Cookie',
      `test_center_session=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=43200`
    );
    return true;
  }

  clearAll(): void {
    this.sessions.clear();
  }
}
