// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// Serveur local de l'application Android : ce que fait le serveur Node.js de l'application de bureau
// (server/src/server.js, rôle « appareil »), dans la page. Il répond aux appels /api/… de l'interface,
// interceptés par shim.js, avec le code du serveur lui-même : db.js (base, fusion à l'écriture),
// sync.js (synchronisation par jeton avec votre serveur), fusion.js.
//
// Espaces partagés : espaces.js du serveur, tel quel, avec chiffre.js en variante Android (mêmes
// formats : un espace chiffré ici s'ouvre sur l'ordinateur, et inversement).
// Claude : relayé vers votre serveur (même jeton que la synchronisation).
// Veilles : veilles.js du serveur, tel quel ; le téléphone exécute celles qui lui sont attribuées
// (« Cet appareil »), quand l'application tourne. Requêtes vers le web par le pont réseau Java, qui
// refuse le réseau local et n'accepte que https. Opérations par Claude : par votre serveur.
// Réglages : seulement les identifiants France Travail (pour les veilles d'offres exécutées ici).
// Absent sur Android, et dit comme tel à l'interface : instantanés de la base (l'export JSON les remplace).
import { Store } from './server/db.js';
import { SyncEngine } from './server/sync.js';
import { Espaces } from './server/espaces.js';
import { Veilles, opsClaude } from './server/veilles.js';
import { Settings } from './server/settings.js';
import { nomAppareil } from './server/plateforme.js';

const DOC_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;     // comme server.js

