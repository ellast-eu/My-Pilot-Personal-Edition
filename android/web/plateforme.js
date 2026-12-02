// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// Variante Android de server/src/plateforme.js : la même interface, au-dessus de la base SQLite
// du téléphone (pont Java « MPSql », appelé de façon synchrone). L'application la sert à la place
// de la version Node.js : db.js, sync.js et fusion.js sont ainsi le code du serveur, sans copie.
//
// Le pont reçoit des requêtes complètes : les paramètres « ? » y sont remplacés par des littéraux
// SQL (textes échappés, nombres, NULL). C'est ce qui garde les types exacts — le pont natif d'Android
// ne lierait que du texte — et cela ne laisse rien passer d'autre : un texte devient toujours un
// littéral entre apostrophes, apostrophes doublées.

const pont = () => {
  if (!window.MPSql) throw new Error('Base locale indisponible (pont MPSql absent)');
  return window.MPSql;
};

/** Valeur JavaScript → littéral SQL. */
export function litteral(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'boolean') return v ? '1' : '0';
  return "'" + String(v).replace(/\u0000/g, '').replace(/'/g, "''") + "'";
}

/** Remplace chaque « ? » situé hors des chaînes et identifiants par le paramètre suivant. */
export function lier(sql, params) {
  if (!params.length) return sql;
  let out = '', i = 0, q = null;
  for (let k = 0; k < sql.length; k++) {
    const c = sql[k];
    if (q) { out += c; if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; out += c; continue; }
    if (c === '?') {
      if (i >= params.length) throw new Error('SQLite : paramètre manquant dans ' + sql.slice(0, 80));
      out += litteral(params[i++]);
      continue;
    }
    out += c;
  }
  if (i !== params.length) throw new Error('SQLite : ' + params.length + ' paramètres pour ' + i + ' emplacements');
  return out;
}

/** Découpe un script SQL en instructions (Android n'en exécute qu'une à la fois). */
export function instructions(sql) {
  const liste = [];
  let cur = '', q = null;
  for (const c of sql) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === "'" || c === '"') { q = c; cur += c; continue; }
    if (c === ';') { if (cur.trim()) liste.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) liste.push(cur.trim());
  return liste;
}

function appel(methode, sql) {
  const brut = pont()[methode](sql);
  const r = JSON.parse(brut);
  if (r && r.erreur) {
    const e = new Error('SQLite : ' + r.erreur);
    e.sql = sql.slice(0, 200);
    throw e;
  }
  return r;
}

class Instruction {
  constructor(sql) { this.sql = sql; }
  all(...p) { return appel('query', lier(this.sql, p)).lignes; }
  get(...p) { return this.all(...p)[0]; }
  run(...p) { return appel('run', lier(this.sql, p)); }
}

/** Même interface que node:sqlite (DatabaseSync) pour ce que db.js en utilise. */
export class DatabaseSync {
  constructor() { /* une seule base, ouverte par l'application */ }
  exec(sql) {
    for (const ins of instructions(sql)) {
      if (/^PRAGMA\b/i.test(ins)) continue;            // réglages de la connexion : faits côté Java (WAL)
      appel('exec', ins);
    }
  }
  prepare(sql) { return new Instruction(sql); }
  close() {}
}

/* pas de fichiers sur Android : les instantanés n'existent pas ici (l'export JSON les remplace) */
export const fs = {
  mkdirSync() {}, readdirSync() { return []; }, rmSync() {}, statSync() { return { size: 0 }; },
};
export const path = {
  dirname: p => String(p).replace(/\/[^/]*$/, '') || '.',
  join: (...a) => a.join('/'),
  basename: p => String(p).split('/').pop(),
};

export const aleatoireHex = n =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

/** SHA-1 (hexadécimal) d'un texte UTF-8 — synchrone, comme crypto.createHash côté Node. */
export function sha1Hex(texte) {
  const m = new TextEncoder().encode(String(texte));
  const l = m.length, nb = ((l + 8) >> 6) + 1, w = new Uint32Array(nb * 16);
  for (let i = 0; i < l; i++) w[i >> 2] |= m[i] << (24 - (i % 4) * 8);
  w[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
  w[nb * 16 - 1] = l * 8;
  w[nb * 16 - 2] = Math.floor(l / 0x20000000);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const x = new Uint32Array(80);
  const rot = (n, s) => (n << s) | (n >>> (32 - s));
  for (let b = 0; b < nb; b++) {
    for (let t = 0; t < 16; t++) x[t] = w[b * 16 + t];
    for (let t = 16; t < 80; t++) x[t] = rot(x[t - 3] ^ x[t - 8] ^ x[t - 14] ^ x[t - 16], 1);
    let a = h0, bb = h1, c = h2, d = h3, e = h4;
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (bb & c) | (~bb & d) : t < 40 ? bb ^ c ^ d : t < 60 ? (bb & c) | (bb & d) | (c & d) : bb ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const tmp = (rot(a, 5) + f + e + k + x[t]) >>> 0;
      e = d; d = c; c = rot(bb, 30) >>> 0; bb = a; a = tmp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + bb) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map(v => v.toString(16).padStart(8, '0')).join('');
}

/** Nom du téléphone (modèle, d'après le navigateur intégré) : nom proposé dans un espace partagé, et
 *  « Cet appareil (…) » dans le choix de qui exécute une veille. */
export function nomAppareil() {
  const m = /Android [\d.]+; ([^;)]+?)(?: Build\/|\))/.exec(globalThis.navigator?.userAgent || '');
  const nom = m && m[1].trim();
  return nom && nom !== 'K' ? nom : 'Android';        // « K » : modèle masqué par les Android récents
}

/* ---------- requêtes vers le web (veilles) : par le pont réseau Java ---------- */

const enAttente = new Map();
let numero = 0;
/** Réponse de MainActivity.PontReseau.brute. */
globalThis.__mpBrutRetour = (id, status, location, texte, code, message) => {
  const p = enAttente.get(id); if (!p) return;
  enAttente.delete(id);
  if (code) p.ko(Object.assign(new Error(message || code), { code }));
  else p.ok({ status, location: location || '', texte: texte || '' });
};

/** Adresse du réseau local, de la machine elle-même, ou réservée (même règle que la version Node.js ;
 *  sur le téléphone, la vérification est refaite par Java sur les adresses réellement résolues). */
export function adressePrivee(ip) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const x = String(ip).toLowerCase();
  if (x.startsWith('::ffff:')) return adressePrivee(x.slice(7));
  return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80');
}

/** Même contrat que la version Node.js : pas de redirection suivie, réseau local refusé, taille bornée. */
export function requeteHttp(url, { methode = 'GET', entetes = {}, corps, delai = 30000, maxOctets = 3 * 1048576, reseauLocal = false } = {}) {
  const net = globalThis.MPNet;
  if (!net || !net.brute) return Promise.reject(Object.assign(new Error('Réseau indisponible (pont MPNet absent)'), { code: 'reseau' }));
  const id = ++numero;
  return new Promise((ok, ko) => {
    enAttente.set(id, { ok, ko });
    try { net.brute(id, methode, String(url), JSON.stringify(entetes || {}), typeof corps === 'string' ? corps : '', !!reseauLocal, maxOctets, delai); }
    catch (e) { enAttente.delete(id); ko(Object.assign(new Error('Site injoignable'), { code: 'reseau' })); }
  });
}
