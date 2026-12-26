# Plan de tests et critères d'acceptation

## A. Exécutés (automatiques, reproductibles)

Environnement : Node v22.22.2, Chromium headless (chromium-1194) piloté par Playwright 1.56.0, horloge simulée (`page.clock`), pages maquettes servies sous `https://www.jeuxvideo.com/…` (réseau intercepté). Gestionnaire de userscripts : **aucun** (script injecté directement).

```bash
node tests/generator.test.js       # 31 tests : dictionnaire, accents, forces, mélange, dates, générateur (400 jours)
node tests/browser.test.js         # 192 tests navigateur (nécessite playwright + chromium)
node tests/v2.test.js              # moteur v2 : rotation, mots composés, anciennes grilles
node tests/learn.test.js           # 45 tests « Comprendre le mot » (v2.0.0) : activation à minuit Paris, fiche, accessibilité, réseau, mobile, version anglaise
node tools/check-explic.js         # validation des explications FR et EN (words/explic, words/explic-en)
```

Derniers résultats (v0.10.0) : **31/31** et **184/184** (sorties brutes : `tests/unit-output.txt`, `tests/browser-output.txt`, `tests/browser-results.json`).

| Critère | Couvert par |
|---|---|
| Grille identique pour tous, déterministe | génération double sur 20 jours échantillonnés + 366 grilles distinctes |
| Aucune date sans grille, grilles connexes, mots H et V, aucun mot accidentel | 366 jours |
| Taille/difficulté par jour de semaine | 366 jours |
| Bascule de jour à minuit Paris (CET/CEST, veille changement d'heure) | `parisDate` |
| Série / record | 5 cas dont jour manquant et jour en cours |
| Intégrité du dictionnaire (doublons, indices contenant une réponse) | unitaire |
| Bouton en fin de fil d'Ariane sur maquettes de liste, de topic (« Topic … »), en ol/li, ou titre h2 ; 1280/375/320 px ; jamais dans un lien ; repli si le site rogne le bouton ; flottant sur liste/topic/sous-forum sans repère ; absent hors forums | navigateur |
| Re-rendu du titre par le site | navigateur |
| Repli flottant uniquement sur liste sans titre ; aucun bouton sur page topic | navigateur |
| Double injection | navigateur |
| Saisie, correction, accents, caractères invalides, Backspace | navigateur |
| Sens au 1er/2e clic, Espace, flèches en bord de grille, tabulation unique, Échap + focus | navigateur |
| Chrono : actif, pause fermé, pause onglet masqué, plafond de veille, figé à la victoire | navigateur |
| Indice, vérification (y compris sans effet à vide), effacer sans triche, confirmation | navigateur |
| Victoire complète, verrouillage, cases en lecture seule, stats, partage sans spoiler | navigateur |
| Persistance (rechargement, partielle et terminée), 2 onglets | navigateur |
| Stockage corrompu / injection | 6 cas |
| Changement de jour page ouverte | navigateur |
| Mobile 375 px (13×13) : dans l'écran, police 16 px, boutons ≥ 40 px | navigateur (émulation) |
| Aucune requête réseau, aucune erreur JS | navigateur |
| Anti-répétition (≥ 4 jours), aucun mot commun entre jours consécutifs, familles équilibrées | unitaire (400 jours) |
| Régression : grilles avant le 28/10/2026 identiques à la v0.3.0 | unitaire |
| Clés v04, séries conservées après mise à jour | navigateur |
| Chaque mot a une force 1-6 ; chaque grille contient 20-50 % de chaque palier ; taille fixe 11×11 ; part de mots difficiles stable selon le jour et la période | unitaire (400 jours) |
| Accents : base NFC, saisie é è ê à ç, ligatures, décomposé → NFC, ETE ≠ ÉTÉ | unitaire |
| Accents dans le navigateur : minuscule → majuscule accentuée, mot sans accents refusé, mauvais accent refusé, barre d'accents, ligature, touche morte simulée, persistance | navigateur |
| Grilles du 23/10 au 30/10 identiques aux versions précédentes | unitaire |
| Force affichée sur chaque indice et dans la barre de définition | navigateur |
| Aucun indice ne contient sa réponse ; aucune grille avec deux mots qui se dévoilent | unitaire |
| Init 13×13, CPU ×6 < 1 s (mesuré 314 ms) | navigateur |

## B. À effectuer (non exécutés — requis avant publication)

À faire par une personne, sur le **vrai** jeuxvideo.com, connecté ou non :

| # | Test | Résultat attendu | Statut |
|---|---|---|---|
| M1 | Forum Blabla 18-25 ans (liste) sur PC, Tampermonkey (Chrome) | Bouton à droite de « Forum Blabla 18-25 ans », même ligne, mise en page native inchangée | À faire |
| M2 | Idem, Violentmonkey (Chrome/Firefox) et Greasemonkey (Firefox) | Idem | À faire |
| M3 | Idem, thème clair **et** sombre, densité de liste « compacte » et standard | Lisible, pas de chevauchement | À faire |
| M4 | Mobile Android (Firefox/Edge + Tampermonkey) et iOS (Userscripts) | Bouton visible à côté du titre, panneau utilisable, pas de zoom à la saisie, clavier virtuel ne masque pas la case active | À faire |
| M5 | Autres forums (liste de jeux, Blabla 15-18, etc.) | Bouton présent si le titre commence par « Forum » | À faire |
| M6 | Navigation liste → topic → retour, sans rechargement manuel | Pas de doublon de bouton | À faire |
| M7 | Coexistence avec JVChat Premium, TopicLive, Déboucled, JVC Redesign | Pas d'erreur console, pas de conflit de raccourcis | À faire |
| M8 | Navigation privée / localStorage bloqué | Message « stockage indisponible », jeu utilisable | À faire |
| M9 | Lecteur d'écran (NVDA ou VoiceOver) sur une partie | Cases, définition courante et résultats annoncés | À faire |
| M10 | Test de jeu par 3 forumeurs : indices clairs ? une réponse alternative légitime refusée ? | Aucun indice ambigu signalé | À faire |
| M12 | Touches mortes réelles : ^ puis e → Ê sur Chromebook (AZERTY) | « Ê », jamais de « ^ » dans la case | À faire |
| M13 | Clavier QWERTY (international) + barre d'accents | Toutes les lettres accentuées saisissables | À faire |
| M14 | Gboard (Android) et clavier iOS : appui long sur e, é, œ | Une seule lettre par case, passage à la case suivante | À faire |
| M11 | Débogage : `localStorage.setItem('cdj:debug','1')` puis recharger | La console indique l'élément du titre choisi — à joindre à tout rapport de bug d'ancrage | Outil prêt |

## C. Critères d'acceptation pour publier

1. A : 100 % vert — **satisfait**.
2. M1, M2, M4, M6 validés — **non satisfait**.
3. M7 et M8 validés — **non satisfait**.
4. Métadonnées de publication renseignées (B4) — **non satisfait**.
5. Au moins un relecteur francophone a validé les définitions (M10) — **non satisfait**.

| M15 | Page topic réelle : bouton en ligne à droite de « Liste des sujets » + bouton flottant en bas à gauche | Les deux ouvrent le panneau ; rien de masqué | À faire |
| M16 | Outils locaux : voir NOTES_ADMIN.md (commande console), session de 15 min, fermeture manuelle | Section absente avant la commande, journal rempli, expiration respectée | À faire |
| M17 | Grilles précédentes : ‹ › et liste déroulante sur le vrai forum | Chaque jour garde sa progression ; la série n'est pas modifiée | À faire |



## D. Version 1.1.0 : dictionnaire v2, rotation, mots composés (exécutés)
Commandes : `node tests/generator.test.js` (31 tests, ancien moteur), `node tests/v2.test.js` (22 tests), `node tests/browser.test.js` (192 tests navigateur), `node tests/metrics-after.js` (mesures).
- Dictionnaire : 2 063 nouvelles entrées uniques (2 901 au total), force 1-6, 3 à 11 lettres, NFC, indices qui ne contiennent pas leur réponse (ni un morceau d'un mot composé), anciens mots inchangés.
- 365 grilles consécutives (16/11/2026 → 15/11/2027) : aucune grille nulle, 11×11, mots uniques, croisements corrects, aucun mot accidentel ni mot isolé, aucun indice qui cite un autre mot de la grille, 20-50 % de chaque palier chaque jour, 365 grilles toutes différentes.
- Déterminisme : deux instances indépendantes donnent la même grille ; consultation de l'archive dans le désordre donne les mêmes grilles ; la copie renvoyée est indépendante.
- Compatibilité : grilles publiées (empreintes SHA-1 de `tests/published-baseline.json`) identiques jusqu'au 15/11/2026 ; clés de stockage `v03` / `v05` conservées, `v06` pour le nouveau mode.
- Mots composés : `ARC-EN-CIEL` (9 cases, « 3-2-4 »), `SOUS-COTÉ`, `POMME DE TERRE`, `AUJOURD'HUI` (apostrophe droite et typographique), accents obligatoires, collage d'une réponse complète dans le navigateur, repères de séparateurs dans la grille.
- Interface : marges des définitions, bordure du mot sélectionné, badge de force, pas de défilement horizontal à 375 px, bouton flottant absent par défaut.
- Non exécuté : test avec de vrais joueurs sur plusieurs jours ; vérification sur le vrai site jeuxvideo.com (les tests utilisent des pages JVC simulées).
