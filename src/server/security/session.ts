import crypto from 'node:crypto';

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function computeSessionExpiryIso(): string {
  const hoursRaw = Number(process.env.MARKET_PRO_SESSION_HOURS || 12);
  const hours = Number.isFinite(hoursRaw) && hoursRaw > 0 && hoursRaw <= 168 ? hoursRaw : 12;
  const expires = new Date(Date.now() + hours * 60 * 60 * 1000);
  return expires.toISOString();
}
