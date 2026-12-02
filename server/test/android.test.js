// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// L'application Android exécute db.js, sync.js et fusion.js tels quels, sur android/web/plateforme.js
// (base SQLite du téléphone par un pont qui reçoit des requêtes complètes). Ces tests font tourner ce
// même assemblage — pont simulé par une vraie base SQLite — pour qu'un changement du serveur qui le
// casserait se voie ici.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync as NodeDb } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ICI, '..', 'src');
const ANDROID = path.join(ICI, '..', '..', 'android', 'web');

let dossier, mod, base, hub, urlHub;
const JETON = 'jeton-de-test-0123456789';

before(async () => {
  // comme build.sh : le code du serveur, sa plateforme remplacée par la variante Android
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'android-'));
  const srv = path.join(dossier, 'server'), ven = path.join(dossier, 'vendor');
  fs.mkdirSync(srv); fs.mkdirSync(ven);
  for (const f of ['db.js', 'sync.js', 'fusion.js', 'espaces.js', 'veilles.js', 'settings.js']) fs.copyFileSync(path.join(SRC, f), path.join(srv, f));
  for (const f of ['plateforme.js', 'chiffre.js']) fs.copyFileSync(path.join(ANDROID, f), path.join(srv, f));
  fs.copyFileSync(path.join(ANDROID, 'vendor', 'noble.js'), path.join(ven, 'noble.js'));
  base = new NodeDb(':memory:');
  globalThis.window = globalThis;
  globalThis.MPSql = {   // même contrat que MainActivity.PontSql
    exec(sql) { try { base.exec(sql); return '{}'; } catch (e) { return JSON.stringify({ erreur: e.message }); } },
    query(sql) { try { return JSON.stringify({ lignes: base.prepare(sql).all() }); } catch (e) { return JSON.stringify({ erreur: e.message }); } },
    run(sql) { try { const r = base.prepare(sql).run(); return JSON.stringify({ changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }); } catch (e) { return JSON.stringify({ erreur: e.message }); } },
  };
  // même contrat que MainActivity.PontReseau.brute : la requête faite par Node (réseau local compris
  // quand reseauLocal), réponse par __mpBrutRetour ; seul https est accepté, comme sur le téléphone,
  // sauf pour ce banc (http local)
  const nodePf = await import('../src/plateforme.js');
  globalThis.MPNet = {
    brute(id, methode, url, entetes, corps, reseauLocal, maxOctets, delai) {
      nodePf.requeteHttp(url, { methode, entetes: JSON.parse(entetes), corps: corps || undefined, reseauLocal, maxOctets, delai })
        .then(r => globalThis.__mpBrutRetour(id, r.status, r.location, r.texte, null, null),
              e => globalThis.__mpBrutRetour(id, 0, '', '', e.code || 'reseau', e.message));
    },
  };
  mod = {
    plateforme: await import(path.join(dossier, 'server', 'plateforme.js')),
    db: await import(path.join(dossier, 'server', 'db.js')),
    sync: await import(path.join(dossier, 'server', 'sync.js')),
    espaces: await import(path.join(dossier, 'server', 'espaces.js')),
    chiffre: await import(path.join(dossier, 'server', 'chiffre.js')),
    veilles: await import(path.join(dossier, 'server', 'veilles.js')),
    settings: await import(path.join(dossier, 'server', 'settings.js')),
  };
  const { createApp } = await import('../src/server.js');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
  hub = createApp({ dataDir: d, autoSnapshot: false, syncEngine: false, veilles: false, syncToken: JETON, mode: 'serveur', log: () => {} });
  await new Promise(r => hub.server.listen(0, '127.0.0.1', r));
  urlHub = `http://127.0.0.1:${hub.server.address().port}`;
});

after(() => {
  hub?.server.close(); hub?.store.close();
  delete globalThis.MPSql; delete globalThis.MPNet;
  fs.rmSync(dossier, { recursive: true, force: true });
});

