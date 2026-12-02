// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// Chargé avant tout autre script, dans la page principale et dans le cadre du Cristallisoir.
//
//  - Les appels de l'interface à /api/… sont servis par le serveur local (serveur-local.js),
//    sans réseau. Ceux qui partent avant qu'il soit prêt attendent qu'il le soit.
//  - La synchronisation vers votre serveur (…/api/sync) et les échanges avec l'hôte d'un espace
//    partagé (…/api/spaces/…), sur un autre domaine, passent par le pont réseau
//    Java « MPNet » : pas de restriction entre domaines (CORS), et le serveur n'a rien à changer.
//  - Tout le reste passe par le réseau, comme dans un navigateur.
//  - Notifications : le navigateur intégré n'a pas window.Notification ; elle est remplacée par le
//    pont Java « MPNotif » (notifications du système), et la page sait quand l'application est en
//    arrière-plan (MainActivity pose window.__mpArrierePlan).
(function () {
  'use strict';
  var origine = location.origin;
  var fetchNatif = window.fetch.bind(window);

  /* le serveur local est celui de la page principale ; un cadre (Cristallisoir) passe par elle */
  function serveurPret() {
    var haut = null;
    try { if (window.top !== window && window.top.__mpRouteurPret) haut = window.top.__mpRouteurPret; } catch (e) {}
    if (haut) return haut;
    if (!window.__mpRouteurPret) {
      window.__mpRouteurPret = new Promise(function (ok) { window.__mpRouteurResoudre = ok; });
    }
    return window.__mpRouteurPret;
  }
  if (window.top === window) serveurPret();

  function corpsJson(init) {
    var b = init && init.body;
    if (b === undefined || b === null || b === '') return null;
    if (typeof b !== 'string') return null;
    try { return JSON.parse(b); } catch (e) { return null; }
  }

  function reponse(r) {
    var texte = typeof r.body === 'string' ? r.body : JSON.stringify(r.body === undefined ? null : r.body);
    return new Response(texte, { status: r.status, headers: { 'Content-Type': typeof r.body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8' } });
  }

  /* ---------- pont réseau (synchronisation) ---------- */
  var attente = {}, numero = 0;
  window.__mpNetRetour = function (id, status, type, corps, urlFinale, erreur) {
    var p = attente[id]; if (!p) return; delete attente[id];
    if (erreur) { p.ko(new TypeError('fetch failed : ' + erreur)); return; }
    var r = new Response(status === 204 ? null : corps, { status: status, headers: type ? { 'Content-Type': type } : {} });
    try { Object.defineProperty(r, 'url', { value: urlFinale || '' }); } catch (e) {}
    p.ok(r);
  };
  function parPont(url, init) {
    init = init || {};
    var entetes = {};
    var h = init.headers || {};
    if (typeof Headers !== 'undefined' && h instanceof Headers) h.forEach(function (v, k) { entetes[k] = v; });
    else Object.keys(h).forEach(function (k) { entetes[k] = String(h[k]); });
    var id = ++numero;
    return new Promise(function (ok, ko) {
      attente[id] = { ok: ok, ko: ko };
      try {
        window.MPNet.requete(id, String(init.method || 'GET').toUpperCase(), url, JSON.stringify(entetes),
          typeof init.body === 'string' ? init.body : '');
      } catch (e) { delete attente[id]; ko(new TypeError('fetch failed : ' + e.message)); }
    });
  }

  window.fetch = function (entree, init) {
    var brute = typeof entree === 'string' ? entree : entree instanceof URL ? entree.href : entree && entree.url;
    var url;
    try { url = new URL(brute, location.href); } catch (e) { return fetchNatif(entree, init); }
    if (url.origin === origine && url.pathname.indexOf('/api/') === 0) {
      var methode = String((init && init.method) || (entree && entree.method) || 'GET').toUpperCase();
      var corps = corpsJson(init);
      return serveurPret().then(function (s) {
        return s.traiter(methode, url.pathname.slice(5), url.searchParams, corps);
      }).then(reponse);
    }
    // synchronisation privée, hôtes des espaces partagés, Claude chez votre serveur : par le pont réseau Java
    if (url.origin !== origine && window.MPNet && /\/api\/(sync|spaces(\/.*)?|claude(\/status)?)$/.test(url.pathname)) return parPont(url.href, init);
    return fetchNatif(entree, init);
  };

  /* ---------- notifications du système ---------- */
  if (window.top === window && window.MPNotif) {
    // l'application en arrière-plan compte comme une page sans focus (perso.js notifie alors au lieu d'afficher un message)
    var focusNatif = document.hasFocus.bind(document);
    document.hasFocus = function () { return window.__mpArrierePlan ? false : focusNatif(); };
    window.__mpArrierePlan = false;

    var clics = {}, attentesPermission = [];
    var VUE_PAR_TAG = { 'mppe-recues': 'idees', 'mppe-idees': 'idees', 'mppe-chantiers': 'chantiers', 'mppe-veilles': 'veilles' };
    function MPNotification(titre, options) {
      options = options || {};
      this.title = String(titre); this.body = String(options.body || ''); this.tag = String(options.tag || 'mppe');
      this.onclick = null;
      clics[this.tag] = this;
      try { window.MPNotif.afficher(this.title, this.body, this.tag); } catch (e) {}
    }
    MPNotification.prototype.close = function () {};
    Object.defineProperty(MPNotification, 'permission', { get: function () { try { return window.MPNotif.permission(); } catch (e) { return 'denied'; } } });
    MPNotification.requestPermission = function () {
      return new Promise(function (ok) {
        attentesPermission.push(ok);
        if (attentesPermission.length === 1) { try { window.MPNotif.demander(); } catch (e) { window.__mpNotifPermission('denied'); } }
      });
    };
    window.__mpNotifPermission = function (etat) {
      var l = attentesPermission; attentesPermission = [];
      l.forEach(function (ok) { ok(etat); });
    };
    /* notification touchée : le gestionnaire de la page, sinon l'onglet correspondant */
    window.__mpNotifClic = function (tag) {
      var n = clics[tag];
      if (n && typeof n.onclick === 'function') { try { n.onclick({ target: n }); return; } catch (e) {} }
      var vue = VUE_PAR_TAG[tag];
      try { if (vue && typeof rendre === 'function') { vueActive = vue; rendre(); } } catch (e) {}  // globales de la page
    };
    window.Notification = MPNotification;
  }
})();
