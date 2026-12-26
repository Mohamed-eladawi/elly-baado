// Sends one browser notification, with nothing but the standard Web Crypto.
// RFC 8291 encrypts the text for one phone, and RFC 8292 signs who sent it.
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const text64 = (data) => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const utf8 = (text) => new TextEncoder().encode(text);
const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
};
const curve = { name: "ECDH", namedCurve: "P-256" };

async function derive(secret, salt, info, length) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

// The pair and the salt are new for every message. Only the test passes its own.
export async function encrypt(message, p256dh, auth, pair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  pair ||= await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const theirs = bytes(p256dh), ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, curve, false, []) }, pair.privateKey, 256);
  const secret = await derive(new Uint8Array(shared), bytes(auth), join(utf8("WebPush: info\0"), theirs, ours), 32);
  const key = await crypto.subtle.importKey("raw", await derive(secret, salt, utf8("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const nonce = await derive(secret, salt, utf8("Content-Encoding: nonce\0"), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, join(utf8(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

export async function makeKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  return { publicKey: text64(await crypto.subtle.exportKey("raw", pair.publicKey)), privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey) };
}

export async function signature(endpoint, keys, contact, now = Date.now()) {
  const part = (value) => text64(utf8(JSON.stringify(value)));
  const claim = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 3600, sub: contact })}`;
  const key = await crypto.subtle.importKey("jwk", keys.privateKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(claim));
  return `vapid t=${claim}.${text64(signed)}, k=${keys.publicKey}`;
}

export async function send(phone, message, keys, contact) {
  return fetch(phone.endpoint, {
    method: "POST",
    headers: { TTL: "600", Urgency: "high", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", Authorization: await signature(phone.endpoint, keys, contact) },
    body: await encrypt(message, phone.p256dh, phone.auth),
    signal: AbortSignal.timeout(8000), redirect: "error",
  });
}
