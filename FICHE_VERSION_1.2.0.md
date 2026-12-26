# Fiche descriptive — Crossword Daily JVC v1.2.0
**Nouveauté : « 💡 Comprendre le mot »** · Mise en service : **samedi 26 décembre 2026 à 00 h 00, heure de Paris**
Version précédente : 1.1.0 (15 novembre 2026, mise en service du nouveau moteur le 16/11/2026).
Document rédigé le 25 décembre 2026 pour te permettre de t'y retrouver : *quoi de neuf, qu'est-ce qui a changé, où c'est dans le code, comment publier, comment ajouter des explications.*

---

## 1. En 30 secondes
- Quand un joueur **trouve un mot**, un petit bouton **« 💡 Comprendre »** apparaît à côté de sa définition.
- Il ouvre une **fiche** : le mot, sa taille, sa force, un rappel de l'indice, une **explication simple** (vulgarisation), un **exemple** quand c'est utile, et des **liens** vers Wiktionnaire, CNRTL et Wikipédia.
- **Version anglaise (niveau B1)** : un petit bouton discret **🌐 EN** en haut de la fiche (à côté de la croix) bascule le texte en anglais simple, pour les non-francophones ou ceux qui apprennent le français. Le choix est mémorisé sur l'appareil. Même date d'activation.
- On peut passer au mot trouvé précédent / suivant sans fermer la fiche.
- **Les grilles ne changent pas du tout** : ce sont exactement les mêmes grilles que dans la v1.1.0 (vérifié par test sur 400 jours).
- **Activation automatique le 26/12/2026 à minuit (Paris)**. Avant cette date, le script se comporte comme la v1.1.0 : aucun bouton.

