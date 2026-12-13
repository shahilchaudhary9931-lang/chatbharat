// Local app lock helpers: hashed PIN and device biometrics (fingerprint / face / screen lock) via WebAuthn.
// This protects the app on this device only; it is not server-side authentication.

const enc = new TextEncoder();

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}
function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const a = new Uint8Array(new ArrayBuffer(n));
  crypto.getRandomValues(a);
  return a;
}

async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Returns "salt:hash" for storage. */
export async function hashPin(pin: string): Promise<string> {
  const salt = toB64(randomBytes(12));
  return `${salt}:${await sha256Hex(`${salt}:${pin}`)}`;
}

/** Accepts both the hashed format and a legacy plain PIN. */
export async function verifyPin(stored: string | null, pin: string): Promise<boolean> {
  if (!stored) return false;
  if (!stored.includes(":")) return stored === pin;
  const [salt, hash] = stored.split(":");
  return (await sha256Hex(`${salt}:${pin}`)) === hash;
}

export async function biometricAvailable(): Promise<boolean> {
  try {
    if (typeof window === "undefined" || !window.isSecureContext || !("PublicKeyCredential" in window)) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** Asks the phone to verify the user (fingerprint, face or screen lock) and remembers the credential. */
export async function registerBiometric(): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: "KOTHRIX" },
      user: { id: randomBytes(16), name: "kothrix-app-lock", displayName: "KOTHRIX app lock" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("cancelled");
  return toB64(cred.rawId);
}

export async function verifyBiometric(credId: string): Promise<boolean> {
  try {
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: "public-key", id: fromB64(credId) as BufferSource, transports: ["internal"] }],
        userVerification: "required",
        timeout: 60000,
      },
    });
    return !!res;
  } catch {
    return false;
  }
}
