// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
/* My Pilot Personal Edition — journal des versions de la perso.
 * Chargé dans <head>, avant le script principal (voir scripts/build_pilot.py) :
 * la fenêtre À propos l'affiche à part, au-dessus du journal de My Pilot Pro.
 * Une ligne par version, de la plus récente à la plus ancienne ; le détail est dans CHANGELOG.md.
 */
window.persoVersions=[
 ["0.25.0","Android : notifications du système (espaces partagés, veilles) et veilles exécutées par le téléphone."],
 ["0.24.1","Compteur de traitement de nouveau masqué (réglage renommé dans la pro)."],
 ["0.24.0","Android : espaces partagés (chiffrement compatible avec l'ordinateur) et Claude par votre serveur."],
 ["0.23.0","Application Android complète : interface embarquée, données sur le téléphone, travail hors ligne, synchronisation avec votre serveur comme un ordinateur."],
 ["0.22.0","Base My Pilot Pro 1.16-public. Licence GNU GPL v3 ou ultérieure, comme la pro."],
 ["0.21.0","Application Android : l'interface de votre serveur en plein écran, exports et imports de fichiers, bouton Retour. Exports au nom de la perso."],
 ["0.20.0","Base My Pilot Pro 1.12-public : Options dans le bandeau et en six sections, échéance qui dit si c'est un engagement ou un rappel, calcul de charge, profils d'import ; plus d'onglet Rapport."],
 ["0.19.0","Base My Pilot Pro 3.38.0 : suivi de projet (onglet Projets, jalons, avancement, échéance qui ne se reporte pas sans motif), types d'événement ; l'onglet Données s'appelle Options."],
 ["0.18.0","Base My Pilot Pro 3.33.0 : onglet Calendrier, bouton Accompagnement, Reporter sur les tâches, rapport « Charge à venir ». Nom My Pilot Personal Edition partout."],
 ["0.17.1","Service systemd compatible Podman (service utilisateur sans root) ; « reload » reconstruit l'image."],
 ["0.17.0","Démarrage automatique par systemd, avec Docker Compose ou directement avec Node.js."],
 ["0.16.1","Synchronisation : adresse du serveur ramenée à sa racine (…/pilot retiré)."],
 ["0.16.0","Page de connexion à la place de la fenêtre du navigateur ; motif précis des refus de synchronisation."],
 ["0.15.0","Base My Pilot Pro 3.21.0 : fenêtre À propos propre à la perso, deux journaux des versions séparés."],
 ["0.14.1","En-tête stable sur fenêtre étroite ou en portrait : ligne d'état sur une deuxième ligne fixe, largeurs réservées."],
 ["0.14.0","Aide intégrée (bouton Aide, F1, recherche) et fenêtre de bienvenue au premier lancement."],
 ["0.13.0","Veilles : sources CISA KEV, NVD et France Travail, filtres score CVSS et contrats, questions de révision hebdomadaires."],
 ["0.12.0","Veilles : notes, résumés, actions proposées et synthèse par Claude, avec plafond quotidien."],
 ["0.11.0","Onglet Veilles : flux RSS et Atom, filtres, rythme, exécution par le serveur ou un appareil, fiches."],
 ["0.10.0","Partage : fusion champ par champ, nouvelle clé au retrait d'un membre, rôle lecteur."],
 ["0.9.0","Activités partagées : tâches attribuées, notes signées, boîte Reçues étendue aux activités."],
 ["0.8.0","Partage d'idées dans le Cristallisoir, boîte Reçues et notifications."],
 ["0.8.0-a","Espaces partagés chiffrés de bout en bout, invitations par lien, exposition par Caddy."],
 ["0.7.1","Correctifs : saisie « Ajouter à la liste » dans l'application de bureau, listes déroulantes qui ne débordent plus."],
 ["0.7.0","Réglages modifiables depuis l'application : mot de passe, jetons, Claude Code, instantanés."],
 ["0.6.0","Application de bureau autonome et synchronisation fiche par fiche avec le serveur."],
 ["0.5.2","Pause et libellés sans référence professionnelle."],
 ["0.5.1","Préfixe technique my-pilot-personal-edition et archive versionnée."],
 ["0.5.0","Nom par défaut My Pilot Personal Edition ; rapports de période retirés."],
 ["0.4.0","Idées : fiches en fenêtres centrées, idée unifiée modifiable avant de créer l'activité."],
 ["0.3.0","Restes du cadre professionnel retirés, diagnostic propre, listes limitées aux catégories actives."],
 ["0.2.0","Assistance téléphonique et compteur retirés ; catégories des idées partagées avec les activités."],
 ["0.1.0","Première version : pilotage personnel sur serveur, Cristallisoir intégré, pont Claude Code."]
];