## 2. Ce qui est nouveau (ajouts)
| # | Ajout | Détail |
|---|---|---|
| 1 | Bouton « 💡 Comprendre » | Sur chaque mot **déjà trouvé** (jamais avant : impossible de tricher en le lisant). Il est accessible au clavier et assez grand pour le tactile. |
| 2 | Fiche « Comprendre » | Fenêtre de dialogue : mot en grand, « N lettres » (et la forme `(3-2-4)` pour un mot composé), force du mot, puce « Mot composé », **En bref** (l'indice), **Explication**, **Exemple**, **Pour aller plus loin**. |
| 3 | 2 901 explications rédigées | **Tous les mots du dictionnaire**, des forces 1 à 6 (226 + 663 + 760 + 549 + 446 + 257) : les plus difficiles, donc ceux dont on ignore le plus souvent le sens. |
| 4 | Mots sans explication | Il n'y en a plus aujourd'hui. Si un mot ajouté plus tard n'a pas encore d'explication, la fiche affiche un message simple, rappelle l'indice et propose les liens dictionnaires. |
| 5 | Liens « Pour aller plus loin » | Wiktionnaire, CNRTL, Wikipédia. Simples liens de recherche, ouverts dans un **nouvel onglet** (`target="_blank"`, `rel="noopener noreferrer"`), uniquement si le joueur clique. |
| 6 | Navigation « ‹ Mot précédent / Mot suivant › » | Parcourt les mots déjà trouvés, dans l'ordre de la grille. |
| 7 | Activation programmée | Constante `LEARN_FROM = '2026-12-26'` (voir §4). |
| 8 | Outils de maintenance | `tools/check-explic.js` (validation) et `tools/embed-explic.js` (intégration dans le script). |
| 9 | Tests | `tests/learn.test.js` : 45 tests (voir §7). |
| 10 | Bouton 🌐 EN / FR | Dans la fiche, à côté de la croix : discret (légèrement estompé, s'éclaire au survol / focus), 38 px de haut minimum pour le tactile, accessible au clavier, `aria-label` traduit, attribut `lang` de la fiche mis à jour (lecteurs d'écran). Le focus reste sur le bouton après la bascule. Mémorisé dans `localStorage` (`cdj:learn-lang`). |
| 11 | 2 901 textes anglais B1 | Explication et exemple de chaque mot, en phrases courtes et vocabulaire courant, avec la traduction du mot quand elle aide (« A cat. »). Sources : `words/explic-en/`. Les titres et libellés de la fiche (En bref, Exemple, Pour aller plus loin…) sont aussi traduits. |
| 12 | Cette fiche | `FICHE_VERSION_1.2.0.md`. |

## 3. Ce qui a été modifié (et ce qui ne l'a PAS été)
**Modifié dans `crossword-daily-jvc.user.js` :**
- `@version` et `VERSION` : `1.1.0` → `1.2.0`.
- Un bloc de données `/* <explain> */ … /* </explain> */` (les 2 901 explications), juste après le dictionnaire v2, **dans le bloc pur** (`<pure>`) pour que les tests puissent le lire.
- Dans le bloc pur : `LEARN_FROM`, `learnActive()`, `explainOf()`, `learnLinks()`.
- Interface : `syncLearnButtons()` (ajoute / retire les boutons), `buildLearn()` / `fillLearn()` / `showLearn()` / `hideLearn()` (la fiche), le CSS correspondant (`#cdj-learn…`, `button.learn`).
- `refreshLocks()` appelle `syncLearnButtons()` à chaque mise à jour des mots trouvés.
- Le clavier sur une définition (Entrée / Espace) ne réagit plus aux touches venant du bouton « Comprendre » (sinon le mot aurait été re-sélectionné).
- Fermer le panneau ferme aussi la fiche.
- `tests/pure-loader.js` : exporte aussi `LEARN_FROM`, `learnActive`, `explainOf`, `learnLinks`, `EXPLAIN_RAW`.

**NON modifié (garanti) :** le dictionnaire (2 901 mots), les indices, la génération des grilles, la rotation, les clés de stockage, les stats, les séries, le score. Les explications sont une couche d'affichage séparée.

## 4. Activation à minuit, heure de Paris (ta demande)
- `LEARN_FROM = '2026-12-26'` : le bouton est créé seulement si la **date du jour à Paris** (fonction `parisDate()`, la même que celle qui change la grille) est ≥ cette date. Donc : **dès 00 h 00 à Paris le 26/12**, quel que soit le fuseau de l'ordinateur du joueur.
- Le test vérifie : 25/12 à 23 h 59 → rien ; 26/12 à 00 h 00 → actif.
- Un joueur dont la page est restée ouverte pendant minuit voit le bouton à la prochaine mise à jour de la grille (ou à l'actualisation de la page).
- **À faire de ton côté :** publier la v1.2.0 sur GitHub / JVScript **avant minuit** (idéalement ce soir). Les joueurs reçoivent la mise à jour selon le rythme de leur gestionnaire de scripts (Tampermonkey vérifie en général une fois par jour). Ceux qui auraient la v1.1.0 pendant quelques heures n'auront simplement pas encore le bouton.
- Pour décaler la date : modifier la seule ligne `const LEARN_FROM = '…';`, puis republier.

## 5. Vie privée et sécurité
- **Aucune requête réseau faite par le script** (testé). Les explications sont embarquées dans le fichier.
- Les liens externes ne sont ouverts que par un clic du joueur ; `noopener noreferrer` évite de transmettre la page d'origine.
- Aucun contenu externe injecté : les textes sont posés avec `textContent` (pas de HTML).
- Aucun mot de passe, clé ni secret dans le script (comme auparavant).

## 6. Comment ajouter ou corriger des explications
**Français** — 1. Éditer ou créer un fichier dans `words/explic/` (`f5a.txt`, `f6a.txt`… ou un nouveau, par exemple `f4a.txt`).
2. Une ligne par mot : `MOT|Explication simple|Exemple` (l'exemple peut rester vide, mais garder les deux `|`).
   - `MOT` doit être écrit **exactement comme dans le dictionnaire** (majuscules, accents, tirets : `ARC-BOUTANT`, `PIE-GRIÈCHE`).
   - Explication ≤ 330 caractères, exemple ≤ 140. Interdit : le caractère `|` dans le texte, l'accent grave `` ` ``, la barre oblique inverse et `${`.
3. Vérifier : `node tools/check-explic.js` (affiche aussi la couverture par force).
4. Intégrer : `node tools/embed-explic.js`.
5. Tester : `node tests/learn.test.js`, puis publier.

**Anglais B1** : même procédure dans `words/explic-en/` (mêmes noms de fichiers, mêmes lignes, **le MOT reste en français**, seuls l'explication et l'exemple sont traduits). `node tools/check-explic.js` vérifie que chaque mot existe dans les deux langues ; `node tools/embed-explic.js` intègre les deux blocs. Limites : explication ≤ 380 caractères, exemple ≤ 160.

Couverture actuelle : F1 226/226 · F2 663/663 · F3 760/760 · F4 549/549 · **F5 446/446** · **F6 257/257** → 2 901 mots sur 2 901 (100 %). Tout le dictionnaire est couvert. Quand tu ajoutes des mots au dictionnaire, ajoute aussi leur explication : le test `tests/learn.test.js` échoue s'il y a un mot sans explication.

## 7. Tests exécutés
| Suite | Commande | Résultat |
|---|---|---|
| Unitaires du générateur | `node tests/generator.test.js` | tous réussis |
| Moteur v2 (rotation, composés, ancien mode) | `node tests/v2.test.js` | tous réussis |
| Navigateur (existants) | `node tests/browser.test.js` | 192/192 |
| **Comprendre le mot (nouveau)** | `node tests/learn.test.js` | **45/45** |

Le nouveau fichier vérifie : date d'activation (veille 23 h 59 / minuit pile), 2 901 explications valides, tout le dictionnaire couvert, **400 grilles identiques à la v1.1.0**, bouton absent avant résolution, bouton présent après, ouverture / fermeture de la fiche, Échap (ferme la fiche seule), retour du focus, navigation, repli sans explication, piège du clavier (Tab), liens sûrs, absence de requête réseau et d'erreur JS, rendu mobile 375 px (fiche en bas d'écran, sans défilement horizontal), et pour l'anglais : 2 901 textes EN présents, bouton de langue, bascule FR/EN, `lang="en"`, focus conservé, choix mémorisé et retrouvé à la réouverture.

## 8. Publier (pas à pas)
1. Remplacer `crossword-daily-jvc.user.js` dans le dépôt GitHub `seblenonsaint/Crossword-Daily-JVC` par la version 1.2.0 ; ajouter les dossiers `words/explic/` et `words/explic-en/`, les deux outils, le test et cette fiche ; mettre à jour `CHANGELOG.md`, `README.md`, `TESTS.md`, `JVSCRIPT_DESCRIPTION.md`.
2. Sur JVScript.fr : passer la **version à 1.2.0** et coller la nouvelle description (`JVSCRIPT_DESCRIPTION.md`).
3. Contrôle rapide après publication : installer le script, ouvrir la grille, trouver un mot → le bouton doit apparaître **à partir du 26/12/2026**. Pour tester avant, utiliser le mode testeur (voir `NOTES_ADMIN.md`) n'active pas le bouton : il dépend de la vraie date.
4. L'ancienne version reste archivée dans `old/crossword-daily-jvc.v1.1.0.user.js` (et la 1.0.0 dans `old/`).

## 9. Limites connues (honnêteté)
- Les explications des mots les plus simples (forces 1 et 2) restent volontairement courtes.
- **Textes anglais non relus par un anglophone natif** : rédigés pour un niveau B1 (phrases courtes, mots courants), mais une relecture native serait un vrai plus. Corriger une ligne dans `words/explic-en/` suffit.
- **Seuls l'explication et l'exemple sont traduits** : l'indice (la définition de la grille) reste en français ; en mode anglais, le rappel d'indice est donc masqué pour ne pas mélanger les langues.
- Si un mot n'avait pas de texte anglais, la fiche afficherait le texte français (aujourd'hui : aucun cas, 2 901/2 901).
- Le script passe d'environ 540 Ko à environ 850 Ko (les textes anglais sont embarqués) ; le chargement reste local, sans réseau.
- Les explications sont rédigées à la main : relire de temps en temps ; si une erreur est signalée, corriger la ligne et republier.
- Les liens vers les sites extérieurs dépendent de ces sites (adresses de recherche, susceptibles de changer un jour).
- Les 36 % du dictionnaire qui n'apparaît jamais dans l'année (voir `AUDIT.md`) reste un point ouvert, sans rapport avec cette version.

## 10. Où est quoi
```
crossword-daily-jvc.user.js     le script (v1.2.0)
words/explic/*.txt              sources des explications FR (à éditer)
words/explic-en/*.txt           sources des textes anglais B1 (à éditer)
tools/check-explic.js           validation des explications
tools/embed-explic.js           intégration dans le script
tests/learn.test.js             tests de la nouvelle fonction
FICHE_VERSION_1.2.0.md          ce document
CHANGELOG.md                    historique (entrée 1.2.0 ajoutée)
old/                            anciennes versions
```
