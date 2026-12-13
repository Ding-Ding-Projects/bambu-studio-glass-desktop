// A security key (or a passkey) as the lock for School mode, checked in this browser.
// Registering asks the browser for a new key pair on the key; only the public half and the key's id
// are kept. Turning the mode off asks the key to sign a fresh random challenge, and the signature is
// checked here with Web Crypto against the kept public half. Like the PIN, this is a comfort lock:
// clearing this browser's site data still turns the mode off. Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const g = typeof window !== 'undefined' ? window : globalThis;
  const ALGS = { '-7': 'ES256', '-257': 'RS256' };
  const b64u = (buf) => {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (const c of b) s += String.fromCharCode(c);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unb64u = (s) => {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url');
    const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(t, (c) => c.charCodeAt(0));
  };
  // An ECDSA signature from a key comes as DER (SEQUENCE of two INTEGERs); Web Crypto wants r and s
  // side by side, each 32 bytes for P-256.
  function derToRaw(der, size = 32) {
    const d = der instanceof Uint8Array ? der : new Uint8Array(der);
    let i = 0;
    if (d[i++] !== 0x30) throw new Error('the signature is not a DER sequence');
    let len = d[i++];
    if (len & 0x80) { const n = len & 0x7f; len = 0; for (let k = 0; k < n; k++) len = (len << 8) | d[i++]; }
    if (i + len !== d.length) throw new Error('the signature has a wrong length');
    const out = new Uint8Array(size * 2);
    for (let part = 0; part < 2; part++) {
      if (d[i++] !== 0x02) throw new Error('the signature part is not an integer');
      const n = d[i++];
      let v = d.slice(i, i + n);
      i += n;
      while (v.length > size && v[0] === 0) v = v.slice(1);
      if (v.length > size) throw new Error('the signature part is too long');
      out.set(v, part * size + (size - v.length));
    }
    if (i !== d.length) throw new Error('the signature has bytes left over');
    return out;
  }
  const same = (a, b) => a.length === b.length && a.every((x, k) => x === b[k]);

  // The lock to keep, from what navigator.credentials.create() answered.
  function lockFrom(cred) {
    const r = cred && cred.response;
    if (!r || typeof r.getPublicKey !== 'function') throw new Error('this browser does not hand over the key’s public half');
    const spki = r.getPublicKey();
    const alg = r.getPublicKeyAlgorithm();
    if (!spki || !ALGS[String(alg)]) throw new Error('the key uses a kind of signature this website cannot check');
    return { kind: 'key', id: b64u(cred.rawId), spki: b64u(spki), alg };
  }

  // Checks an answer from navigator.credentials.get() against the kept lock, the challenge that was
  // asked for and this page's own address. Answers true only when every part holds.
  async function verify(lock, answer, challenge, origin, subtle = g.crypto.subtle) {
    if (!lock || lock.kind !== 'key' || !answer || !answer.response) return false;
    if (b64u(answer.rawId) !== lock.id) return false;
    const r = answer.response;
    const cdj = new Uint8Array(r.clientDataJSON);
    let cd;
    try { cd = JSON.parse(new TextDecoder().decode(cdj)); } catch { return false; }
    if (cd.type !== 'webauthn.get' || cd.origin !== origin) return false;
    let asked;
    try { asked = unb64u(cd.challenge); } catch { return false; }
    if (!same(asked, challenge instanceof Uint8Array ? challenge : new Uint8Array(challenge))) return false;
    const auth = new Uint8Array(r.authenticatorData);
    if (auth.length < 37 || !(auth[32] & 0x01)) return false; // the user was present
    const hash = new Uint8Array(await subtle.digest('SHA-256', cdj));
    const signed = new Uint8Array(auth.length + hash.length);
    signed.set(auth); signed.set(hash, auth.length);
    const name = ALGS[String(lock.alg)];
    const spki = unb64u(lock.spki);
    try {
      if (name === 'ES256') {
        const key = await subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(new Uint8Array(r.signature)), signed);
      }
      if (name === 'RS256') {
        const key = await subtle.importKey('spki', spki, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
        return await subtle.verify('RSASSA-PKCS1-v1_5', key, new Uint8Array(r.signature), signed);
      }
    } catch { return false; }
    return false;
  }

  // What to ask the browser for, with a fresh random challenge each time.
  const createOptions = (label, challenge, userId) => ({
    publicKey: {
      challenge, rp: { name: 'Bambu Studio Glass website' },
      user: { id: userId, name: 'school-mode', displayName: label },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { userVerification: 'discouraged', residentKey: 'discouraged' },
      attestation: 'none', timeout: 90000,
    },
  });
  const getOptions = (lock, challenge) => ({ publicKey: { challenge, allowCredentials: [{ type: 'public-key', id: unb64u(lock.id) }], userVerification: 'discouraged', timeout: 90000 } });
  const can = () => Boolean(g.PublicKeyCredential && g.navigator && g.navigator.credentials && g.isSecureContext);

  g.BSG_SECKEY = Object.freeze({ b64u, unb64u, derToRaw, lockFrom, verify, createOptions, getOptions, can });
})();
