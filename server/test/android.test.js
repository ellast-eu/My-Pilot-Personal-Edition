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

const ICI = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ICI, '..', 'src');
const ANDROID = path.join(ICI, '..', '..', 'android', 'web');

let dossier, mod, base, hub, urlHub;
const JETON = 'jeton-de-test-0123456789';

before(async () => {
  // comme build.sh : le code du serveur, sa plateforme remplacée par la variante Android
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'android-'));
  for (const f of ['db.js', 'sync.js', 'fusion.js']) fs.copyFileSync(path.join(SRC, f), path.join(dossier, f));
  fs.copyFileSync(path.join(ANDROID, 'plateforme.js'), path.join(dossier, 'plateforme.js'));
  base = new NodeDb(':memory:');
  globalThis.window = globalThis;
  globalThis.MPSql = {   // même contrat que MainActivity.PontSql
    exec(sql) { try { base.exec(sql); return '{}'; } catch (e) { return JSON.stringify({ erreur: e.message }); } },
    query(sql) { try { return JSON.stringify({ lignes: base.prepare(sql).all() }); } catch (e) { return JSON.stringify({ erreur: e.message }); } },
    run(sql) { try { const r = base.prepare(sql).run(); return JSON.stringify({ changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }); } catch (e) { return JSON.stringify({ erreur: e.message }); } },
  };
  mod = {
    plateforme: await import(path.join(dossier, 'plateforme.js')),
    db: await import(path.join(dossier, 'db.js')),
    sync: await import(path.join(dossier, 'sync.js')),
  };
  const { createApp } = await import('../src/server.js');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'));
  hub = createApp({ dataDir: d, autoSnapshot: false, syncEngine: false, veilles: false, syncToken: JETON });
  await new Promise(r => hub.server.listen(0, '127.0.0.1', r));
  urlHub = `http://127.0.0.1:${hub.server.address().port}`;
});

after(() => {
  hub?.server.close(); hub?.store.close();
  delete globalThis.MPSql;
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
