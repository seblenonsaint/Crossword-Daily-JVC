# Crossword Daily JVC

Une grille de mots croisés par jour, la même pour tout le forum, directement sur jeuxvideo.com (userscript).

Statut : **bêta**. Si le bouton s'affiche mal sur votre page, ouvrez un ticket dans l'onglet *Issues* avec une capture d'écran.

## Installation
1. Installez un gestionnaire de scripts : **Tampermonkey** (Chrome, Edge, Firefox, Safari) ou **Violentmonkey** (Chrome, Firefox). Sur Chrome, vérifiez dans `chrome://extensions` que l'option « Autoriser les scripts utilisateur » est activée.
2. Cliquez sur ce lien, puis sur **Installer** :
   https://raw.githubusercontent.com/seblenonsaint/Crossword-Daily-JVC/main/crossword-daily-jvc.user.js
3. Allez sur un forum ou un topic : le bouton **🧩 Mots du jour** apparaît.

Les mises à jour sont proposées automatiquement par votre gestionnaire de scripts (comptez jusqu'à 24 h).

## Bouton
Le jeu s'ouvre depuis **🧩 Mots du jour**, à droite de la barre « Liste des sujets » (ou « Retour aux forums »). Si cet emplacement est introuvable, un bouton flottant en bas à gauche prend le relais. Pour l'afficher en permanence : console (`Ctrl + Maj + J`), `localStorage.setItem('cdj:floating','1')`, puis recharger.

## Jouer
- **Clavier** : lettres, flèches pour se déplacer, Espace ou Entrée pour changer de sens, Retour arrière pour effacer, Échap pour fermer.
- **Tactile** : touchez une case ou une définition ; ‹ › (barre de définition) change de mot.
- Une nouvelle grille 11 × 11 chaque jour à minuit (heure de Paris), identique pour tous. Un mot juste se verrouille tout seul.

## Comprendre le mot (depuis le 26/12/2026)
Une fois un mot trouvé, le bouton **💡 Comprendre** apparaît à côté de sa définition. Il ouvre une fiche : explication simple, exemple, et liens vers Wiktionnaire, CNRTL et Wikipédia (ouverts dans un nouvel onglet, seulement si vous cliquez). Les flèches « Mot précédent / suivant » parcourent les mots déjà trouvés ; Échap ferme la fiche. Tous les mots du dictionnaire (2 901) sont expliqués. Le bouton **🌐 EN** de la fiche affiche le texte en **anglais simple (niveau B1)** pour les non-francophones ou ceux qui apprennent le français ; **🌐 FR** revient au français. Le choix est mémorisé sur l'appareil.

## Grilles précédentes
Les flèches ‹ › (ou la liste déroulante) en haut du panneau permettent de rejouer toutes les grilles passées depuis le défi n°1. Chaque jour garde sa progression et son chrono. **Une grille d'archive ne compte pas dans la série** : la série ne récompense que les grilles terminées le jour même.

## Niveaux : forces 1 à 6
Chaque mot a une force, affichée à côté de son indice : **1-2 facile, 3-4 intermédiaire, 5-6 difficile à très difficile**. Chaque grille mélange les trois paliers dans les mêmes proportions : la difficulté ne dépend ni du jour de la semaine ni de la date.

## Accents
À partir du défi du **26/10/2026**, les accents font partie de la réponse : **ÉTÉ n'est pas ETE**. Tapez-les au clavier (minuscules ou majuscules, le script met en majuscule) ou touchez une lettre dans la barre d'accents sous la grille. La ligature « œ » occupe deux cases (O et E) : taper « œ » remplit les deux. Les premiers défis (n°1 à n°3) gardent leurs anciennes règles (accents ignorés).

## Score
**Temps final** = temps de jeu + 30 s par indice + 15 s par vérification. Plus bas = meilleur. Le chrono ne tourne que si le panneau est ouvert et l'onglet visible. Le bouton **Partager** copie un résultat sans spoiler, à coller dans un topic. Le script garde aussi votre série de jours terminés, votre record et votre meilleur temps.

## Mots
2 901 mots (dont 137 mots composés). Depuis le 16/11/2026, une rotation par blocs de 3 jours évite qu'un mot revienne rapidement : sur 365 jours simulés, aucun mot ne revient avant 6 jours et 0,9 % seulement des mots reviennent dans les 14 jours. Les mots composés (`ARC-EN-CIEL`, `AUJOURD'HUI`) occupent une case par lettre ; les séparateurs ne prennent pas de case, vous pouvez coller la réponse entière.

Pour proposer un mot, ouvrez un ticket (*Issues*) au format `MOT|indice|force`, par exemple `ESTUAIRE|Embouchure large d'un fleuve à marée|5`. Règles : mot avec ses accents (les composés peuvent contenir espaces, traits d'union et apostrophes), 3 à 11 lettres, indice qui ne contient pas la réponse, force estimée de 1 à 6.

## Réinitialiser vos données
Pour effacer toutes vos données du jeu (progression, statistiques, série), dans la console du navigateur (`Ctrl + Maj + J`) : `Object.keys(localStorage).filter(k=>k.startsWith('cdj:')).forEach(k=>localStorage.removeItem(k))`, puis recharger la page.

## Vie privée
Les explications sont embarquées dans le script : il ne contacte aucun serveur. Seuls les liens « Pour aller plus loin » mènent à des sites extérieurs, et uniquement si vous cliquez dessus.

Aucune donnée n'est envoyée : le script n'utilise aucun serveur. Votre progression est stockée dans le navigateur (clés commençant par `cdj:`). Vider les données du site jeuxvideo.com l'efface. Le script ne lit ni ne poste aucun message.

## Limites
Les scores sont déclaratifs : rien ne permet de les vérifier, car le script s'exécute dans votre navigateur. Jouez pour le plaisir.

## Dépannage
Pas de bouton ? Sur la page du forum, ouvrez la console (`Ctrl + Maj + J`), tapez `localStorage.setItem('cdj:debug','1')`, rechargez la page, puis joignez une capture de la console à votre ticket.

## Tests (développeurs)
`node tests/generator.test.js` et `node tests/browser.test.js` (playwright requis). Détail dans TESTS.md.
