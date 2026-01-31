// polymarket_auth.js - Polymarket/CLOB style signing helpers
// Uses WebCrypto (crypto.subtle). Never log secrets.

const PolyAuth = (() => {
  function toUtf8Bytes(str) {
    return new TextEncoder().encode(str);
  }

  function fromBase64(b64) {
    // atob is available in extension contexts.
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function importHmacKey(secret) {
    // Polymarket/CLOB secrets are commonly base64; but accept raw strings too.
    let keyData;
    try {
      keyData = fromBase64(secret);
    } catch (e) {
      keyData = toUtf8Bytes(secret);
    }

    return crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
  }

  function replaceAll(s, search, replace) {
    return s.split(search).join(replace);
  }

  async function hmacSha256Base64UrlSafe(secret, message) {
    const key = await importHmacKey(secret);
    const sig = await crypto.subtle.sign('HMAC', key, toUtf8Bytes(message));
    const bytes = new Uint8Array(sig);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin);
    // url-safe base64, keep '=' padding
    return replaceAll(replaceAll(b64, '+', '-'), '/', '_');
  }

  /**
   * Best-effort CLOB-style signing.
   * Many exchanges use: signature = base64(hmac_sha256(secret, timestamp + method + requestPath + body))
   */
  async function buildHeaders({ apiKey, apiSecret, apiPassphrase, method, requestPath, body }) {
    const tsNum = Math.floor(Date.now() / 1000);
    const ts = String(tsNum);
    const m = String(method || 'GET').toUpperCase();
    const b = (body !== undefined && body !== null)
      ? (typeof body === 'string' ? body : JSON.stringify(body))
      : undefined;

    // Official Polymarket CLOB HMAC prehash: timestamp + method + requestPath + body(optional)
    let prehash = `${tsNum}${m}${requestPath}`;
    if (b !== undefined) prehash += b;

    const signature = await hmacSha256Base64UrlSafe(apiSecret, prehash);

    // Official L2 headers (POLY_*). NOTE: POLY_ADDRESS also exists in docs but cannot be derived from API creds alone.
    return {
      'Content-Type': 'application/json',
      'POLY_SIGNATURE': signature,
      'POLY_TIMESTAMP': ts,
      'POLY_API_KEY': apiKey,
      'POLY_PASSPHRASE': apiPassphrase
    };
  }

  return {
    buildHeaders
  };
})();
