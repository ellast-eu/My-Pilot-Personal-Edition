// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// Variante Android de server/src/chiffre.js : mêmes fonctions, mêmes formats, mêmes résultats,
// sans node:crypto. Les calculs viennent des bibliothèques noble (vendor/noble.js), synchrones
// comme node:crypto — espaces.js s'exécute donc tel quel. Un espace chiffré par le téléphone
// s'ouvre sur l'ordinateur, et inversement (vérifié par server/test/android.test.js).
//
// - Identité d'un appareil : paire X25519 (clé privée au format PKCS#8, comme Node.js).
// - Remise d'une clé d'espace : Diffie-Hellman X25519, HKDF-SHA256, AES-256-GCM.
// - Fiche : AES-256-GCM, données associées = mppe-fiche|espace|collection|id|hlc.
import { x25519, sha256, hmac, hkdf, gcm } from '../vendor/noble.js';

const PKCS8_X25519 = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20]);
const utf8 = s => new TextEncoder().encode(String(s));
const deUtf8 = b => new TextDecoder('utf-8', { fatal: true }).decode(b);
const hasard = n => crypto.getRandomValues(new Uint8Array(n));
const concat = (...l) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of l) { o.set(x, i); i += x.length; } return o; };

function b64(b) {
  let s = '';
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) {
  const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '==='.slice((t.length + 3) % 4));
  const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return o;
}
export const b64url = b => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const texteEnB64url = s => b64url(utf8(s));
export const b64urlEnTexte = s => deUtf8(unb64(s));

const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

function brutePrivee(priv) {
  const d = unb64(priv);
  if (d.length !== 48 || PKCS8_X25519.some((x, i) => d[i] !== x)) throw new Error('clé privée X25519 (PKCS#8) attendue');
  return d.subarray(16);
}
function brutePublique(pub) {
  const d = unb64(pub);
  if (d.length !== 32) throw new Error('clé publique X25519 attendue');
  return d;
}

export function nouvelleIdentite() {
  const priv = hasard(32);
  const pub = x25519.getPublicKey(priv);
  return { pub: b64(pub), priv: b64(concat(PKCS8_X25519, priv)) };
}

export function clePubliqueValide(pub) {
  try { return unb64(pub).length === 32; } catch { return false; }
}

/** Empreinte lisible d'une clé publique : 16 caractères en 4 groupes (base32, 80 bits). */
export function empreinte(pub) {
  const h = sha256(unb64(pub));
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let bits = 0, val = 0, out = '';
  for (const byte of h.subarray(0, 10)) {
    val = (val << 8) | byte; bits += 8;
    while (bits >= 5) { out += A[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  return out.match(/.{4}/g).join('-');
}

export const empreinteComplete = pub => b64url(sha256(unb64(pub)));

function cleEchange(priv, pub, contexte) {
  const secret = x25519.getSharedSecret(brutePrivee(priv), brutePublique(pub));
  return hkdf(sha256, secret, new Uint8Array(0), utf8('mppe-enveloppe|' + contexte), 32);
}

/** Enveloppe une clé d'espace pour un destinataire. */
export function envelopper({ priv, pubDest, cle, contexte }) {
  const iv = hasard(12);
  const ct = gcm(cleEchange(priv, pubDest, contexte), iv, utf8(contexte)).encrypt(unb64(cle));
  return { iv: b64(iv), ct: b64(ct) };
}

export function desenvelopper({ priv, pubSource, env, contexte }) {
  return b64(gcm(cleEchange(priv, pubSource, contexte), unb64(env.iv), utf8(contexte)).decrypt(unb64(env.ct)));
}

export const nouvelleCle = () => b64(hasard(32));

const aadFiche = (doc, coll, id, hlc) => utf8(['mppe-fiche', doc, coll, id, hlc].join('|'));

/** Chiffre le contenu d'une fiche. */
export function sceller(cle, epoque, { doc, coll, id, hlc }, data) {
  const iv = hasard(12);
  const ct = gcm(unb64(cle), iv, aadFiche(doc, coll, id, hlc)).encrypt(utf8(JSON.stringify(data)));
  return { e: epoque, iv: b64(iv), ct: b64(ct) };
}

/** Déchiffre une fiche ; lève une erreur si la clé manque ou si la fiche a été altérée. */
export function ouvrir(cles, { doc, coll, id, hlc }, env) {
  const cle = cles[env.e];
  if (!cle) throw new Error('clé de l\'époque ' + env.e + ' absente');
  return JSON.parse(deUtf8(gcm(unb64(cle), unb64(env.iv), aadFiche(doc, coll, id, hlc)).decrypt(unb64(env.ct))));
}

export function estEnveloppe(v) {
  return !!v && typeof v === 'object' && Number.isInteger(v.e) && typeof v.iv === 'string' && typeof v.ct === 'string'
    && Object.keys(v).length === 3 && v.ct.length <= 4 * 1024 * 1024;
}

/** Preuve que l'arrivant détient le secret du lien (que l'hôte ne voit jamais). */
export const preuve = (secret, message) => b64url(hmac(sha256, utf8(secret), utf8(message)));

export const aleatoire = (n = 18) => b64url(hasard(n));
export const hacher = s => hex(sha256(utf8(s)));
export function egal(a, b) {
  const x = utf8(a), y = utf8(b);
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