test('android : SHA-1 identique à celui de Node (mêmes identifiants de fiches sur tous les appareils)', () => {
  for (const t of ['', 'abc', 'é€😀', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'chantiers0{"a":1}'])
    assert.equal(mod.plateforme.sha1Hex(t), crypto.createHash('sha1').update(t).digest('hex'), JSON.stringify(t));
});

test('android : paramètres écrits en littéraux, textes piégés intacts', () => {
  const { lier, instructions } = mod.plateforme;
  const b = new NodeDb(':memory:'); b.exec('CREATE TABLE t(a, b INTEGER)');
  for (const p of ["l'apostrophe", 'a ? b', "'); DROP TABLE t; --", '{"t":"l\'été ? oui"}', 'é€😀\nligne']) {
    b.exec(lier('INSERT INTO t(a, b) VALUES (?, ?)', [p, 7]));
    assert.deepEqual({ ...b.prepare(lier('SELECT a, b FROM t WHERE a = ? AND b > ?', [p, 6])).get() }, { a: p, b: 7 });
  }
  assert.equal(lier("SELECT 'a?b' WHERE ? = 1", [1]), "SELECT 'a?b' WHERE 1 = 1");
  assert.throws(() => lier('SELECT ?, ?', [1]), /paramètre manquant/);
  assert.equal(instructions("CREATE TABLE a(x);\n  CREATE TABLE b(y TEXT DEFAULT ';'); ALTER TABLE a ADD COLUMN z;").length, 3);
});

