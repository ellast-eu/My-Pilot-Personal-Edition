// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// Ce dont le stockage (db.js), les espaces (espaces.js) et les veilles (veilles.js) ont besoin de la
// plateforme : la base SQLite, le système de fichiers, le hasard, SHA-1 et les requêtes vers le web. Ici, Node.js. L'application Android sert à la place android/web/plateforme.js,
// qui fournit la même interface au-dessus de la base SQLite du téléphone : db.js est ainsi le même
// code partout.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import dns from 'node:dns/promises';
import net from 'node:net';

export { DatabaseSync, fs, path };
export const aleatoireHex = octets => crypto.randomBytes(octets).toString('hex');
export const sha1Hex = texte => crypto.createHash('sha1').update(texte).digest('hex');
/** Nom de la machine, proposé comme nom de membre dans un espace partagé. */
export const nomAppareil = () => os.hostname();

const erreur = (code, message) => Object.assign(new Error(message), { code });

/** Adresse du réseau local, de la machine elle-même, ou réservée. */
export function adressePrivee(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const x = ip.toLowerCase();
  if (x.startsWith('::ffff:')) return adressePrivee(x.slice(7));
  return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80');
}

/**
 * Une requête HTTP(S), sans suivre les redirections (l'appelant les suit et revérifie chaque adresse).
 * Refuse le réseau local sauf reseauLocal, et les réponses plus grosses que maxOctets.
 * @returns {Promise<{status:number, location:string, texte:string}>}
 * Erreurs : code dns, prive, reseau, trop_gros.
 */
export async function requeteHttp(url, { methode = 'GET', entetes = {}, corps, delai = 30000, maxOctets = 3 * 1048576, reseauLocal = false } = {}) {
  const u = new URL(url);
  if (!reseauLocal) {
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => { throw erreur('dns', 'Nom de domaine introuvable : ' + host); })).map(a => a.address);
    if (ips.some(adressePrivee)) throw erreur('prive', 'Adresse du réseau local refusée (réglage VEILLES_RESEAU_LOCAL=1 pour l\'autoriser)');
  }
  let res;
  try {
    res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(delai), method: methode, body: corps, headers: entetes });
  } catch (e) {
    throw erreur('reseau', e.name === 'TimeoutError' ? 'Le site ne répond pas' : 'Site injoignable');
  }
  const location = res.headers.get('location') || '';
  if (res.status === 204 || !res.body || (res.status >= 300 && res.status < 400)) return { status: res.status, location, texte: '' };
  const lu = []; let total = 0;
  for await (const morceau of res.body) {
    total += morceau.length;
    if (total > maxOctets) throw erreur('trop_gros', `Réponse trop volumineuse (${Math.round(maxOctets / 1048576)} Mo maximum)`);
    lu.push(morceau);
  }
  return { status: res.status, location, texte: Buffer.concat(lu).toString('utf8') };
}
