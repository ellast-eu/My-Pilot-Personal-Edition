#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
"""Construit web/pilot/index.html à partir de la version d'origine de My Pilot Pro (ex-PST·PILOT).

L'original reste intact dans vendor/ : pour reprendre une nouvelle version de la pro,
déposez-la dans vendor/, mettez à jour SOURCE ci-dessous et relancez ce script.
Chaque patch vérifie que son ancre existe une seule fois : s'il échoue, l'original a changé
à cet endroit et le patch doit être ajusté.

Usage : python3 scripts/build_pilot.py
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'vendor' / 'mypilot-pro-1.16-public.html'
TARGET = ROOT / 'web' / 'pilot' / 'index.html'

PATCHES = [
    # (description, motif, remplacement, regex?)
    # --- reprise de My Pilot Pro (3.21.0, 3.33.0, 3.38.0, 1.12-public, 1.16-public) ---
    ("avis de licence : en-tête de la perso (GNU GPL v3 ou ultérieure, comme la pro)",
     "  My Pilot Professional Edition — outil de pilotage d'activité en un seul fichier.\n",
     "  My Pilot Personal Edition — pilotage personnel, dérivé de My Pilot Professional Edition.\n"
     "  Source complète (serveur, application de bureau, Android) : dépôt My Pilot Personal Edition.\n", False),
    ("titre de l'onglet",
     r'<title>My Pilot Professional Edition</title>',
     '<title>My Pilot Personal Edition</title>', True),
    ("nom par défaut de l'application (en-tête, onglet, À propos, rapport)",
     'var NOM_DEFAUT = "My Pilot Professional Edition";',
     'var NOM_DEFAUT = "My Pilot Personal Edition";', False),
    ("onglet Veilles dans la navigation",
     '<button data-vue="idees">Idées</button>',
     '<button data-vue="idees">Idées</button>\n    <button data-vue="veilles">Veilles</button>', False),
    ("Diagnostic du poste remplacé par celui de My Pilot Personal Edition",
     # fermé sur la fin de SON bloc : l'ancienne ancre courait jusqu'au prochain « </div><div> » (381 lignes en 1.12)
     r"\+'<div class=\"bloc\" style=\"margin-top:18px\"><div class=\"bloc-tete\">"
     r"<h2>Diagnostic du poste</h2></div><div class=\"bloc-corps diag\">'.*?\n  \+'</div></div>'",
     "+(window.persoDiagnostic?window.persoDiagnostic():'')", True),
    ("listes gérables : la fenêtre de saisie de la couche perso",
     'saisirValeur("Nouvelle valeur à ajouter à la liste")',
     'window.persoSaisir("Nouvelle valeur à ajouter à la liste")', False),
    ("démarrage différé : la couche perso charge d'abord les données du serveur",
     '(function init(){', 'window.__pilotInit = (function init(){', False),
    ("fin du démarrage différé",
     r'(\n  if\(!localDispo\(\)\) setTimeout\(function\(\)\{\n    toast\("Sauvegarde automatique indisponible ici[^\n]*\n  \},1400\);\n)\}\)\(\);',
     r'\1});', True),
    ("plus de message « tampon du navigateur » : les données viennent du serveur",
     '  if(local) setTimeout(function(){ toast("Données reprises du tampon de ce navigateur") },500);\n', '', False),
    ("bloc Fichier de données remplacé par le bloc serveur et sauvegardes",
     # depuis la 1.5 chaque section d'Options est un bloc fermé : on ferme sur la fin du bloc lui-même
     r"return '<div class=\"bloc\"><div class=\"bloc-tete\"><h2>Fichier de données</h2></div>"
     r"<div class=\"bloc-corps\">'.*?\n  \+'</div></div>'",
     "return '<div class=\"bloc\"><div class=\"bloc-tete\"><h2>Données et sauvegardes</h2></div><div class=\"bloc-corps\">'\n"
     "    +(window.persoBlocDonnees?window.persoBlocDonnees():'')\n  +'</div></div>'", True),
    # --- modules professionnels retirés (assistance téléphonique, compteur de traitement) ---
    ("paramètres : plus de titre de compteur",
     "      +'<label class=\"champ\">Titre du compteur<input type=\"text\" id=\"titreDt\" value=\"'+esc(D.parametres.titre_compteur||\"\")+'\"></label>'\n",
     '', False),
    ("paramètres : plus d'interrupteurs Assistance téléphonique et Compteur",
     r"      \+'<label style=\"font-size:13\.5px;display:flex;gap:6px;align-items:center\">'\n        \+'<input type=\"checkbox\" id=\"modPerm\".*?Compteur de traitement</label>'\n", '', True),
    ("exports CSV DT/DICT et appels retirés",
     "      +'<button class=\"b creux\" data-act=\"exp-csvd\">Exporter le compteur de traitement (CSV)</button>'\n"
     "      +'<button class=\"b creux\" data-act=\"exp-csva\">Exporter les appels (CSV)</button>'\n",
     '', False),
    ("journal : plus de filtre ni de compte des appels",
     "    +'<span class=\"compte\">'+nbN+' note(s) · '+nbA+' appel(s)</span></div>'",
     "    +'<span class=\"compte\">'+nbN+' note(s)</span></div>'", False),
    ("journal : recherche dans les notes seules",
     "placeholder=\"Rechercher dans les notes et les appels…\"", "placeholder=\"Rechercher dans les notes…\"", False),
    ("journal : sélecteur notes/appels retiré",
     "    +'<select id=\"fjournal\">'+selOpts([[\"\",\"Notes et appels\"],[\"notes\",\"Notes seules\"],[\"appels\",\"Appels seuls\"]],filtreJournal)+'</select>'\n", '', False),
    ("journal vide : texte sans permanence",
     "Les notes et les appels de permanence apparaîtront ici.", "Les notes apparaîtront ici.", False),
    # --- nettoyage du cadre professionnel (v0.3) ---
    ("rubriques : plus de rubrique DT-DICT ni de récupération automatique (compteur, appels)",
     "'Les rubriques servent à rattacher les notes qui ne relèvent d\\'aucun dossier daté. "
     "Une note rattachée à rien n\\'apparaît nulle part : le Journal les regroupe dans un bloc "
     "« Notes sans rattachement », avec de quoi les ranger. '\n"
     "      +'Nom, famille et récupération automatique se modifient directement dans la liste : une rubrique "
     "n\\'a jamais besoin d\\'être supprimée pour être corrigée — et la supprimer détacherait ses notes sans retour. "
     "La récupération vaut le chrono du compteur ou la durée des appels ; une même source ne peut appartenir qu\\'à une rubrique.</div>'",
     "'Les rubriques servent à rattacher les notes qui ne relèvent d\\'aucune activité datée. "
     "Une note rattachée à rien se retrouve dans le bloc « Notes sans rattachement » du Journal. '\n"
     "      +'Nom et famille se modifient directement dans la liste : une rubrique n\\'a jamais besoin d\\'être "
     "supprimée pour être corrigée — et la supprimer détacherait ses notes sans retour.</div>'", False),
    ("listes : seulement celles du pilotage personnel",
     # depuis la 1.9 l'écran part du contenu du fichier : on se branche sur la fonction qui choisit
     # les listes et leur ordre ; les libellés de la perso vont dans LIBELLES_LISTES, où l'écran les lit
     "function ordreListes(){\n  var connues=[],autres=[];",
     "function ordreListes(){\n"
     "  if(window.persoListes) return window.persoListes().map(function(x){ LIBELLES_LISTES[x[0]]=x[1]; return x[0] });\n"
     "  var connues=[],autres=[];", False),
    ("jeux de statuts : seulement ceux du pilotage personnel",
     "function jeuxStatutsDispo(){\n  return listesDispo()",
     "function jeuxStatutsDispo(){\n  if(window.persoJeux) return window.persoJeux();\n  return listesDispo()", False),
    ("catégories : modèle personnel au lieu du modèle Enedis",
     "charger le modèle fourni (dossier, convocation, animation, transverse)",
     "rétablir les catégories personnelles (projet, maison, formation, démarche, loisir)", False),
    ("catégories : confirmation du modèle personnel",
     "Rétablir les 4 catégories d'origine ?", "Rétablir les 5 catégories personnelles ?", False),
    ("catégories : message du modèle personnel",
     'toast("Modèle fourni chargé")', 'toast("Catégories personnelles rétablies")', False),
    ("fiche activité : référence générique",
     '\'<label class="champ">Référence / n° dossier<input type="text" name="reference" value="\'+esc(c.reference)+\'" placeholder="\'+(cat==="convocation"?"N° de constat":"N° de dossier, d\\u2019affaire…")+\'"></label>\'',
     '\'<label class="champ">Référence<input type="text" name="reference" value="\'+esc(c.reference)+\'" placeholder="Ex. : n° de commande, de contrat…"></label>\'', False),
    ("liaison de note : filtre générique",
     'placeholder="Filtrer la liste (poste, référence, commune…)"',
     'placeholder="Filtrer la liste (libellé, commune…)"', False),
    ("liste des activités : filtre actives / archivées",
     "[[\"actifs\",\"Dossiers actifs\"]", "[[\"actifs\",\"Activités en cours\"]", False),
    ("rapport : tuiles du compteur et de la permanence retirées",
     "    +'<div class=\"rp-cle\"><div class=\"v\">'+o.dt.traites+'</div><div class=\"l\">dossiers traités au compteur</div><div class=\"e\">'+ecart(o.dt.traites,q.dt.traites)+'</div></div>'\n"
     "    +'<div class=\"rp-cle\"><div class=\"v\">'+o.perm.appels+'</div><div class=\"l\">appels de permanence</div><div class=\"e\">'+ecart(o.perm.appels,q.perm.appels)+'</div></div>'\n",
     "", False),
    ("rapport : activités suivies",
     "<div class=\"l\">dossiers suivis sur la période</div>", "<div class=\"l\">activités suivies sur la période</div>", False),
    ("rapport : nature des activités",
     "<h2>Nature des affaires</h2>", "<h2>Nature des activités</h2>", False),
    ("rapport : mention de confidentialité générique",
     "aucune référence de dossier et aucun '\n    +'identifiant de point de livraison. Édité le",
     "ni aucune référence. Édité le", False),
    ("rapport : mention courte générique",
     "'Aucune donnée nominative, aucune référence de dossier, aucune référence technique.'",
     "'Aucune donnée nominative ni référence.'", False),
    ("rapport : rattachement d'une activité à la période",
     "Un dossier est rattaché à la période '\n    +'dès qu\\'il y porte une trace d\\'activité",
     "Une activité est rattachée à la période '\n    +'dès qu\\'elle y porte une trace",
     False),
    # --- menu Pause ---
    ("pause : desserts, sans référence aux sessions de traitement",
     '["dessert","Desserts","Faciles — jamais proposés en session"]', '["dessert","Desserts","Faciles — jamais proposés d\'office"]', False),
    ("pause : proposition à la fin de n'importe quelle activité",
     "'<span><b>Quand je clôture un dossier, une convocation ou une animation</b>'\n"
     "      +'<em>Au moment où vous passez une activité en « Réalisé ».</em></span></label>'",
     "'<span><b>Quand je termine une activité</b>'\n"
     "      +'<em>Au moment où une activité passe à son statut de clôture (Réalisé, Terminé…).</em></span></label>'", False),
    ("pause : la carte vit sur le serveur",
     "'<div class=\"note-aide\">Cette carte est enregistrée avec vos données, dans '\n"
     "      +'<span class=\"mono\">'+esc(nomFichier)+'</span> : rien de plus à ouvrir le matin. '\n"
     "      +'Elle reste absente de tous les exports d\\'activité, et le bouton Exporter permet de la sortir à part.</div>'",
     "'<div class=\"note-aide\">Cette carte est enregistrée avec vos données sur le serveur. '\n"
     "      +'Elle n\\'apparaît dans aucun export d\\'activité ; le bouton Exporter permet de la sauvegarder à part.</div>'", False),
    # --- fenêtre À propos : celle de la perso, et deux journaux séparés (reprise 3.21.0) ---
    ("versions de la perso chargées avant le script principal",
     '</head>', '<script src="versions.js"></script>\n</head>', False),
    ("à propos : sous-titre du bandeau",
     r"""+'<div class="ap-sous">pilotage d\u2019activité</div>'""",
     r"""+'<div class="ap-sous">pilotage personnel</div>'""", False),
    ("à propos : présentation de la perso",
     "    +'<p class=\"ap-intro\">'+esc(nom)+' suit votre activité au quotidien : vos dossiers, '\n"
     "      +'vos rendez-vous, ce que vous en faites, le temps que vous y passez, et ce qu’il en '\n"
     "      +'reste à présenter.</p>'\n"
     "    +'<p class=\"ap-intro\">Un seul fichier, qui fonctionne hors ligne. Aucune connexion, aucun '\n"
     "      +'service tiers, aucune dépendance extérieure : vos données ne quittent jamais votre poste '\n"
     "      +'et vivent dans le fichier que vous liez.</p>'\n",
     "    +'<p class=\"ap-intro\">'+esc(nom)+' pilote votre vie personnelle au quotidien : vos activités '\n"
     "      +'et leurs tâches, votre journal, vos contacts, vos idées et vos veilles.</p>'\n"
     "    +'<p class=\"ap-intro\">Vos données vivent sur votre propre serveur et se synchronisent entre '\n"
     "      +'vos appareils ; l\\'application continue de fonctionner hors ligne. Les espaces partagés '\n"
     "      +'sont chiffrés de bout en bout. Claude n\\'intervient que lorsque vous le demandez, '\n"
     "      +'avec votre propre abonnement.</p>'\n", False),
    ("à propos : fonctionnement et base",
     "      +'<div>Fonctionnement<b>fichier unique, hors ligne</b></div>'",
     "      +'<div>Fonctionnement<b>serveur personnel, synchronisation, hors ligne possible</b></div>'\n"
     "      +'<div>Base<b>My Pilot Pro v'+esc(window.persoBase||\"\")+'</b></div>'", False),
    ("à propos : deux journaux séparés",
     "      +'<button class=\"lien\" data-act=\"ap-versions\">Journal des versions</button>'\n"
     "      +'<span class=\"note-aide\" style=\"margin:0\">'+JOURNAL_VERSIONS.length+' versions '\n"
     "      +'depuis la v'+esc(JOURNAL_VERSIONS[JOURNAL_VERSIONS.length-1][0])+'</span>'\n"
     "    +'</div>';",
     "      +'<button class=\"lien\" data-act=\"ap-versions-perso\">Journal des versions</button>'\n"
     "      +'<span class=\"note-aide\" style=\"margin:0\">'+(window.persoVersions||[]).length+' versions '\n"
     "      +((window.persoVersions||[]).length?'depuis la v'+esc(window.persoVersions[window.persoVersions.length-1][0]):'')+'</span>'\n"
     "    +'</div>'\n"
     "    +'<div class=\"ligne\" style=\"margin-top:6px\">'\n"
     "      +'<button class=\"lien\" data-act=\"ap-versions\">Journal de My Pilot Pro</button>'\n"
     "      +'<span class=\"note-aide\" style=\"margin:0\">'+JOURNAL_VERSIONS.length+' versions '\n"
     "      +'depuis la v'+esc(JOURNAL_VERSIONS[JOURNAL_VERSIONS.length-1][0])+', base de la perso</span>'\n"
     "    +'</div>';", False),
    ("à propos : un journal au choix",
     "function fragJournalVersions(){\n  return '<div class=\"diag\">'+JOURNAL_VERSIONS.map(",
     "function fragJournalVersions(liste){\n  return '<div class=\"diag\">'+(liste||JOURNAL_VERSIONS).map(", False),
    ("à propos : ouverture de l'un ou l'autre journal",
     "  if(page===\"versions\"){\n    arreterAnimApropos();\n    ouvrirModale(\"Journal des versions\",fragJournalVersions(),[",
     "  if(page===\"versions\"||page===\"versions-perso\"){\n    arreterAnimApropos();\n"
     "    ouvrirModale(page===\"versions\"?\"Journal de My Pilot Pro\":\"Journal des versions\","
     "fragJournalVersions(page===\"versions\"?JOURNAL_VERSIONS:(window.persoVersions||[])),[", False),
    ("à propos : bouton du journal de la perso",
     'else if(a==="ap-versions") ouvrirApropos("versions");',
     'else if(a==="ap-versions") ouvrirApropos("versions");\n    else if(a==="ap-versions-perso") ouvrirApropos("versions-perso");', False),
    # --- exports : au nom de la perso (1.12-public) ---
    ("exports : nom de l'application dans l'en-tête du fichier",
     'meta:{app:"My Pilot Professional Edition",',
     'meta:{app:"My Pilot Personal Edition",', False),
    ("exports : nom de l'application à l'enregistrement",
     'D.meta.app="My Pilot Professional Edition";',
     'D.meta.app="My Pilot Personal Edition";', False),
    ("exports : noms de fichiers de la perso (mypilot-pro-… → my-pilot-personal-edition-…)",
     'function telecharger(nom,contenu,mime){\n',
     'function telecharger(nom,contenu,mime){\n  nom=String(nom).replace(/^mypilot-pro-/,"my-pilot-personal-edition-");\n', False),
    ("exports : pas d'export des vérifications (CSV)",
     "      +'<button class=\"b creux\" data-act=\"exp-csvv\">Exporter les vérifications (CSV)</button>'\n",
     '', False),
    # --- rapport : pas de rapport dans la perso (1.12-public) ---
    ("rapport : rubriques du compteur et de l'assistance retirées de la liste",
     '  ["compteur","Compteur de traitement","Charge et production"],\n'
     '  ["permanence","Assistance t\\u00e9l\\u00e9phonique","Charge et production"],\n',
     '', False),
    ("rapport : ces deux rubriques ne sont jamais incluses",
     'function rapInclus(cle){ return !(D.parametres.rap_hors||{})[cle] }',
     'function rapInclus(cle){\n'
     '  if(cle==="compteur"||cle==="permanence") return false;\n'
     '  return !(D.parametres.rap_hors||{})[cle];\n'
     '}', False),
    ("export CSV : plus de renvoi vers l'onglet Rapport",
     "    +'<div class=\"note-aide\">Cette période ne vaut que pour les CSV. Celle du rapport se règle '\n"
     "      +'dans l\\'onglet Rapport.</div>'\n",
     "    +'<div class=\"note-aide\">Cette période ne vaut que pour les exports CSV.</div>'\n", False),
    ("onglet Rapport retiré de la navigation",
     '    <button data-vue="rapport">Rapport</button>\n', '', False),
    ("vue Rapport retirée du routage",
     '  else if(vueActive==="rapport") m.innerHTML=vueRapport();\n', '', False),
    ("couche perso et aide chargées après le script principal",
     '</body>', '<script src="aide.js"></script>\n<script src="perso.js"></script>\n</body>', False),
]


# Réglages propres à la version personnelle (absents de la pro, c'est normal).
CLES_PERSO = {'aide_bienvenue'}


def reglages_disparus(pro: str) -> list:
    """Réglages (D.parametres.xxx, v.parametres.xxx, P.xxx) que perso.js lit ou écrit et que la pro ne
    connaît plus. Un réglage que la pro a renommé laisse sinon la perso sans effet, en silence : en
    1.0-public « mod_dtdict » est devenu « mod_compteur », et le compteur de traitement est revenu."""
    perso = (ROOT / 'web' / 'pilot' / 'perso.js').read_text(encoding='utf-8')
    perso = re.sub(r'delete\s+[\w.]+\s*;', '', perso)          # nettoyer une ancienne clé est permis
    cles = set(re.findall(r'parametres\.([a-z_]{3,})', perso)) | set(re.findall(r'\bP\.([a-z_]{3,})\b', perso))
    return sorted(k for k in cles - CLES_PERSO if not re.search(r'\b' + k + r'\b', pro))


def remplacements_orphelins(pro: str) -> list:
    """Fonctions et constantes de la pro que perso.js remplace (« nom=… » en début de ligne) et que la
    pro ne définit plus : le remplacement ne servirait plus à rien, sans aucune erreur."""
    perso = (ROOT / 'web' / 'pilot' / 'perso.js').read_text(encoding='utf-8')
    noms = set(re.findall(r'^([A-Za-z_$][\w$]*)\s*=(?!=)', perso, flags=re.M))
    return sorted(n for n in noms
                  if not re.search(r'(?:function\s+' + re.escape(n) + r'\b|(?:var|let|const)\s+' + re.escape(n) + r'\b)', pro))


def main() -> int:
    src = SOURCE.read_text(encoding='utf-8')
    disparus = reglages_disparus(src)
    if disparus:
        print('perso.js utilise des réglages que la pro ne connaît pas : ' + ', '.join(disparus) + '.\n'
              '  Renommés dans la pro ? Suivre le nouveau nom dans perso.js. Propres à la perso ? Les ajouter à CLES_PERSO.',
              file=sys.stderr)
        return 1
    orphelins = remplacements_orphelins(src)
    if orphelins:
        print('perso.js remplace des fonctions ou constantes que la pro ne définit plus : ' + ', '.join(orphelins) + '.\n'
              '  Renommées dans la pro ? Suivre le nouveau nom dans perso.js.', file=sys.stderr)
        return 1
    out = src
    for desc, pat, rep, is_re in PATCHES:
        n = len(re.findall(pat, out, flags=re.S)) if is_re else out.count(pat)
        if n != 1:
            print(f"Patch impossible ({desc}) : ancre trouvée {n} fois", file=sys.stderr)
            return 1
        out = re.sub(pat, lambda m: m.expand(rep), out, count=1, flags=re.S) if is_re else out.replace(pat, rep, 1)
    header = ('<!-- Généré par scripts/build_pilot.py depuis ' + SOURCE.name +
              ' : ne pas modifier ici, modifier le script ou web/pilot/perso.js -->\n')
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(out.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + header, 1), encoding='utf-8')
    print(f"{TARGET.relative_to(ROOT)} : {len(PATCHES)} patchs appliqués")
    return 0


if __name__ == '__main__':
    sys.exit(main())
