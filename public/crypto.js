// The link's secret encrypts the WebRTC handshake. That stops the signaling server from swapping the
// DTLS fingerprints inside it, so the browsers' own DTLS encryption is end to end.
const bytes = text => new TextEncoder().encode(text)
const toBase64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const fromBase64 = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))

export const randomId = () => toBase64(crypto.getRandomValues(new Uint8Array(16)))
export const randomPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0')

// The server sees only this hash, never the secret.
export const roomFor = async secret => toBase64((await crypto.subtle.digest('SHA-256', bytes(secret))).slice(0, 16))

export async function deriveKey(secret, pin = '') {
  const base = await crypto.subtle.importKey('raw', bytes(secret + pin), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes('drop-it'), iterations: 600_000 },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes(JSON.stringify(value)))
  return `${toBase64(iv)}.${toBase64(data)}`
}

export async function unseal(key, box) {
  const [iv, data] = box.split('.').map(fromBase64)
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)))
}
