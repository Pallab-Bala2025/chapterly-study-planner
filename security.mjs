import { isIP } from 'node:net';

export const securityError = (message, status = 400) => Object.assign(new Error(message), { status });

// Application-level limits supplement hosting protections. They do not replace
// authentication or a hosting provider's network/DDoS protections.
export function createRequestGuard({ production = false, publicOrigin = '', writeLimit = 120, readLimit = 900, windowMs = 60000 } = {}) {
  const buckets = new Map();
  let global = { since:Date.now(), reads:0, writes:0 };
  const origin = publicOrigin ? new URL(publicOrigin).origin : '';
  if (production && origin && !origin.startsWith('https://')) throw new Error('PUBLIC_ORIGIN must use HTTPS in production.');
  function check(req, res, write) {
    const now = Date.now();
    if (now - global.since >= windowMs) { global = { since:now, reads:0, writes:0 }; buckets.clear(); }
    const key = isIP(req.socket.remoteAddress || '') ? req.socket.remoteAddress : 'unknown';
    // Do not trust user-supplied forwarding headers for security decisions.
    // Visitors behind the same reverse proxy can share this bucket.
    let bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= 10000) throw securityError('The board is busy. Please try again shortly.', 503);
      bucket = { reads:0, writes:0 }; buckets.set(key,bucket);
    }
    const field = write ? 'writes' : 'reads', limit = write ? writeLimit : readLimit;
    if (++bucket[field] > limit || ++global[field] > limit * 4) {
      res.setHeader('Retry-After', Math.max(1,Math.ceil((global.since + windowMs - now)/1000)));
      throw securityError('Too many requests. Please wait a minute and try again.',429);
    }
    if (write) {
      if (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site'])) throw securityError('Please make changes from the planner website.',403);
      if (req.headers.origin) {
        let submitted;
        try { submitted = new URL(req.headers.origin); } catch { throw securityError('Invalid request origin.',403); }
        if (!['http:','https:'].includes(submitted.protocol) || (origin ? submitted.origin !== origin : submitted.host !== req.headers.host) || (production && submitted.protocol !== 'https:')) throw securityError('Please make changes from the planner website.',403);
      }
    }
  }
  return { check };
}

export function setSecurityHeaders(res, { production = false } = {}) {
  const policy = [
    "default-src 'self'",
    "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com",
    "worker-src 'self' blob: https://cdn.jsdelivr.net",
    "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
    ...(production ? ['upgrade-insecure-requests'] : [])
  ];
  res.setHeader('Content-Security-Policy',policy.join('; '));
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if (production) res.setHeader('Strict-Transport-Security','max-age=31536000');
}
