// 纯 Web Standard 加密、随机 ID 与爬虫识别工具（兼容 CF Workers 与 Node.js 20+）

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const buf = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function generateNumericCode(length = 6): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += String(bytes[i]! % 10);
  }
  return out;
}

export function generateSyncKey(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return `sk_${bytesToBase64Url(bytes)}`;
}

export function generateId(): string {
  return globalThis.crypto.randomUUID();
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
}

export async function signSessionToken(
  secret: string,
  payload: Omit<SessionPayload, 'iat' | 'exp'>,
  ttlSeconds = 60 * 60 * 24 * 7,
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const full: SessionPayload = {
    sub: payload.sub,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(full)));
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(
    await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(body)),
  );
  return `${body}.${bytesToBase64Url(sig)}`;
}

export async function verifySessionToken(
  secret: string,
  token: string | undefined | null,
): Promise<SessionPayload | null> {
  if (!secret || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sigB64] = parts;
  if (!body || !sigB64) return null;
  const sigBytes = base64UrlToBytes(sigB64);
  if (!sigBytes) return null;
  const key = await importHmacKey(secret);
  const ok = await globalThis.crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    encoder.encode(body),
  );
  if (!ok) return null;
  const payloadBytes = base64UrlToBytes(body);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(decoder.decode(payloadBytes)) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number') return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

const CRAWLER_UA_RE =
  /GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-Web|anthropic-ai|PerplexityBot|Bytespider|Googlebot|Google-Extended|Baiduspider|Bingbot|YandexBot|AhrefsBot|SemrushBot|Sogou|360Spider|YisouSpider|Applebot|Meta-ExternalAgent|CCBot|DuckDuckBot|Slurp|facebookexternalhit|Twitterbot|TelegramBot|MJ12bot|DotBot|PetalBot/i;

export function isCrawlerUserAgent(ua: string | undefined | null): boolean {
  if (!ua) return false;
  return CRAWLER_UA_RE.test(ua);
}
