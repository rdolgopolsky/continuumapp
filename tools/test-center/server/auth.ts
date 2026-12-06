import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export function safeEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function extractSessionCookie(request: IncomingMessage, cookieName = 'test_center_session'): string {
  const header = request.headers.cookie;
  if (!header) return '';
  const prefix = cookieName + '=';
  const token = header.split(';').map(value => value.trim()).find(value => value.startsWith(prefix))?.slice(prefix.length);
  return token && /^[a-f0-9]{64}$/u.test(token) ? token : '';
}

export class SessionManager {
  private readonly launchKeys = new Map<string, number>();
  private readonly sessions = new Map<string, number>();

  constructor(private readonly ttlMinutes = 15, private readonly cookieName = 'test_center_session') {}

  issueLaunchKey(): string {
    const now = Date.now();
    for (const [key, expiration] of this.launchKeys) {
      if (expiration <= now) this.launchKeys.delete(key);
    }
    const oldest = this.launchKeys.keys().next().value;
    if (this.launchKeys.size >= 32 && oldest !== undefined) this.launchKeys.delete(oldest);
    const key = randomBytes(32).toString('hex');
    this.launchKeys.set(key, now + this.ttlMinutes * 60_000);
    return key;
  }

  isAuthorized(request: IncomingMessage): boolean {
    const token = extractSessionCookie(request, this.cookieName);
    if (!token) return false;
    return (this.sessions.get(token) ?? 0) > Date.now();
  }

  exchangeKey(providedKey: string, response: ServerResponse): boolean {
    const expiration = this.launchKeys.get(providedKey);
    if (expiration === undefined || expiration <= Date.now()) return false;
    this.launchKeys.delete(providedKey);
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, Date.now() + 12 * 3_600_000);
    response.setHeader(
      'Set-Cookie',
      `${this.cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=43200`
    );
    return true;
  }

  clearAll(): void {
    this.launchKeys.clear();
    this.sessions.clear();
  }
}
