// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// Serveur local de l'application Android : ce que fait le serveur Node.js de l'application de bureau
// (server/src/server.js, rôle « appareil »), dans la page. Il répond aux appels /api/… de l'interface,
// interceptés par shim.js, avec le code du serveur lui-même : db.js (base, fusion à l'écriture),
// sync.js (synchronisation par jeton avec votre serveur), fusion.js.
//
// Absent sur Android, et dit comme tel à l'interface : espaces partagés, exécution des veilles,
// Claude Code, instantanés de la base (l'export JSON les remplace).
import { Store } from './server/db.js';
import { SyncEngine } from './server/sync.js';

const DOC_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;     // comme server.js

function demarrer() {
  const store = new Store('mypilot.db');
  const sync = new SyncEngine(store, { log: m => console.log('[synchro]', m) }).start();
  const version = window.MP_VERSION || '?';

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

    if (parts[0] === 'settings') {
      if (m === 'GET') return rep(200, {
        mode: 'application', items: [],
        readonly: [
          { label: 'Données', value: 'base de l\'application, sur ce téléphone' },
          { label: 'Synchronisation', value: 'Options › Fichier, bloc Synchronisation : adresse de votre serveur et jeton' },
          { label: 'Claude Code', value: 'non disponible sur Android' },
        ],
      });
      return erreur(400, 'bad_request', 'Pas de réglages à modifier sur Android : la synchronisation se règle dans son bloc.');
    }

    if (parts[0] === 'backup') {
      if (parts[1] === 'info' && m === 'GET') return rep(200, { dir: null, canOpen: false, keep: 0 });
      if (!parts[1] && m === 'GET') return rep(200, []);
      return erreur(501, 'android', 'Pas d\'instantané de la base sur Android : exportez en JSON (Options › Import et export), '
        + 'et la synchronisation garde une copie sur votre serveur.');
    }

    if (parts[0] === 'claude') {
      if (parts[1] === 'status' && m === 'GET') return rep(200, { available: false, reason: 'android', message: 'Claude Code ne fonctionne pas sur Android' });
      return erreur(503, 'not_installed', 'Claude Code n\'est pas disponible sur Android');
    }

    if (parts[0] === 'veilles') {
      if (parts[1] === 'info' && m === 'GET') return rep(200, { executeur: 'serveur', mode: 'android', appareil: 'Android' });
      return erreur(503, 'android', 'Sur Android, les veilles sont exécutées par le serveur : leurs fiches arrivent ici par la synchronisation. '
        + 'Les essais se font depuis le serveur ou l\'application de bureau.');
    }

    if (parts[0] === 'partage') return absent('Les espaces partagés ne sont pas encore disponibles sur Android');
    if (parts[0] === 'changelog') return rep(200, '');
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

  window.__mpServeur = { traiter: traiterSur, store, sync };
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
