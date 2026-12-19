import { createHmac } from 'node:crypto';
/** Local fixtures only. The token is a test value from a disposable bot. */
export function generateValidInitData(params: Record<string, string>, token: string): string {
  const searchParams = new URLSearchParams(params);
  const dataCheckString = [...searchParams.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');

  const secretKey = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  searchParams.set('hash', hash);
  return searchParams.toString();
}