function demarrer() {
  const store = new Store('mypilot.db');
  const sync = new SyncEngine(store, { log: m => console.log('[synchro]', m) }).start();
  // les espaces se créent chez le serveur de synchronisation privée, comme depuis l'application de bureau
  const espaces = new Espaces(store, { configPrivee: () => sync.config(), log: m => console.log('[espaces]', m) }).start();
  const version = window.MP_VERSION || '?';
  // réglages modifiables ici : ceux des veilles d'offres (le reste concerne le serveur ou l'ordinateur)
  const REGLAGES = new Set(['ft_client_id', 'ft_client_secret']);
  const settings = new Settings(store, { mode: 'application' });
  const reglages = () => settings.describe().filter(x => REGLAGES.has(x.key));
  // Claude pour les veilles : la même demande que l'interface, relayée vers votre serveur
  const claudeRelais = {
    status: async () => (await claude('status', 'GET')).body,
    ask: async corps => {
      const r = await claude('', 'POST', corps);
      if (r.status === 200) return r.body;
      throw Object.assign(new Error((r.body && r.body.message) || 'Claude : erreur ' + r.status), { code: (r.body && r.body.error) || 'cli_error' });
    },
  };
  const veilles = new Veilles(store, { mode: 'application', reseauLocal: false, claude: claudeRelais,
    reglage: k => settings.get(k), log: m => console.log('[veilles]', m) }).start();

  const rep = (status, body) => ({ status, body });
  const erreur = (status, code, message) => rep(status, { error: code, message });
  const absent = message => erreur(404, 'not_found', message);

  async function traiter(methode, chemin, query, corps) {
    const parts = chemin.split('/').filter(Boolean);
    const m = methode;
    const q = query || new URLSearchParams();

    if (parts[0] === 'health' && m === 'GET')
      return rep(200, { ok: true, version, schema: store.schemaVersion, auth: false, mode: 'application', device: store.deviceId,
        firstRun: false, plateforme: 'android' });

    if (parts[0] === 'docs') {
      const id = parts[1];
      if (!id && m === 'GET') return rep(200, store.listDocs());
      if (!DOC_ID.test(id || '')) return erreur(400, 'bad_id', 'Identifiant de document invalide');
      if (parts[2] === 'rev' && m === 'GET') {
        const r = store.docRev(id);
        return r ? rep(200, r) : absent('Document absent');
      }
      if (parts.length === 2 && m === 'GET') {
        const d = store.getDoc(id);
        return d ? rep(200, d) : absent('Document absent');
      }
      if (parts.length === 2 && m === 'PUT') {
        if (!corps || typeof corps.data !== 'object' || corps.data === null || Array.isArray(corps.data))
          return erreur(400, 'bad_request', 'Champ "data" (objet) attendu');
        const r = store.putDoc(id, corps.data, corps.baseRev ?? null, corps.reason === 'manual' ? 'manual' : 'auto');
        if (!r.ok) return rep(409, { error: 'conflict', message: 'Modifié ailleurs entre-temps', rev: r.rev, updated_at: r.updated_at });
        return rep(200, { rev: r.rev, updated_at: r.updated_at, conflicts: r.conflicts, ...(r.data ? { data: r.data } : {}) });
      }
      if (parts[2] === 'revisions' && m === 'GET') {
        if (parts[3]) { const r = store.getRevision(id, +parts[3]); return r ? rep(200, r) : absent('Révision absente'); }
        return rep(200, store.listRevisions(id, Math.min(+q.get('limit') || 100, 500)));
      }
      if (parts[2] === 'restore' && parts[3] && m === 'POST') {
        const r = store.restore(id, +parts[3]);
        return r ? rep(200, { rev: r.rev, updated_at: r.updated_at }) : absent('Révision absente');
      }
    }

    if (parts[0] === 'sync') {
      if (parts[1] === 'status' && m === 'GET') return rep(200, sync.status());
      if (parts[1] === 'config' && m === 'PUT') {
        try { return rep(200, sync.setConfig(corps || {})); }
        catch (e) { return erreur(400, e.code || 'bad_request', e.message); }
      }
      if (parts[1] === 'now' && m === 'POST') { await sync.run('manuel'); return rep(200, sync.status()); }
      if (parts[1] === 'conflicts' && !parts[2] && m === 'GET') return rep(200, store.listConflicts(+q.get('limit') || 50));
      if (parts[1] === 'conflicts' && parts[2] === 'seen' && m === 'POST') { store.markConflictsSeen(); return rep(200, { ok: true }); }
      if (!parts[1]) return absent('Ce téléphone n\'est pas un serveur de synchronisation');
    }

    if (parts[0] === 'settings' && !parts[1]) {
      if (m === 'GET') return rep(200, {
        mode: 'application', items: reglages(),
        readonly: [
          { label: 'Données', value: 'base de l\'application, sur ce téléphone' },
          { label: 'Synchronisation', value: 'Options › Fichier, bloc Synchronisation : adresse de votre serveur et jeton' },
          { label: 'Claude', value: 'par votre serveur (jeton de synchronisation)' },
        ],
      });
      if (m === 'PUT') {
        const b = corps || {};
        const autre = Object.keys(b).find(k => !REGLAGES.has(k));
        if (autre) return erreur(400, 'bad_request', 'Réglage non modifiable sur Android : ' + autre);
        try { settings.update(b); } catch (e) { return erreur(400, e.code || 'bad_request', e.message); }
        return rep(200, { items: reglages(), auth: false });
      }
    }

    if (parts[0] === 'backup') {
      if (parts[1] === 'info' && m === 'GET') return rep(200, { dir: null, canOpen: false, keep: 0 });
      if (!parts[1] && m === 'GET') return rep(200, []);
      return erreur(501, 'android', 'Pas d\'instantané de la base sur Android : exportez en JSON (Options › Import et export), '
        + 'et la synchronisation garde une copie sur votre serveur.');
    }

    if (parts[0] === 'claude') return claude(parts[1] === 'status' ? 'status' : '', m, corps);

    if (parts[0] === 'veilles') return apiVeilles(parts, m, corps || {});

    if (parts[0] === 'partage') return partage(parts.slice(1), m, q, corps || {});
    if (parts[0] === 'changelog') return rep(200, '');
    return absent('Route inconnue');
  }

  /**
   * Claude : Claude Code ne fonctionne pas sur Android ; la demande part vers votre serveur, qui l'exécute
   * avec votre abonnement. Même jeton que la synchronisation (serveur 0.24 ou plus récent).
   */
  async function claude(route, m, corps) {
    const etat = route === 'status';
    const indispo = (raison, message) => etat ? rep(200, { available: false, reason: raison, message, via: 'serveur' }) : erreur(503, raison, message);
    const c = sync.config();
    if (!c.url || !c.token) return indispo('android', 'Sur Android, Claude passe par votre serveur : réglez d\'abord la synchronisation (Options › Fichier).');
    if (!etat && m !== 'POST') return absent('Route inconnue');
    let r;
    try {
      r = await fetch(c.url + '/api/claude' + (etat ? '/status' : ''), {
        method: etat ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.token },
        body: etat ? undefined : JSON.stringify(corps || {}),
      });
    } catch (e) {
      return indispo('unreachable', 'Serveur injoignable : sur Android, Claude passe par votre serveur.');
    }
    let b = null; try { b = await r.json(); } catch {}
    if (r.status === 401) return indispo('serveur_ancien', 'Votre serveur refuse le jeton pour Claude : mettez-le à jour (version 0.24 ou plus récente).');
    if (etat && r.ok && b) return rep(200, { ...b, via: 'serveur' });
    return rep(r.status, b || { error: 'http_' + r.status, message: 'Le serveur a répondu ' + r.status });
  }

  /** Veilles : mêmes routes et mêmes réponses que server.js. */
  async function apiVeilles(parts, m, b) {
    const ko = e => erreur(e.code === 'bad_request' || e.code === 'bad_url' ? 400 : 502, e.code || 'veille', e.message);
    if (parts[1] === 'info' && m === 'GET') return rep(200, { ...veilles.info(), appareil: nomAppareil() });
    if (parts[1] === 'flux' && m === 'POST') {
      try {
        const f = await veilles.lireSource(b.source || { type: 'rss', url: String(b.url || '') });
        return rep(200, { titre: f.titre, nombre: f.items.length, items: f.items.slice(0, 5) });
      } catch (e) { return ko(e); }
    }
    if (parts[1] === 'essai' && m === 'POST') {
      try {
        const r = await veilles.collecter(b.veille || {}, { essai: true });
        if (b.avecClaude && opsClaude(b.veille || {})) {
          const cl = await veilles.traiterParClaude(b.veille, r.nouveaux.slice(0, 10), { compter: false });
          return rep(200, { ...r, nouveaux: cl.items, synthese: cl.synthese, claude: cl.info, ecartesNote: cl.ecartesNote || 0 });
        }
        return rep(200, r);
      } catch (e) { return ko(e); }
    }
    if (parts[1] && parts[2] === 'executer' && m === 'POST') {
      const v = (veilles.donnees().veilles || []).find(x => x && x.id === parts[1]);
      if (!v) return absent('Veille inconnue (enregistrez-la d\'abord)');
      try { const r = await veilles.executer(v); return rep(200, { ...r, fiche: r.fiche && r.fiche.id }); } catch (e) { return ko(e); }
    }
    return absent('Route inconnue');
  }

  /** Espaces partagés : mêmes routes que server.js (apiPartage), même traduction des erreurs. */
  async function partage(parts, m, q, b) {
    const ok = async fn => {
      try { return rep(200, await fn()); }
      catch (e) {
        const st = { bad_request: 400, forbidden: 403, not_found: 404 }[e.code] || (e.status === 429 ? 429 : e.status ? 502 : 400);
        return erreur(st, e.code || 'partage', e.message);
      }
    };
    if (!parts.length && m === 'GET') return rep(200, espaces.status());
    if (parts[0] === 'identite' && m === 'PUT') return ok(() => espaces.setIdentite(b));
    if (parts[0] === 'espaces' && !parts[1] && m === 'POST') return ok(() => espaces.creer(b.nom));
    if (parts[0] === 'rejoindre' && m === 'POST') return ok(() => espaces.rejoindre(b.lien));
    if (parts[0] === 'sync' && m === 'POST') { await espaces.run('manuel'); return rep(200, espaces.status()); }
    if (parts[0] === 'recues' && !parts[1] && m === 'GET') return rep(200, espaces.recues({ limit: +q.get('limit') || 100 }));
    if (parts[0] === 'recues' && parts[1] === 'vues' && m === 'POST') return rep(200, espaces.marquerVues(b.ids));
    if (parts[0] === 'notifications' && m === 'PUT') return rep(200, espaces.notifications(!!b.systeme));
    if (parts[0] === 'espaces' && parts[1]) {
      const id = parts[1];
      if (parts[2] === 'invitations' && m === 'POST') return ok(() => espaces.inviter(id, b));
      if (parts[2] === 'membres' && parts[3] && parts[4] === 'retirer' && m === 'POST') return ok(() => espaces.retirer(id, parts[3]));
      if (parts[2] === 'quitter' && m === 'POST') return ok(() => espaces.quitter(id, b));
    }
    return absent('Route inconnue');
  }

  /** Point d'entrée de shim.js : ne lève jamais, répond toujours comme le ferait un serveur. */
  async function traiterSur(methode, chemin, query, corps) {
    try { return await traiter(methode, chemin, query, corps); }
    catch (e) {
      console.error('[serveur local]', methode, chemin, e);
      return erreur(500, 'internal', e.message || String(e));
    }
  }

  window.__mpServeur = { traiter: traiterSur, store, sync, espaces, veilles, settings };
  return window.__mpServeur;
}

// une seule base, un seul moteur de synchronisation : ceux de la page principale (le Cristallisoir,
// dans son cadre, passe par elle — voir shim.js)
if (window.top === window) {
  try { window.__mpRouteurResoudre(demarrer()); }
  catch (e) {
    console.error('[serveur local] démarrage impossible', e);
    window.__mpRouteurResoudre({ traiter: async () => ({ status: 500, body: { error: 'internal', message: 'Base locale : ' + e.message } }) });
  }
}