test('android : le SQL de db.js reste compatible SQLite 3.8 (Android 6)', () => {
  const sql = fs.readFileSync(path.join(SRC, 'db.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(sql, /ON CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE/i, 'UPSERT : Android 11 minimum');
  assert.doesNotMatch(sql, /\bRETURNING\b/i, 'RETURNING : SQLite 3.35');
  assert.doesNotMatch(sql, /\bOVER\s*\(/i, 'fonctions de fenêtre : SQLite 3.25');
  assert.doesNotMatch(sql, /->>|json_extract/i, 'fonctions JSON : absentes de certains Android');
});

test('android : base locale, synchronisation, hors ligne et fusion avec un ordinateur de bureau', async () => {
  const { Store } = mod.db, { SyncEngine } = mod.sync;
  const tel = new Store('mypilot.db');
  assert.equal(tel.schemaVersion, 5);
  const syncT = new SyncEngine(tel, {}); syncT.setConfig({ url: urlHub + '/pilot/', token: JETON, enabled: false });
  assert.equal(syncT.config().url, urlHub);
  const { Store: StoreNode } = await import('../src/db.js');
  const { SyncEngine: SyncNode } = await import('../src/sync.js');
  const bureau = new StoreNode(':memory:'); const syncB = new SyncNode(bureau, {});
  syncB.setConfig({ url: urlHub, token: JETON, enabled: false });

  tel.putDoc('pilot', { chantiers: [{ id: 'c1', libelle: 'Salle de bain', statut: 'En cours', note: '' }] }, 0);
  assert.ok((await syncT.run('manuel')).ok);
  assert.ok((await syncB.run('manuel')).ok);
  assert.equal(bureau.getDoc('pilot').data.chantiers[0].libelle, 'Salle de bain');

  // deux champs différents de la même fiche, chacun de son côté, dont un hors ligne
  const a = tel.getDoc('pilot'); a.data.chantiers[0].statut = 'Réalisé'; tel.putDoc('pilot', a.data, a.rev);
  const b = bureau.getDoc('pilot'); b.data.chantiers[0].note = 'carrelage choisi'; bureau.putDoc('pilot', b.data, b.rev);
  const port = hub.server.address().port;
  await new Promise(r => hub.server.close(r));
  const horsLigne = await syncT.run('manuel');
  assert.equal(horsLigne.ok, false);
  assert.equal(syncT.status().pending, 1, 'la modification attend le retour du réseau');
  await new Promise(r => hub.server.listen(port, '127.0.0.1', r));
  for (const s of [syncB, syncT, syncB, syncT]) assert.ok((await s.run('manuel')).ok);
  const t = tel.getDoc('pilot').data.chantiers[0];
  assert.deepEqual(t, { id: 'c1', libelle: 'Salle de bain', statut: 'Réalisé', note: 'carrelage choisi' });
  assert.deepEqual(bureau.getDoc('pilot').data.chantiers[0], t);
  assert.equal(syncT.status().pending, 0);
});

test('android : chiffrement identique à celui de Node (espaces lisibles des deux côtés)', async () => {
  const N = await import('../src/chiffre.js'), A = mod.chiffre;
  const idN = N.nouvelleIdentite(), idA = A.nouvelleIdentite(), cle = N.nouvelleCle(), ctx = 'abcdef0123456789|0|m';
  assert.equal(A.desenvelopper({ priv: idA.priv, pubSource: idN.pub, env: N.envelopper({ priv: idN.priv, pubDest: idA.pub, cle, contexte: ctx }), contexte: ctx }), cle);
  assert.equal(N.desenvelopper({ priv: idN.priv, pubSource: idA.pub, env: A.envelopper({ priv: idA.priv, pubDest: idN.pub, cle, contexte: ctx }), contexte: ctx }), cle);
  const meta = { doc: 's-abcdef0123456789', coll: 'ideas', id: 'i1', hlc: '0001764661234567-000001-abc' }, data = { titre: "L'été ? 😀" };
  assert.deepEqual(N.ouvrir({ 0: cle }, meta, A.sceller(cle, 0, meta, data)), data);
  assert.deepEqual(A.ouvrir({ 0: cle }, meta, N.sceller(cle, 0, meta, data)), data);
  assert.throws(() => A.ouvrir({ 0: cle }, { ...meta, id: 'i2' }, N.sceller(cle, 0, meta, data)));
  assert.equal(A.empreinte(idN.pub), N.empreinte(idN.pub));
  assert.equal(A.preuve('s', 'm'), N.preuve('s', 'm'));
});

test('android : espace partagé entre le téléphone et l\'ordinateur d\'une autre personne', async () => {
  // le téléphone (Store et Espaces du serveur, plateforme Android) crée l'espace chez son serveur privé
  const { Store } = mod.db, { SyncEngine } = mod.sync, { Espaces } = mod.espaces;
  base.exec('DROP TABLE IF EXISTS schema_version');   // base neuve pour ce scénario
  for (const t of base.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) base.exec(`DROP TABLE IF EXISTS "${t.name}"`);
  const tel = new Store('mypilot.db');
  const syncT = new SyncEngine(tel, {}); syncT.setConfig({ url: urlHub, token: JETON, enabled: false });
  const espT = new Espaces(tel, { configPrivee: () => syncT.config() });
  // l'ordinateur de Paul : application de bureau classique
  const { createApp } = await import('../src/server.js');
  const dp = fs.mkdtempSync(path.join(os.tmpdir(), 'paul-'));
  const paul = createApp({ dataDir: dp, autoSnapshot: false, mode: 'application', log: () => {} });
  await new Promise(r => paul.server.listen(0, '127.0.0.1', r));
  const P = `http://127.0.0.1:${paul.server.address().port}`;
  const call = (p, method = 'GET', body) => fetch(P + p, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    .then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
  try {
    espT.setIdentite({ nom: 'Stella (téléphone)' });
    const sp = await espT.creer('Nous');
    assert.equal(sp.status, 'actif');
    const inv = await espT.inviter(sp.id, { role: 'membre' });
    await call('/api/partage/identite', 'PUT', { nom: 'Paul' });
    const j = await call('/api/partage/rejoindre', 'POST', { lien: inv.lien });
    assert.equal(j.status, 200, JSON.stringify(j.body));
    await espT.run('manuel');                                   // le téléphone vérifie la preuve et remet la clé
    const p = await call('/api/partage/sync', 'POST');
    assert.equal(p.body.espaces[0].status, 'actif', p.body.espaces[0].last_error);
    const doc = 's-' + sp.id;
    // idée créée sur le téléphone → lue par Paul
    tel.putDoc(doc, { ideas: [{ id: 'i1', titre: 'Potager en carrés' }] }, tel.docRev(doc)?.rev ?? 0);
    await espT.run('manuel'); await call('/api/partage/sync', 'POST');
    const dP = (await call('/api/docs/' + doc)).body;
    assert.deepEqual(dP.data.ideas.map(i => i.titre), ['Potager en carrés']);
    // Paul modifie → le téléphone lit
    dP.data.ideas[0].titre = 'Potager en carrés surélevés';
    assert.equal((await call('/api/docs/' + doc, 'PUT', { data: dP.data, baseRev: dP.rev })).status, 200);
    await call('/api/partage/sync', 'POST'); await espT.run('manuel');
    assert.deepEqual(tel.getDoc(doc).data.ideas.map(i => i.titre), ['Potager en carrés surélevés']);
    // l'hôte ne garde que du chiffré
    const brut = hub.store.db.prepare('SELECT data FROM records WHERE doc=?').all(doc).map(r => r.data).join(' ');
    assert.doesNotMatch(brut, /Potager/);
    assert.deepEqual(espT.status().espaces[0].membres.map(m => m.nom).sort(), ['Paul', 'Stella (téléphone)']);
  } finally {
    espT.stop(); paul.server.close(); paul.store.close();
  }
});

test('android : une veille exécutée par le téléphone (veilles.js tel quel, réseau par le pont)', async () => {
  const RSS = '<?xml version="1.0"?><rss version="2.0"><channel><title>Flux</title>'
    + '<item><title>Faille OpenSSH</title><link>https://ex.org/1</link><guid>g1</guid><pubDate>' + new Date().toUTCString() + '</pubDate></item>'
    + '<item><title>Recette de crêpes</title><link>https://ex.org/2</link><guid>g2</guid><pubDate>' + new Date().toUTCString() + '</pubDate></item>'
    + '</channel></rss>';
  const flux = http.createServer((q, r) => {
    if (q.url === '/ancien') { r.writeHead(301, { Location: '/rss' }); r.end(); return; }
    r.writeHead(200, { 'content-type': 'application/rss+xml' }); r.end(RSS);
  });
  await new Promise(r => flux.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${flux.address().port}`;
  try {
    const { Store } = mod.db, { Veilles } = mod.veilles;
    // réseau local refusé par défaut, comme sur le serveur
    await assert.rejects(mod.veilles.telecharger(url + '/rss'), e => e.code === 'prive');
    const store = new Store('android.db');
    const vl = new Veilles(store, { mode: 'application', reseauLocal: true });
    assert.equal(vl.moi(), 'appareil:' + store.deviceId);
    const v = { id: 'vt1', nom: 'Sécurité', actif: true, executeur: vl.moi(), sources: [{ url: url + '/ancien' }],
      filtres: { inclure: 'faille' }, rythme: { type: 'heures', n: 6 }, sortie: { notifier: true } };
    store.putRecord('veilles', 'veilles', v.id, v);
    const r = await vl.executer(v);
    assert.equal(r.nouveaux.length, 1, 'redirection suivie, filtre appliqué');
    assert.equal(r.nouveaux[0].titre, 'Faille OpenSSH');
    assert.match(r.nouveaux[0].k, /^k[0-9a-f]{16}$/);
    const doc = store.getDoc('veilles').data;
    assert.equal(doc.fiches.length, 1);
    assert.equal(doc.fiches[0].par, vl.moi());
    // même clé d'élément que sur l'ordinateur : pas de doublon d'un appareil à l'autre
    const nodeV = await import('../src/veilles.js');
    assert.equal(r.nouveaux[0].k, nodeV.cleItem({ guid: 'g1' }));
    // second passage : rien de nouveau
    assert.equal((await vl.executer(v)).nouveaux.length, 0);
    // réglages : identifiants France Travail enregistrés sur le téléphone
    const st = new mod.settings.Settings(store, { mode: 'application' });
    st.update({ ft_client_id: 'mon-id' });
    assert.equal(st.get('ft_client_id'), 'mon-id');
    store.close();
  } finally { flux.close(); }
});
