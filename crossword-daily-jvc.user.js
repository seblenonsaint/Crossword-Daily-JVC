// ==UserScript==
// @name         Crossword Daily JVC
// @namespace    https://jvscript.fr/
// @version      2.0.0
// @description  Mots croisés quotidiens sur les forums JVC : une grille par jour, identique pour tout le monde. Chrono, série et partage du résultat, 100 % local.
// @match        https://www.jeuxvideo.com/forums/*
// @match        https://jeuxvideo.com/forums/*
// @match        https://www.jeuxvideo.com/forums.htm
// @match        https://jeuxvideo.com/forums.htm
// @author       seblenonsaint
// @license      MIT
// @homepageURL  https://github.com/seblenonsaint/Crossword-Daily-JVC
// @supportURL   https://github.com/seblenonsaint/Crossword-Daily-JVC/issues
// @downloadURL  https://raw.githubusercontent.com/seblenonsaint/Crossword-Daily-JVC/main/crossword-daily-jvc.user.js
// @updateURL    https://raw.githubusercontent.com/seblenonsaint/Crossword-Daily-JVC/main/crossword-daily-jvc.user.js
// @noframes
// @grant        GM_addStyle
// @run-at       document-idle
// ==/UserScript==

/*
 * Crossword Daily JVC — v2.0.0
 *
 * Aucune requête réseau, aucune donnée envoyée : tout reste dans le localStorage
 * du navigateur. La grille du jour est calculée à partir de la date (fuseau
 * Europe/Paris), donc identique pour tous les joueurs sans serveur.
 *
 * Limites assumées (voir README / rapport d'audit) :
 *  - un userscript est lisible et modifiable par son utilisateur : le score est
 *    DÉCLARATIF et ne peut pas être garanti sans serveur ;
 *  - la solution est calculable par quiconque lit ce fichier.
 */
(() => {
  'use strict';
  if (document.getElementById('cdj-panel')) return; // garde anti double injection

  /* <pure> — bloc sans accès au DOM, extrait tel quel par les tests Node */
  const VERSION = '2.0.0';
  // Alphabet français : majuscules accentuées comprises, en Unicode NFC (é = U+00E9, jamais « e » + accent combinant).
  // Les ligatures œ / æ sont saisies comme deux lettres (OE, AE), comme dans une grille classique.
  const STRICT_RE = /^[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ]$/;
  const BASE_RE = /^[A-Z]$/;
  const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Normalise une saisie : NFC, ligatures développées, majuscules (règles françaises), lettres autorisées seulement.
  // strict = true : les accents sont conservés ; strict = false (anciennes grilles) : ils sont retirés.
  function normalizeInput(raw, strict) {
    let t = String(raw).normalize('NFC').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE')
      .toLocaleUpperCase('fr').normalize('NFC');
    if (!strict) t = fold(t).normalize('NFC');
    return [...t].filter((c) => (strict ? STRICT_RE : BASE_RE).test(c)).join('');
  }
  const EPOCH = '2026-10-23';       // défi n°1
  const HINT_PENALTY = 30;          // secondes ajoutées par indice
  const CHECK_PENALTY = 15;         // secondes ajoutées par vérification
  // Taille de grille selon le jour (0 = dimanche) : courbe de difficulté prévisible.
  const SIZE_BY_WEEKDAY = [11, 7, 7, 9, 9, 11, 13];
  const MIN_WORDS = { 5: 4, 7: 7, 9: 10, 11: 13, 13: 16 };
  // Nouvelles grilles : taille fixe (pas de progression selon le jour) et mélange imposé des niveaux.
  // Force 1-2 = facile, 3-4 = intermédiaire, 5-6 = difficile à très difficile.
  const SIZE_NEW = 11;
  const MIX_MIN = 0.2, MIX_MAX = 0.5; // part de chaque palier dans une grille
  const tierOf = (e) => (e.force <= 2 ? 0 : e.force <= 4 ? 1 : 2);
  const mixCounts = (entries) => entries.reduce((c, e) => { c[tierOf(e)]++; return c; }, [0, 0, 0]);
  const mixOk = (entries) => entries.length > 0
    && mixCounts(entries).every((c) => c / entries.length >= MIX_MIN && c / entries.length <= MIX_MAX);

  const LEGACY_RAW = `CHAT|Félin domestique;CHIEN|Animal qui aboie;LUNE|Satellite de la Terre;SOLEIL|Notre étoile;MER|Étendue d'eau salée;LAC|Étendue d'eau intérieure;RIVE|Bord d'une rivière;PLAGE|Rivage sablonneux;VAGUE|Ondulation de l'eau;ORAGE|Tonnerre et éclairs;NUAGE|Masse de vapeur dans le ciel;PLUIE|Précipitation liquide;NEIGE|Précipitation hivernale en flocons;VENT|Air en mouvement;ARBRE|Végétal à tronc;FORÊT|Étendue boisée;FLEUR|Partie colorée d'une plante;ROSE|Rosacée à épines;TIGE|Axe d'une plante;RACINE|Partie souterraine;FEUILLE|Organe de la photosynthèse;FRUIT|Se mange, après la floraison;POMME|Se cueille sur un pommier;POIRE|Se cueille sur un poirier;PÊCHE|Velouté, avec un noyau;PRUNE|Se cueille sur un prunier;RAISIN|Pousse en grappes sur la vigne;CERISE|Petite boule à queue du cerisier;MELON|Cucurbitacée sucrée;CITRON|Agrume très acide;ORANGE|Agrume sucré qui nomme une couleur;TABLE|Meuble pour les repas;CHAISE|Siège à dossier;PORTE|Ouverture mobile;FENÊTRE|Ouverture vitrée;MAISON|Lieu d'habitation;TOIT|Couverture d'un bâtiment;MUR|Paroi verticale;SALON|Pièce de réception;CUISINE|Pièce des repas;LIVRE|Ouvrage relié à lire;PAGE|Côté d'un feuillet imprimé;STYLO|Instrument à encre;CRAYON|Instrument à mine;PAPIER|Support d'écriture;LETTRE|Signe de l'alphabet;MOT|Unité du dictionnaire;PHRASE|Énoncé complet et ponctué;TEXTE|Contenu écrit d'un document;ÉCOLE|Lieu d'enseignement;CLASSE|Groupe d'apprenants;ÉLÈVE|Personne qui apprend;PROF|Enseignant familier;COURS|Leçon;EXAMEN|Épreuve d'évaluation;NOTE|Résultat scolaire;MATHS|Discipline des équations;NOMBRE|Objet servant à compter;CHIFFRE|Symbole numérique;CARRÉ|Quadrilatère régulier;CERCLE|Courbe fermée autour d'un centre;ANGLE|Ouverture entre deux droites;LIGNE|Trait continu;POINT|Lieu sans dimension en géométrie;FORME|Aspect extérieur d'une figure;TEMPS|Ce que mesure l'horloge;HEURE|Vingt-quatrième partie d'une journée;MINUTE|Soixante secondes;JOUR|Durée d'une rotation de la Terre;NUIT|Période d'obscurité;MATIN|Début de journée;SOIR|Fin de journée;SEMAINE|Du lundi au dimanche;MOIS|Un douzième d'an;ANNÉE|Période allant de janvier à décembre;HIVER|Saison froide;PRINTEMPS|Saison des bourgeons;AUTOMNE|Saison des vendanges;ÉTÉ|Saison chaude;ROUTE|Voie de circulation;TRAIN|Transport sur rails;AVION|Appareil volant;VÉLO|Deux-roues à pédales;BATEAU|Véhicule flottant;VILLE|Grande agglomération;VILLAGE|Petite agglomération;RUE|Voie urbaine;PLACE|Espace public;PONT|Franchit une rivière;AMI|Personne liée par l'amitié;AMIE|Camarade, au féminin;FAMILLE|Personnes apparentées;ENFANT|Jeune être humain;PARENT|Père ou mère;FRÈRE|Garçon de la fratrie;SOEUR|Fille de la fratrie;JEU|Activité ludique;JOUEUR|Participant d'une partie;SCORE|Total marqué;RÈGLE|Consigne à respecter;ÉNIGME|Question à résoudre;INDICE|Aide à la résolution;RÉPONSE|Solution à une question;SECRET|Information cachée;IDÉE|Pensée;LOGIQUE|Étude du raisonnement;MÉMOIRE|Faculté de se souvenir;SAVOIR|Connaissances;ESPRIT|Intelligence, ou fantôme;RAISON|Bon sens, faculté de juger;RIRE|Exprimer sa gaieté;JOIE|Sentiment de bonheur;PEUR|Émotion face au danger;CALME|Absence d'agitation;PAIX|Absence de guerre;FORCE|Capacité d'action;VITESSE|Distance par durée;ÉNERGIE|Capacité de travail;MUSIQUE|Art de combiner mélodies et rythmes;CHANT|Mélodie exécutée sans instrument;DANSE|Mouvement en rythme;IMAGE|Reflet que renvoie un miroir;PHOTO|Cliché pris avec un appareil;FILM|Œuvre cinématographique;SCÈNE|Partie d'une pièce;ÉCRAN|Surface d'affichage;RADIO|Média sonore;VOIX|Instrument de la parole;SON|Vibration audible;BRUIT|Nuisance sonore;MAIN|Extrémité du bras;PIED|Extrémité de la jambe;TÊTE|Partie supérieure du corps;OEIL|Organe de la vue;NEZ|Organe de l'odorat;BOUCHE|Ouverture du visage;COEUR|Organe central de la circulation;SANG|Liquide des vaisseaux;BLEU|Couleur du ciel clair;ROUGE|Couleur de la tomate mûre;VERT|Couleur de l'herbe;BLANC|Couleur du lait;NOIR|Couleur de l'encre;GRIS|Couleur de la cendre;FER|Métal de l'acier;BOIS|Matière du tronc;PIERRE|Matériau minéral;VERRE|Matériau des vitres`;

  // Dictionnaire étendu (v0.4) : indices variés, tous niveaux. Les anciens mots sont conservés.
  const EXTRA_RAW = `LION|Roi de la savane|1;TIGRE|Grand félin rayé|1;LOUP|Il hurle à la pleine lune|1;RENARD|Roux et rusé dans les fables|2;OURS|Plantigrade qui hiberne|1;CHEVAL|Il galope avec un cavalier sur le dos|1;VACHE|Elle donne du lait|1;MOUTON|Il donne sa laine|1;CHÈVRE|Elle fournit du fromage frais|2;COCHON|Il a une queue en tire-bouchon|2;POULE|Elle pond des oeufs|1;CANARD|Palmipède qui cancane|1;OIE|Palmipède du foie gras|2;LAPIN|Il aime les carottes|1;SOURIS|Rongeur ou périphérique d'ordinateur|1;RAT|Rongeur des égouts|2;SINGE|Primate agile, cousin de l'homme|1;GIRAFE|Animal au plus long cou|1;ZÈBRE|Équidé rayé d'Afrique|2;ÉLÉPHANT|Pachyderme à trompe|1;DAUPHIN|Mammifère marin très joueur|2;BALEINE|Plus grand mammifère marin|2;REQUIN|Squale redouté des nageurs|2;POISSON|Il respire avec des branchies|1;ABEILLE|Elle butine et fait du miel|1;FOURMI|Petit insecte travailleur|2;PAPILLON|Ancienne chenille aux ailes colorées|2;ARAIGNÉE|Elle tisse une toile|2;SERPENT|Reptile sans pattes|1;TORTUE|Reptile à carapace|1;GRENOUILLE|Batracien qui coasse|2;AIGLE|Rapace symbole de puissance|2;HIBOU|Rapace nocturne|2;CORBEAU|Oiseau sombre de la fable du fromage|3;MOINEAU|Petit oiseau des villes|3;HÉRISSON|Boule de piquants|3;ÉCUREUIL|Rongeur roux amateur de noisettes|3;CERF|Mâle portant des bois|2;CHAMEAU|Bossu du désert à deux bosses|3;PINGOUIN|Oiseau marin des régions froides|3;FAUCON|Rapace dressé pour la chasse|3;PERROQUET|Oiseau coloré qui répète ce qu'il entend|3;HIRONDELLE|Migratrice à queue en fourche|3;ESCARGOT|Il porte sa coquille|3;LIÈVRE|Rapide oreillard de la fable|3;MOUCHE|Insecte bourdonnant|2;MOUSTIQUE|Il pique en bourdonnant|3;CRABE|Il marche de côté|3;PIEUVRE|Mollusque à huit bras|3;MÉDUSE|Elle brûle les baigneurs|3;LICORNE|Cheval légendaire à une corne|3;DRAGON|Monstre ailé qui crache du feu|1;MONTAGNE|Haut relief rocheux|2;COLLINE|Petite élévation de terrain|2;VALLÉE|Creux entre deux reliefs|3;VOLCAN|Relief qui crache de la lave|3;DÉSERT|Étendue aride de sable|2;OCÉAN|Immense étendue salée|2;ÎLE|Terre entourée d'eau|2;FLEUVE|Grand cours d'eau|2;RUISSEAU|Petit cours d'eau|2;CASCADE|Chute d'eau|3;GLACIER|Rivière de glace|3;GLACE|Eau solide|2;CAVERNE|Grotte profonde|3;FALAISE|Paroi rocheuse abrupte|3;SABLE|Il compose les dunes|2;DUNE|Colline de sable|3;TERRE|Notre planète|2;PLANÈTE|Mars ou Vénus, par exemple|2;ÉTOILE|Astre scintillant|2;COMÈTE|Astre à longue queue lumineuse|3;GALAXIE|Immense ensemble d'étoiles|3;UNIVERS|Tout ce qui existe|3;ÉCLIPSE|Un astre en cache un autre|4;AURORE|Première lueur du jour|3;BROUILLARD|Voile qui limite la visibilité|3;TEMPÊTE|Perturbation violente|3;ÉCLAIR|Trait de lumière précédant le tonnerre|3;TONNERRE|Grondement après la foudre|3;FOUDRE|Décharge électrique du ciel|3;GRÊLE|Précipitation de grains durs|3;BRISE|Souffle léger|3;ARBUSTE|Petit végétal ligneux|3;BUISSON|Touffe de branches épineuses|3;HERBE|Elle pousse dans la prairie|2;PRAIRIE|Étendue herbeuse|3;CHAMP|Terre cultivée|2;JARDIN|Espace cultivé d'agrément|2;CHÊNE|Arbre aux glands|3;SAPIN|Conifère de Noël|3;PALMIER|Arbre des oasis|3;BAMBOU|Plante creuse mangée par le panda|3;MOUSSE|Végétal doux qui tapisse les troncs|3;CHAMPIGNON|Cèpe ou girolle|3;TULIPE|Fleur néerlandaise|3;MARGUERITE|Fleur effeuillée par les amoureux|3;LILAS|Arbuste à grappes parfumées mauves|3;ORCHIDÉE|Plante exotique délicate|3;MUGUET|Brin porte-bonheur du premier mai|3;CACTUS|Plante grasse piquante|3;LAVANDE|Plante violette de Provence|3;BRAS|Membre qui va de l'épaule au coude|1;JAMBE|Membre qui porte le corps|1;GENOU|Articulation entre cuisse et tibia|3;COUDE|Articulation entre humérus et radius|3;DOIGT|L'index en est un|2;ONGLE|Il se coupe ou se vernit|3;DENT|Elle mord et se brosse|1;LANGUE|Organe du goût|1;OREILLE|Organe de l'ouïe|1;JOUE|Partie ronde du visage|3;FRONT|Haut du visage|3;CHEVEU|Poil de la chevelure|2;PEAU|Enveloppe du corps|2;OS|Il compose le squelette|2;MUSCLE|Il se contracte pour bouger|2;CERVEAU|Siège de la pensée|3;POUMON|Organe de la respiration|3;FOIE|Organe qui produit la bile|2;RHUME|Infection virale bénigne des voies respiratoires|3;FIÈVRE|Température élevée du corps|3;MÉDECIN|Il soigne les malades|2;HÔPITAL|Lieu de soins|2;REMÈDE|Traitement pour guérir|3;SOMMEIL|Repos nocturne|2;RÊVE|Vision de l'endormi|2;SANTÉ|On la souhaite en trinquant|2;FATIGUE|Besoin de repos|2;PAIN|Aliment de la baguette|1;FROMAGE|Camembert ou brie|1;BEURRE|Il se tartine, issu de la crème|2;LAIT|Boisson des biberons|1;OEUF|Il contient un jaune|1;SUCRE|Il rend le café doux|1;SEL|Il assaisonne les plats|1;POIVRE|Épice qui fait éternuer|3;CAFÉ|Boisson de l'expresso|1;THÉ|Infusion asiatique|2;CHOCOLAT|Gourmandise tirée du cacao|2;GÂTEAU|Dessert d'anniversaire|1;TARTE|Dessert à fond de pâte|3;BONBON|Friandise sucrée|1;SORBET|Dessert glacé sans crème|3;CRÊPE|Elle se mange à la Chandeleur|3;SOUPE|Plat chaud en bouillon|1;SALADE|Plat vert avec une vinaigrette|2;TOMATE|Base du ketchup|2;CAROTTE|Légume orangé croquant|2;OIGNON|Il fait pleurer quand on l'épluche|2;AIL|Bulbe qui parfume et éloigne les vampires|2;RIZ|Céréale asiatique|2;PÂTES|Spaghettis et tagliatelles|2;JAMBON|Charcuterie de porc|2;SAUCISSE|Charcuterie en boyau|2;STEAK|Tranche de boeuf grillée|2;POULET|Volaille rôtie du dimanche|2;SAUMON|Fumé, il garnit les blinis|3;HUÎTRE|Mollusque à avaler vivant|3;MOULE|Coquillage servi avec des frites|3;FRAISE|Baie sucrée à pépins externes|1;BANANE|Jaune et courbée, riche en potassium|1;ANANAS|Tropical piquant à couronne|3;NOIX|Elle se casse en deux coques|3;AMANDE|Elle donne un lait et un massepain|3;MIEL|Nectar transformé par les butineuses|2;VINAIGRE|Condiment acide issu du vin|3;VIN|Boisson du Bordeaux|2;BIÈRE|Boisson d'orge et de houblon|3;CIDRE|Boisson bretonne fermentée|3;EAU|Elle coule du robinet|1;JUS|Boisson pressée|2;RECETTE|Mode d'emploi du cuisinier|2;FOUR|Appareil de cuisson fermé|2;POÊLE|Casserole plate|2;COUTEAU|Il tranche à table|2;FOURCHETTE|Elle pique les aliments|2;CUILLÈRE|Couvert pour les liquides|2;ASSIETTE|Elle reçoit le plat|2;BOUTEILLE|Récipient à goulot|2;LIT|On s'y couche|1;CANAPÉ|Siège pour plusieurs personnes|2;ARMOIRE|Meuble pour ranger le linge|3;TIROIR|Boîte coulissante d'un meuble|3;ÉTAGÈRE|Planche murale pour ranger|3;LAMPE|Elle éclaire une pièce|1;BOUGIE|Éclairage à la cire|3;MIROIR|Surface réfléchissante|3;TAPIS|Il couvre le sol|3;RIDEAU|Tissu qui masque la vitre|3;CLÉ|Elle ouvre la serrure|1;SERRURE|Mécanisme de verrouillage|3;ESCALIER|Il monte à l'étage|3;COULOIR|Passage étroit entre des pièces|3;GARAGE|Abri pour voiture|2;CAVE|Pièce en sous-sol|2;GRENIER|Pièce sous les combles|3;BALCON|Plateforme sur une façade|3;CLOCHE|Elle sonne ou couvre un plat|3;HORLOGE|Elle sonne les quarts|3;MONTRE|Elle se porte au poignet|2;BALAI|Il chasse la poussière|1;SEAU|Il porte l'eau|2;CORDE|Fil épais tressé|2;CLOU|Il se plante au marteau|2;MARTEAU|Outil du menuisier|3;SCIE|Outil à dents pour couper|3;PINCEAU|Outil du peintre|3;PEINTURE|Art du tableau|2;VALISE|Elle se prépare pour partir|1;SAC|Contenant à anses|1;PARAPLUIE|Il s'ouvre quand il pleut|3;LUNETTES|Elles corrigent la vue|3;CHAPEAU|Il coiffe|1;CHAUSSURE|Basket ou mocassin|2;MANTEAU|Vêtement chaud d'extérieur|2;ROBE|Vêtement féminin d'une pièce|1;PANTALON|Vêtement à deux tuyaux|2;CHEMISE|Elle se boutonne|2;ÉCHARPE|Elle réchauffe le cou|3;BIJOU|Collier ou bague|3;BAGUE|Anneau de fiançailles|3;COLLIER|Parure du cou|3;PARFUM|Fragrance|3;SAVON|Il lave et mousse|3;BROSSE|Elle coiffe ou nettoie|2;PEIGNE|Il démêle|3;TÉLÉPHONE|Appareil pour appeler|2;CLAVIER|Il porte les touches|2;ORDINATEUR|Machine de bureau numérique|2;VOITURE|Automobile|1;CAMION|Poids lourd|1;MOTO|Deux-roues à moteur|1;BUS|Transport en commun urbain|1;MÉTRO|Transport souterrain|2;TAXI|Voiture avec chauffeur à la course|1;FUSÉE|Engin qui décolle vers l'espace|3;VOILIER|Navire à toile|3;PORT|Abri des navires|2;GARE|Lieu d'embarquement ferroviaire|2;AÉROPORT|Lieu d'embarquement aérien|3;TUNNEL|Passage creusé sous un relief|3;PHARE|Tour qui guide les navires|3;CHÂTEAU|Demeure fortifiée d'un seigneur|3;ÉGLISE|Lieu de culte chrétien|1;MUSÉE|Lieu d'expositions|3;CINÉMA|Salle de projection|2;BIBLIOTHÈQUE|Lieu de prêt d'ouvrages|4;MARCHÉ|Étals en plein air|2;MAGASIN|Lieu d'achats|2;BANQUE|Elle garde l'argent|2;ARGENT|Monnaie|2;PRIX|Montant demandé pour un achat|2;CADEAU|Présent offert|2;FÊTE|Jour de réjouissance|2;NOËL|Fête de la crèche|2;AIR|Ce qu'on respire|2;OR|Métal jaune précieux|2;DOS|Arrière du torse|2;ROUE|Elle tourne sur un essieu|2;BOULANGER|Il pétrit la baguette|2;BOUCHER|Il découpe la viande|2;MAÇON|Il bâtit en briques|3;PLOMBIER|Il répare les canalisations|3;PEINTRE|Artiste de la toile|2;POMPIER|Il éteint les feux|3;POLICIER|Agent de l'ordre|2;JUGE|Il rend la sentence|2;AVOCAT|Il plaide|3;MAIRE|Élu de la commune|3;ROI|Souverain|1;REINE|Épouse du souverain|1;PRINCE|Fils de roi|2;CHEVALIER|Noble en armure|2;SOLDAT|Militaire du rang|3;PILOTE|Commandant de bord|3;MARIN|Navigateur sur un navire|2;PAYSAN|Cultivateur de la campagne|2;CUISINIER|Il prépare les plats|2;SERVEUR|Il apporte les plats à table|2;CHANTEUR|Il interprète des chansons|2;ACTEUR|Il joue un rôle|2;POÈTE|Il écrit des vers|2;AUTEUR|Il écrit une oeuvre|2;FACTEUR|Il distribue le courrier|2;CHAUFFEUR|Il conduit les passagers|2;INGÉNIEUR|Concepteur technique|2;ARTISTE|Créateur d'oeuvres|2;SAVANT|Érudit|2;FOOTBALL|Sport du ballon rond|1;TENNIS|Sport de raquette sur court|1;RUGBY|Sport du ballon ovale|2;BASKET|Sport du panier|2;NATATION|Sport pratiqué dans un bassin|2;COURSE|Épreuve de rapidité|2;SAUT|Bond|2;BALLON|Il se lance et se tape|1;FILET|Il sépare les camps au volley|2;STADE|Enceinte sportive|2;ARBITRE|Il siffle les fautes|3;ÉQUIPE|Groupe de sportifs|2;MÉDAILLE|Récompense d'un podium|3;CHAMPION|Vainqueur suprême|2;VICTOIRE|Succès|2;DÉFAITE|Échec dans un match|2;BUT|Il fait marquer au foot|2;RAQUETTE|Elle frappe la balle|2;GOLF|Sport de trous|3;BOXE|Sport de gants|3;JUDO|Art martial japonais|3;SKI|Glisse sur la poudreuse|2;ESCRIME|Sport de l'épée|4;CONSOLE|Machine pour jouer sur téléviseur|1;MANETTE|On la tient pour jouer|2;JOYSTICK|Levier d'arcade|3;ARCADE|Salle de bornes de jeux|3;NIVEAU|Étape d'un jeu|2;BOSS|Ennemi final|3;QUÊTE|Mission d'un personnage|3;AVATAR|Alter ego virtuel|3;PIXEL|Plus petit point affiché|3;CLAN|Communauté soudée du jeu en ligne|3;FORUM|Espace de discussion en ligne|2;TOPIC|Fil de discussion|2;MESSAGE|Texte envoyé à quelqu'un|2;PSEUDO|Nom choisi en ligne|3;MODÉRATEUR|Il fait respecter la charte|4;CODE|Instructions d'un programme|2;BUG|Défaut d'un logiciel|3;LOGICIEL|Programme informatique|3;INTERNET|Réseau mondial|2;SITE|Page web|2;LIEN|Il mène vers une autre page|2;CLIC|Appui sur un bouton du pointeur|2;ROBOT|Machine automatisée|2;DRONE|Petit aéronef sans pilote|2;CAMÉRA|Elle filme|2;MICRO|Objet tenu par les présentateurs|2;CASQUE|Audio ou protection moto|2;LABYRINTHE|Dédale|4;TRÉSOR|Coffre de pirate|2;PIRATE|Écumeur à jambe de bois|2;SORCIER|Magicien maléfique|4;MAGIE|Art des sorts|2;ÉPÉE|Lame de d'Artagnan|2;BOUCLIER|Il protège des coups|2;ARC|Arme à flèches|2;FLÈCHE|Projectile empenné|2;POTION|Breuvage magique|4;DONJON|Tour principale d'une forteresse|4;ORC|Monstre vert de fantasy|2;ELFE|Créature forestière immortelle|2;NAIN|Petit mineur de légende|2;EXPÉRIENCE|Savoir acquis par la pratique|4;VIE|Compteur de chances d'un jeu|2;VIRTUEL|Non réel|4;TABLEAU|Oeuvre de peintre|2;STATUE|Sculpture sur piédestal|2;ROMAN|Récit en prose|2;POÈME|Texte en vers|2;CONTE|Histoire pour enfants|2;FABLE|Récit à morale avec animaux|2;OPÉRA|Spectacle chanté|2;CONCERT|Spectacle musical|2;GUITARE|Instrument à six cordes|2;PIANO|Instrument à queue ou droit|2;VIOLON|Instrument à archet|2;FLÛTE|Instrument à embouchure|2;TAMBOUR|Instrument frappé|2;TROMPETTE|Instrument de cuivre|2;MÉLODIE|Suite de notes|4;RYTHME|Cadence|4;CHORALE|Ensemble vocal|4;ALBUM|Disque de plusieurs titres|2;COMÉDIE|Pièce légère|2;DRAME|Genre sombre|2;HÉROS|Personnage principal|2;BANDIT|Hors-la-loi|2;DÉTECTIVE|Enquêteur privé|4;ENQUÊTE|Recherche de la vérité|4;CRIME|Infraction très grave|2;PRISON|Lieu d'enfermement|2;LOI|Texte voté par les députés|2;ATOME|Plus petite part d'un élément chimique|3;MOLÉCULE|Assemblage d'éléments|4;CELLULE|Brique du vivant|3;GÈNE|Unité d'hérédité|4;VIRUS|Microbe responsable d'épidémies|3;MICROBE|Organisme minuscule|3;CHIMIE|Science des réactions|3;PHYSIQUE|Science de la matière|3;BIOLOGIE|Science du vivant|3;GÉOMÉTRIE|Science des figures|3;ALGÈBRE|Calcul avec des inconnues|4;OXYGÈNE|Gaz respiré|3;HYDROGÈNE|Élément le plus léger|4;CARBONE|Base de la vie|3;GAZ|Fluide sans forme propre|3;LIQUIDE|État fluide de la matière|3;SOLIDE|État rigide|3;GRAVITÉ|Attraction terrestre|4;LUMIÈRE|Elle voyage à 300 000 km/s|3;CHALEUR|Sensation du chaud|3;FROID|Contraire de chaud|2;ÉLECTRICITÉ|Courant qui alimente les prises|4;AIMANT|Il attire certains métaux|4;BATTERIE|Réserve d'électricité|4;MOTEUR|Il fait avancer un véhicule|2;TÉLESCOPE|Il observe les astres|4;MICROSCOPE|Il grossit l'infiniment petit|4;FOSSILE|Reste ancien dans la roche|4;DINOSAURE|Reptile géant disparu|3;SQUELETTE|Charpente osseuse|3;ÉVOLUTION|Théorie de Darwin|4;EMPIRE|Vaste territoire d'un empereur|4;PHARAON|Souverain égyptien|3;PYRAMIDE|Monument triangulaire d'Égypte|3;GUERRE|Conflit armé|2;BATAILLE|Combat entre armées|3;RÉVOLUTION|Bouleversement de 1789|3;NAPOLÉON|Empereur de Waterloo|3;CLÉOPÂTRE|Reine d'Égypte|4;ZEUS|Maître de l'Olympe|3;HERCULE|Héros aux douze travaux|4;ULYSSE|Roi d'Ithaque|4;TITAN|Géant mythologique|3;SPHINX|Gardien du plateau de Gizeh|5;VIKING|Navigateur scandinave|3;CROISADE|Expédition médiévale|4;LÉGENDE|Récit transmis oralement|3;MYTHE|Récit des dieux antiques|3;FANTÔME|Revenant en drap|3;VAMPIRE|Buveur d'hémoglobine|3;FÉE|Marraine au pouvoir magique|3;GÉANT|Être de taille démesurée|3;PARIS|Capitale française|1;LYON|Ville des traboules|3;MARSEILLE|Cité phocéenne|3;NICE|Ville de la Promenade des Anglais|3;LILLE|Capitale des Flandres françaises|3;TOULOUSE|Ville rose|3;BORDEAUX|Port de la Lune|3;NANTES|Ville des ducs de Bretagne|3;STRASBOURG|Siège du Parlement européen|4;RENNES|Capitale bretonne|3;FRANCE|Pays de la Marseillaise|1;ESPAGNE|Pays de Madrid|3;ITALIE|Pays en forme de botte|3;ALLEMAGNE|Pays de Berlin|3;BELGIQUE|Pays de Bruxelles|3;SUISSE|Pays neutre aux Alpes|3;JAPON|Archipel de Tokyo|3;CHINE|Pays de la Grande Muraille|3;INDE|Pays du Taj Mahal|3;BRÉSIL|Pays du carnaval de Rio|3;CANADA|Pays de l'érable et du sirop|3;ÉGYPTE|Pays du Nil|3;AFRIQUE|Continent du Sahara|3;EUROPE|Vieux continent|3;ASIE|Plus vaste continent|3;AMÉRIQUE|Nouveau Monde|3;ALPES|Massif du Mont-Blanc|3;PYRÉNÉES|Chaîne frontalière du sud-ouest|4;SEINE|Fleuve de la capitale|3;LOIRE|Fleuve des châteaux|4;RHÔNE|Fleuve du Valais|4;CORSE|Île de beauté|3;BRETAGNE|Région des menhirs|3;NORMANDIE|Région du débarquement de 1944|4;PROVENCE|Région des cigales|4;ALSACE|Région de la choucroute|4;AMOUR|Sentiment qui lie les amants|1;HAINE|Aversion extrême|2;COLÈRE|Emportement soudain|2;TRISTESSE|Chagrin|2;COURAGE|Vertu du brave|2;SAGESSE|Vertu de la prudence éclairée|4;BONHEUR|État de félicité|2;CHANCE|Veine, bonne fortune|4;DESTIN|Sort écrit d'avance|4;LIBERTÉ|Droit de choisir|2;JUSTICE|Équité rendue par un tribunal|2;VÉRITÉ|Contraire du mensonge|2;MENSONGE|Fausse affirmation|2;HONNEUR|Dignité|4;AVENTURE|Voyage plein d'imprévus|2;VOYAGE|Déplacement lointain|2;VACANCES|Congés|2;REPOS|Pause réparatrice|2;TRAVAIL|Activité professionnelle|2;DÉFI|Épreuve proposée à un concurrent|2;HASARD|Ce qui arrive sans raison|4;RISQUE|Danger possible|2;SURPRISE|Événement inattendu|2;PATIENCE|Vertu de l'attente|2;SILENCE|Quand plus rien ne se dit|2;MYSTÈRE|Chose inexplicable|4;JAUNE|Couleur des tournesols|2;VIOLET|Couleur de l'aubergine|2;MARRON|Couleur de la châtaigne|2;DORÉ|Qui a l'éclat de l'or|2;DELTA|Embouchure en éventail d'un fleuve|4;STEPPE|Vaste plaine herbeuse d'Asie centrale|4;TUNDRA|Plaine glacée des hautes latitudes|4;EVEREST|Plus haut sommet du monde|4;AMAZONE|Fleuve géant d'Amérique du Sud|4;DANUBE|Fleuve de Vienne et de Budapest|4;TAMISE|Fleuve de Londres|4;ANDES|Cordillère d'Amérique du Sud|4;SAHARA|Plus grand désert chaud du monde|4;ISLANDE|Pays de Reykjavik|4;NORVÈGE|Pays d'Oslo|4;SUÈDE|Pays de Stockholm|3;GRÈCE|Pays d'Athènes|3;PORTUGAL|Pays de Lisbonne|3;IRLANDE|Pays de Dublin|3;AUTRICHE|Pays de Vienne et de Mozart|4;HONGRIE|Pays de Budapest|4;POLOGNE|Pays de Varsovie|4;RUSSIE|Plus grand pays du monde|3;TURQUIE|Pays d'Ankara|4;MAROC|Pays de Rabat et de Marrakech|3;ALGÉRIE|Pays de la Casbah|3;TUNISIE|Pays de Carthage et de Hammamet|4;SÉNÉGAL|Pays de Dakar|4;AUSTRALIE|Pays des kangourous|3;MADAGASCAR|Terre des lémuriens|4;MOLIÈRE|Auteur du Misanthrope|4;HUGO|Poète des Misérables|4;BALZAC|Auteur de la Comédie humaine|4;VOLTAIRE|Philosophe de Candide|4;CAMUS|Auteur de L'Étranger|4;FLAUBERT|Père de Madame Bovary|5;PROUST|Auteur d'une célèbre madeleine|5;RIMBAUD|Poète adolescent des Illuminations|5;GOTHIQUE|Style des cathédrales à ogives|4;FRESQUE|Peinture murale sur enduit frais|4;MOSAÏQUE|Assemblage de petits fragments colorés|4;DYNASTIE|Lignée de souverains|4;DÉMOCRATIE|Pouvoir du peuple|3;RÉPUBLIQUE|Régime sans monarque|4;TYRAN|Dirigeant despotique|4;OLYMPE|Mont des dieux grecs|4;ILIADE|Épopée d'Homère sur Troie|4;PHÉNIX|Oiseau qui renaît de ses cendres|4;ZÉNITH|Point du ciel à la verticale|4;GEYSER|Source jaillissante d'Islande|4;ALLIAGE|Mélange de métaux|4;BRONZE|Alliage de cuivre et d'étain|4;CUIVRE|Métal rougeâtre conducteur|4;PLOMB|Métal lourd et mou|4;MERCURE|Métal liquide ou planète proche du Soleil|4;SONNET|Poème de quatorze vers|4;ODE|Poème lyrique à la louange|4;SYNONYME|Mot de sens voisin|4;MONARCHIE|Régime d'un souverain héréditaire|4;ESTUAIRE|Embouchure large d'un fleuve à marée|5;ISTHME|Bande de terre entre deux mers|5;MÉANDRE|Courbe sinueuse d'une rivière|5;ATOLL|Île corallienne en anneau|5;FJORD|Longue baie étroite des côtes norvégiennes|5;MAGMA|Roche en fusion des profondeurs|5;MOUSSON|Régime saisonnier de l'Asie du Sud|5;ALIZÉ|Souffle constant des tropiques|5;ÉQUINOXE|Moment où le Soleil croise l'équateur céleste|5;SOLSTICE|Point extrême de la course annuelle du Soleil|5;NÉBULEUSE|Vaste amas de gaz cosmique|5;ÉLECTRON|Particule négative qui gravite autour du noyau|5;PHOTON|Grain de lumière|5;PROTON|Particule positive du noyau|5;NEUTRON|Particule neutre du noyau|5;ENZYME|Protéine qui accélère une réaction|5;ALCHIMIE|Art ancien de la transmutation|5;ALAMBIC|Appareil de distillation|5;PRISME|Solide transparent qui crée l'arc-en-ciel|5;HOMONYME|Mot qui se prononce comme un autre|5;ANTONYME|Mot de sens contraire|5;MÉTAPHORE|Image sans « comme »|5;HYPERBOLE|Exagération volontaire|5;PALINDROME|Mot qui se lit dans les deux sens|5;ALEXANDRIN|Vers de douze syllabes|5;HAIKU|Poème japonais de dix-sept syllabes|5;ÉLÉGIE|Poème plaintif|5;ÉPOPÉE|Long poème héroïque|5;PARADOXE|Affirmation contraire à l'opinion commune|5;ELLIPSE|Courbe ovale ou omission volontaire|5;ANAGRAMME|Mot formé des mêmes lettres qu'un autre|5;RENAISSANCE|Mouvement artistique européen du XVIe siècle|5;BAROQUE|Style exubérant du XVIIe siècle|5;OGIVE|Voûte à nervures croisées|5;CUBISME|Mouvement de Picasso et Braque|5;AQUEDUC|Canalisation monumentale romaine|5;FÉODALITÉ|Système de fiefs du Moyen Âge|5;SERF|Paysan attaché au domaine seigneurial|5;AGORA|Centre de la vie civique athénienne|5;ODYSSÉE|Épopée d'Homère après la guerre de Troie|5;MINOTAURE|Homme à tête de taureau enfermé en Crète|5;ATLAS|Titan portant le ciel ou recueil de cartes|5;CERBÈRE|Gardien à trois têtes des Enfers|5;KRAKEN|Monstre marin des légendes nordiques|5;VOLGA|Plus long fleuve d'Europe|5;ALGORITHME|Suite d'instructions pour résoudre un problème|5;PROTOCOLE|Ensemble de règles d'échange entre machines|5;BINAIRE|Système de numération en base deux|5;OCTET|Huit bits|5;PROCESSEUR|Cerveau d'un ordinateur|5;THÉORÈME|Proposition démontrée|5;PARALLÈLE|Droite qui ne croise jamais une autre|5;OXYDATION|Réaction avec l'oxygène|5;FUSION|Passage de l'état solide à l'état liquide|5;ABSURDE|Qui défie la raison|5;CHIMÈRE|Monstre mêlant lion, chèvre et serpent|5;CRYPTE|Salle souterraine d'une église|5;NEF|Vaisseau central d'une église|5;CLOÎTRE|Galerie couverte d'un monastère|5;ABBAYE|Monastère dirigé par un abbé|5;ARGOT|Langage familier d'un milieu|5;JARGON|Vocabulaire propre à un métier|5;MAT|Fin de partie aux échecs|5;LOOT|Butin laissé par un ennemi vaincu|4;PATCH|Correctif publié par l'éditeur|4;PING|Temps de latence d'une connexion|4;SKIN|Apparence personnalisée d'un personnage|4;NOOB|Débutant maladroit en ligne|3;LAG|Retard de réponse en ligne|3;RESPAWN|Réapparition après une mort virtuelle|5;NERF|Affaiblissement d'un personnage par un patch|5;BUFF|Amélioration temporaire d'une capacité|5;GRIND|Répétition fastidieuse pour progresser|5;SPEEDRUN|Course pour finir un jeu au plus vite|5;FRAG|Élimination d'un adversaire|5;CAMPER|Rester embusqué sans bouger en ligne|5;SANDBOX|Jeu à monde ouvert sans objectif imposé|5;TEXTURE|Revêtement d'un modèle en 3D|5;ÉMULATEUR|Logiciel imitant une ancienne console|5;LOBBY|Salle d'attente avant une partie|5;RAID|Expédition de groupe contre le méchant final|5;TANK|Rôle qui encaisse les coups d'un groupe|5;LATENCE|Délai entre une action et sa réponse|5;HITBOX|Zone de collision d'un personnage|6;ROGUELIKE|Jeu à donjons générés aléatoirement|6;SHADER|Programme de rendu d'un effet visuel|6;POLYGONE|Facette d'un modèle en trois dimensions|6;FRAMERATE|Nombre d'images par seconde|6;PHISHING|Hameçonnage par faux courriel|6;COMPILATEUR|Traducteur du code source en langage machine|6;PÉRIHÉLIE|Point de l'orbite le plus proche du Soleil|6;QUASAR|Noyau galactique extrêmement lumineux|6;PULSAR|Astre compact émettant des impulsions radio|6;ENTROPIE|Mesure du désordre en thermodynamique|6;ISOTOPE|Variante d'un élément selon sa masse|6;MITOSE|Division qui produit deux noyaux identiques|6;CHROMOSOME|Filament porteur de l'hérédité|6;EUPHÉMISME|Atténuation d'une réalité pénible|6;ALLITÉRATION|Répétition d'un même son consonantique|6;PÉGASE|Monture ailée de Bellérophon|6;STALACTITE|Concrétion qui pend au plafond d'une grotte|6;STALAGMITE|Concrétion qui monte du sol d'une grotte|6;BEFFROI|Tour de guet d'une ville du Nord|6;GAMBIT|Sacrifice d'ouverture aux échecs|6;ANACOLUTHE|Rupture dans la construction d'une phrase|6;SYNECDOQUE|Figure qui désigne le tout par la partie|6;OXYMORE|Alliance de deux mots contradictoires|6;PLÉONASME|Redondance comme « monter en haut »|6;APHORISME|Maxime brève|6;ÉPITAPHE|Inscription funéraire|6;PALIMPSESTE|Parchemin gratté puis réécrit|6;ASTROLABE|Instrument de navigation antique|6;SEXTANT|Instrument de mesure de la hauteur des astres|6;CHRONOMÈTRE|Montre de haute précision|6;HOMÈRE|Aède de l'Iliade et de l'Odyssée|6;SOCRATE|Philosophe qui but la ciguë|6;PLATON|Disciple de Socrate, auteur de la République|6;ARISTOTE|Précepteur d'Alexandre le Grand|6;NIETZSCHE|Philosophe du surhomme|6;DESCARTES|Auteur du « je pense, donc je suis »|6;PASCAL|Savant au triangle arithmétique|6;LOGARITHME|Fonction réciproque de l'exponentielle|6;HYPOTHÉNUSE|Plus grand côté du triangle rectangle|6;ASYMPTOTE|Droite dont une courbe s'approche à l'infini|6;ISOCÈLE|Se dit d'un triangle à deux côtés égaux|6;PÉRIPLE|Long voyage maritime autour d'un territoire|6;SYMBIOSE|Association durable à bénéfice mutuel|6;OSMOSE|Passage d'un solvant à travers une membrane|6;MÉTABOLISME|Ensemble des réactions chimiques du vivant|6;CATALYSEUR|Substance qui accélère une réaction sans être consommée|6;PLASMA|Quatrième état de la matière|6;PARADIGME|Modèle de pensée dominant|6;SYLLOGISME|Raisonnement à trois propositions|6;DIALECTIQUE|Art de discuter par thèse et antithèse|6`;

  /* <v2-words> */
  // Dictionnaire v2 : une entrée par ligne, MOT|indice|force. Les séparateurs (espace, trait d'union, apostrophe)
  // ne prennent pas de case. Source de travail : words/*.txt (voir tools/check-words.js).
  const V2_THEMES = {
    // Vie quotidienne (174)
    vie: `ASPIRATEUR|Appareil qui avale la poussière|2
BALAYETTE|Petit balai accompagné d'une pelle|3
BASSINE|Grande cuvette ronde|3
BIBELOT|Petit objet décoratif|3
BOCAL|Récipient de verre à large ouverture|2
BOUILLOIRE|Elle chauffe l'eau pour l'infusion|2
CAFETIÈRE|Appareil qui prépare la boisson du matin|2
CASSEROLE|Ustensile à queue pour cuire|1
CENDRIER|Récipient pour les mégots|2
CHANDELIER|Support à plusieurs bougies|3
CHARNIÈRE|Pièce articulée d'une porte|3
CINTRE|Support pour suspendre un vêtement|2
COMMODE|Meuble à tiroirs|2
CONGÉLATEUR|Il conserve les aliments à très basse température|2
COUETTE|Épaisse couverture garnie de duvet|2
COUSSIN|Petit sac moelleux pour s'appuyer|1
CUVETTE|Récipient large et peu profond|2
DÉTERGENT|Produit de nettoyage|3
DOUCHE|Jet d'eau pour se laver|1
ÉPONGE|Tampon absorbant pour nettoyer|2
ÉVIER|Bac de cuisine pour la vaisselle|2
FAUTEUIL|Siège confortable à accoudoirs|1
FRIGO|Réfrigérateur familier|1
GOBELET|Petit récipient sans anse|2
HAMAC|Lit de toile suspendu|2
LAVABO|Vasque de la salle de bains|2
LESSIVE|Produit pour laver le linge|2
LITERIE|Matelas, draps et couettes|3
LOCATAIRE|Il paie un loyer|3
MATELAS|Partie moelleuse du lit|2
MOQUETTE|Tapis fixé sur tout le sol|3
NAPPE|Tissu étendu sur la table|2
OREILLER|Coussin pour la tête au lit|2
PANIER|Contenant d'osier à anse|1
PASSOIRE|Elle égoutte les pâtes|2
PERSIENNE|Volet à lames|4
PLACARD|Armoire encastrée|2
PLAFOND|Surface au-dessus de la tête dans une pièce|2
PLAID|Couverture écossaise|3
PLANCHER|Sol en lattes de bois|3
POIGNÉE|Elle sert à tenir ou à ouvrir|2
POUBELLE|Récipient à déchets|1
PRISE|Elle accueille la fiche électrique|2
RADIATEUR|Appareil de chauffage mural|2
ROBINET|Il laisse couler l'eau|1
RONDELLE|Petit disque mince|3
RÂTEAU|Outil à dents du jardinier|2
SERVIETTE|Linge pour s'essuyer|1
SOUCOUPE|Petite assiette sous la tasse|2
TABOURET|Siège sans dossier|2
TASSE|Récipient à anse pour boire chaud|1
THÉIÈRE|Récipient pour infuser|2
TORCHON|Linge de cuisine|2
TOURNEVIS|Outil pour les vis|2
TRAVERSIN|Long coussin cylindrique|4
TUYAU|Conduit souple ou rigide|2
VAISSELLE|Assiettes et couverts à laver|2
VÉRANDA|Pièce vitrée accolée à une habitation|3
VERROU|Fermeture coulissante d'une porte|3
VESTIAIRE|Lieu où l'on dépose son manteau|3
VITRINE|Devanture vitrée d'un magasin|2
VOLET|Panneau mobile devant la vitre|2
ANORAK|Veste imperméable à capuche|3
BÉRET|Coiffe ronde et plate des Basques|2
BLOUSON|Veste courte|2
BOTTE|Chaussure montante|1
BOUTON|Il ferme la chemise|1
BRETELLE|Bande élastique qui soutient le pantalon|3
CASQUETTE|Coiffe à visière|1
CEINTURE|Elle serre la taille|1
CHAUSSETTE|Elle habille le pied dans la chaussure|1
COSTUME|Ensemble veste et pantalon|2
CRAVATE|Bande de tissu nouée au col|2
GILET|Vêtement sans manches boutonné|2
IMPERMÉABLE|Il protège de la pluie|3
JUPE|Vêtement féminin sans jambes|1
LACET|Cordon de chaussure|2
MITAINE|Gant sans doigts séparés|4
MOUFLE|Gant à un seul compartiment|3
PEIGNOIR|Vêtement de sortie de bain|3
PULL|Tricot chaud|1
PYJAMA|Tenue de nuit|1
SANDALE|Chaussure ouverte d'été|2
SURVÊTEMENT|Tenue de sport confortable|3
TABLIER|Vêtement qui protège le devant|2
VESTE|Vêtement à manches ouvert devant|1
AUBERGINE|Légume violet allongé|2
BAGUETTE|Pain long et fin|1
BISCUIT|Gâteau sec|1
BRIOCHE|Pâtisserie moelleuse au beurre|2
CÉLERI|Légume à longues côtes|3
CHAMPAGNE|Vin pétillant|2
CHOU|Légume à feuilles serrées|2
CITROUILLE|Grosse courge orange|2
COURGETTE|Légume vert allongé|2
CROISSANT|Viennoiserie en forme de lune|1
ÉPINARD|Légume vert de Popeye|2
FARINE|Poudre issue du blé|1
FENOUIL|Légume à saveur d'anis|4
FLAN|Entremets à la crème cuit|2
FRAMBOISE|Petite baie rouge à pépins|2
GINGEMBRE|Racine piquante|3
HARICOT|Légumineuse à cosse|2
KIWI|Fruit à chair verte|2
LASAGNE|Plat italien en couches de pâte|2
LÉGUME|Végétal cuisiné non sucré|2
LENTILLE|Légumineuse du Puy|2
MARMELADE|Confiture d'agrumes|3
MAYONNAISE|Sauce à l'œuf et à l'huile|2
MOUTARDE|Condiment de Dijon|2
NOISETTE|Petit fruit sec du coudrier|2
OMELETTE|Œufs battus et cuits à la poêle|1
PASTÈQUE|Gros fruit rouge d'été|3
PÂTISSERIE|Gâteaux ou boutique qui les vend|2
POIREAU|Légume blanc et vert allongé|2
POTIRON|Courge d'automne|3
RADIS|Petit légume rouge piquant|2
RAVIOLI|Pâte farcie italienne|2
ROMARIN|Herbe aromatique du Midi|3
SANDWICH|Garniture entre deux tranches de pain|1
SARDINE|Petit poisson en boîte|1
SPAGHETTI|Pâte longue et fine|1
TAPIOCA|Fécule en petites perles|4
THON|Gros poisson de la conserve|2
TRUFFE|Champignon souterrain précieux|3
VANILLE|Parfum de gousse|2
VINAIGRETTE|Sauce de l'entrée crue|3
YAOURT|Lait fermenté|1
ABRICOT|Fruit orangé à noyau|1
ARTICHAUT|Légume au cœur tendre et aux feuilles écailleuses|3
ASPERGE|Légume en pointe, vert ou blanc|3
BAGAGE|Ce qu'on met dans la valise|2
BANQUET|Grand repas de fête|3
BOISSON|Liquide qu'on avale|1
BONNET|Coiffe de laine|1
BOUCLE|Anneau de la ceinture|3
BROCHETTE|Morceaux enfilés sur une pique|3
CACAHUÈTE|Graine qu'on grignote à l'apéritif|2
CARAMEL|Sucre fondu et doré|2
CHANTILLY|Crème fouettée|3
CHIPS|Fines rondelles de pomme de terre frites|1
CHORIZO|Saucisson espagnol|3
COMPOTE|Fruits cuits en purée|2
CONFITURE|Fruits cuits avec du sucre|1
CORNICHON|Petit concombre au vinaigre|3
CRÈME|Partie grasse du lait|1
CRUDITÉ|Légume servi sans cuisson|3
DÎNER|Repas du soir|1
ÉCHALOTE|Petit oignon allongé|3
ESPRESSO|Café serré|3
FONDUE|Plat savoyard au caquelon|2
GAUFRE|Pâtisserie quadrillée|2
GRATIN|Plat doré au four|3
GRILLADE|Viande cuite sur la braise|3
GUIMAUVE|Confiserie molle et sucrée|3
HAMBURGER|Sandwich de steak haché|1
LÉGUMINEUSE|Plante à gousses|4
MACARON|Biscuit rond et fourré|2
MADELEINE|Petit gâteau en coquille|2
MANDARINE|Petit agrume facile à peler|1
MELBA|Pêche garnie de glace et de framboise|5
MIRABELLE|Petite prune jaune|3
MOZZARELLA|Fromage italien filant|2
MUESLI|Mélange de céréales du matin|3
NOUILLE|Pâte alimentaire en rubans|1
OLIVE|Fruit de l'olivier|1
PAELLA|Plat espagnol au riz|2
PANCAKE|Crêpe épaisse américaine|3
PÂTÉ|Préparation de viande hachée|2
PIZZA|Galette italienne garnie|1
POMMADE|Crème épaisse pour la peau|3
PRALINE|Amande enrobée de sucre|3
PROFITEROLE|Chou garni de glace et nappé de chocolat|4
QUICHE|Tarte salée lorraine|2`,
    // Vie de tous les jours (134)
    quo: `POIVRON|Légume rouge, vert ou jaune|2
CONCOMBRE|Légume vert allongé des crudités|2
BROCOLI|Petit arbre vert et comestible|2
BETTERAVE|Racine rouge sucrée|3
NAVET|Racine blanche du pot-au-feu|3
LENTILLES|Graines du petit salé|2
SEMOULE|Base du couscous|2
JAMBONNEAU|Petite pièce de porc salée|5
SAUCISSON|Charcuterie sèche en rondelles|2
CHARCUTERIE|Produits à base de porc|3
RÔTI|Viande cuite au four en morceau|2
CÔTELETTE|Morceau de viande sur l'os|3
ESCALOPE|Fine tranche de viande panée|3
GIGOT|Cuisse d'agneau rôtie|3
DINDE|Volaille de Noël|2
MORUE|Poisson de la brandade|3
CREVETTE|Crustacé rose aux salades|1
HOMARD|Crustacé bleu devenu rouge|3
LANGOUSTE|Crustacé sans pinces, très recherché|4
BEIGNET|Pâte frite et sucrée|3
NOUGAT|Confiserie aux amandes et au miel|3
KETCHUP|Sauce tomate des frites|1
PERSIL|Herbe aromatique à ciseler|2
BASILIC|Herbe du pistou|3
CIBOULETTE|Herbe fine en brins|4
THYM|Herbe de Provence|2
LAURIER|Feuille du bouquet garni|3
CANNELLE|Épice en bâtons|3
SAFRAN|Épice dorée de la paella|4
BOUILLON|Liquide de cuisson parfumé|2
POTAGE|Soupe épaisse|2
KEBAB|Viande à la broche dans un pain|2
COUSCOUS|Plat maghrébin de semoule|2
RACLETTE|Fromage fondu servi avec des pommes de terre|2
CHOUCROUTE|Légume fermenté d'Alsace|3
CASSOULET|Plat de haricots du Sud-Ouest|3
CRÈME BRÛLÉE|Dessert à la croûte de sucre caramélisé|3
MARMITE|Grand récipient de cuisson|3
COCOTTE|Cuisson mijotée en fonte|3
ÉCUMOIRE|Louche percée|5
LOUCHE|Grande cuillère pour la soupe|2
SPATULE|Ustensile plat pour retourner|3
CARAFE|Récipient à eau ou à vin|2
MICRO-ONDES|Four rapide|2
SERPILLIÈRE|Chiffon pour laver le sol|3
SHAMPOOING|Produit pour les cheveux|1
DENTIFRICE|Pâte qui rend l'haleine fraîche|2
RASOIR|Il coupe la barbe|2
RIDEAUX|Tissus aux fenêtres|1
AMPOULE|Elle s'éclaire quand on appuie sur l'interrupteur|1
POTAGER|Jardin de légumes|3
TONDEUSE|Machine qui coupe l'herbe|2
ARROSOIR|Récipient pour l'eau des fleurs|2
BROUETTE|Chariot à une roue|3
PELLE|Outil pour creuser|1
BÊCHE|Outil pour retourner la terre|4
TENAILLES|Outil pour arracher les clous|4
PERCEUSE|Outil qui fait des trous|2
ÉCHELLE|Elle sert à monter|1
VIS|Tige filetée|1
COLLE|Elle fait tenir ensemble|1
VÊTEMENT|Habit qu'on porte|1
GANT|Il couvre la main|1
PANTOUFLE|Chaussure d'intérieur|2
COLLANT|Bas qui monte aux hanches|3
FOULARD|Carré de soie pour le cou|3
SACOCHE|Petit sac à bandoulière|4
PASSEPORT|Document pour passer la frontière|2
BILLET|Titre de transport|1
QUAI|Bord du bassin où l'on embarque|2
TRAMWAY|Rame électrique en ville|2
AUTOBUS|Transport urbain à arrêts|1
SCOOTER|Deux-roues à plancher|2
TROTTINETTE|Planche à roulettes avec guidon|2
VOLANT|Il tourne pour diriger la voiture|2
FREIN|Il ralentit le véhicule|1
PNEU|Enveloppe de la roue|2
RETRAIT|Action de prendre de l'argent|4
CARREFOUR|Croisement de routes|2
TROTTOIR|Bord de la rue pour les piétons|2
FEU ROUGE|Il impose l'arrêt|1
PÉAGE|Barrière d'autoroute à payer|3
AUTOROUTE|Voie rapide à péage|1
HANDBALL|Sport de balle à la main|2
VOLLEY|Sport du filet à ballon|2
KARATÉ|Art martial de coups|3
ÉQUITATION|Sport du cheval|2
SURF|Sport de vague|2
YOGA|Discipline de postures|2
MARATHON|Course de plus de quarante kilomètres|2
SPRINT|Course très rapide|3
SIFFLET|Instrument de l'arbitre|2
MAILLOT|Tenue du sportif|2
TROPHÉE|Prix remis au vainqueur|3
ENTRAÎNEUR|Il prépare son équipe|3
GARDIEN|Joueur devant le but|2
ATTAQUANT|Joueur qui cherche à marquer|3
DÉFENSEUR|Joueur qui protège son but|3
PÂTISSIER|Il fait les gâteaux|2
INFIRMIÈRE|Elle soigne à l'hôpital|2
DENTISTE|Il soigne les caries|1
PHARMACIEN|Il délivre les médicaments|2
GENDARME|Policier militaire|1
ÉLECTRICIEN|Il installe les fils|2
MENUISIER|Il travaille le bois|2
SERRURIER|Il fabrique et répare les clés|3
COIFFEUR|Il coupe les cheveux|1
VIGNERON|Il cultive le raisin à vin|3
PÊCHEUR|Il prend des poissons|1
ARCHITECTE|Il dessine les bâtiments|2
PROFESSEUR|Il enseigne|1
ÉTUDIANT|Celui qui suit des cours supérieurs|1
CARTABLE|Sac d'écolier|3
CAHIER|Carnet d'écolier|1
GOMME|Elle efface|1
COMPAS|Il trace des cercles|2
TABLEAU NOIR|Surface où l'on écrit à la craie|2
CRAIE|Bâton blanc pour écrire|2
RÉCRÉATION|Pause dans la cour d'école|2
DIPLÔME|Titre d'un cursus achevé|2
POUPÉE|Jouet à figure humaine|1
PELUCHE|Jouet doux|2
PUZZLE|Casse-tête d'images à assembler|1
LEGO|Briques de construction danoises|2
TOBOGGAN|Glissoire d'un parc|3
BALANÇOIRE|Siège suspendu qui va et vient|2
ÉCHECS|Jeu du roi et de la reine|1
DAMES|Jeu de pions sur damier|2
DOMINO|Jeu de pièces à points|2
BILLARD|Jeu à boules et queue|2
FLÉCHETTES|Jeu de pointes lancées sur une cible|3
POKER|Jeu de cartes à miser|2
TAROT|Jeu de cartes à 78 lames|3
BELOTE|Jeu de cartes de bistrot|3`,
    // Nature et animaux (209)
    nat: `ALBATROS|Grand oiseau marin aux ailes immenses|4
ALLIGATOR|Reptile d'Amérique au museau large|3
ANACONDA|Énorme serpent constricteur d'Amazonie|4
ANCHOIS|Petit poisson salé des pizzas|2
ANTILOPE|Herbivore élancé à cornes d'Afrique|3
AUTRUCHE|Plus grand oiseau, incapable de voler|2
BABOUIN|Singe à museau de chien|3
BARRACUDA|Poisson tropical aux dents acérées|4
BÉLIER|Mâle de la brebis|3
BISON|Grand bovidé des prairies américaines|3
BLAIREAU|Petit mammifère nocturne à rayures blanches|4
BOUQUETIN|Chèvre sauvage des Alpes aux grandes cornes|4
BUFFLE|Bovin sauvage à cornes recourbées|3
CAFARD|Insecte brun des cuisines|2
CAIMAN|Crocodilien d'Amérique du Sud|4
CALAMAR|Mollusque aux dix bras|3
CANARI|Petit oiseau jaune en cage|2
CASTOR|Rongeur bâtisseur de barrages|3
CHACAL|Canidé charognard d'Afrique|4
CHAMOIS|Antilope des montagnes|3
CHENILLE|Larve du papillon|2
CHIMPANZÉ|Grand singe très proche de l'homme|3
CHOUETTE|Rapace nocturne au regard fixe|2
CIGALE|Insecte chanteur de Provence|2
CIGOGNE|Grand échassier qui niche sur les toits alsaciens|3
COCCINELLE|Bête à bon Dieu|2
COLIBRI|Minuscule oiseau qui vole sur place|3
CORMORAN|Oiseau marin plongeur noir|4
COYOTE|Canidé des plaines d'Amérique du Nord|4
CRAPAUD|Batracien à peau verruqueuse|2
CRIQUET|Insecte sauteur dévastateur de cultures|3
CROCODILE|Grand reptile aquatique aux dents nombreuses|2
DROMADAIRE|Camélidé à une seule bosse|3
ÉLAN|Grand cervidé du Nord|3
ÉPERLAN|Petit poisson argenté|5
ÉPERVIER|Petit rapace diurne|4
ÉTOURNEAU|Oiseau sociable aux vols en nuées|4
FAISAN|Oiseau de chasse au plumage coloré|3
FLAMANT|Échassier rose|2
FOURMILIER|Mammifère à langue collante qui mange des insectes|4
FRELON|Grosse guêpe|3
GAZELLE|Antilope gracieuse et rapide|3
GENETTE|Petit carnassier à queue annelée|6
GORILLE|Plus grand des primates|2
GUÊPE|Insecte rayé qui pique|2
GUÉPARD|Félin le plus rapide du monde|3
HAMSTER|Petit rongeur de compagnie|2
HARENG|Poisson fumé ou saur|3
HÉRON|Échassier gris pêcheur|3
HIPPOCAMPE|Petit poisson à tête de cheval|3
HYÈNE|Charognard au rire strident|3
IBIS|Échassier au long bec courbe|4
IGUANE|Gros lézard à crête|3
JAGUAR|Grand félin tacheté d'Amérique|3
KANGOUROU|Marsupial sauteur d'Australie|2
KOALA|Marsupial grimpeur aux feuilles d'eucalyptus|2
LAMANTIN|Mammifère marin herbivore dit vache de mer|5
LÉOPARD|Félin tacheté d'Afrique et d'Asie|3
LÉZARD|Petit reptile à quatre pattes et longue queue|2
LIBELLULE|Insecte aux ailes transparentes près de l'eau|3
LOUTRE|Mammifère aquatique à fourrure dense|3
LYNX|Félin aux oreilles à pinceaux|3
MAQUEREAU|Poisson bleu rayé|3
MARMOTTE|Rongeur qui hiberne en montagne|2
MOUETTE|Oiseau de mer criard|1
MULOT|Petit rongeur des champs|3
NARVAL|Cétacé à longue défense torsadée|5
ORQUE|Mammifère marin noir et blanc|4
OTARIE|Mammifère marin qui s'amuse avec un ballon|3
PANDA|Ours noir et blanc de Chine|1
PANTHÈRE|Félin noir ou tacheté|2
PÉLICAN|Oiseau à grande poche sous le bec|3
PIGEON|Oiseau des villes qui roucoule|1
PINSON|Petit oiseau chanteur|3
PIVERT|Oiseau qui frappe l'écorce|4
PLIE|Poisson plat|5
POULPE|Céphalopode à huit bras|3
PUCE|Insecte sauteur parasite|2
PUNAISE|Insecte nuisible à la mauvaise odeur|3
PYTHON|Grand serpent constricteur|3
RHINOCÉROS|Pachyderme à corne sur le nez|2
ROSSIGNOL|Oiseau au chant nocturne célèbre|4
SALAMANDRE|Amphibien noir tacheté de jaune|4
SCARABÉE|Coléoptère sacré des Égyptiens|4
SCORPION|Arachnide à dard venimeux|2
SÉSAME|Graine oléagineuse|3
SOLE|Poisson plat apprécié meunière|3
SOURICEAU|Petit d'un rongeur gris|3
TAUREAU|Mâle de la vache|2
TÉTARD|Larve de grenouille|3
TOUCAN|Oiseau tropical au gros bec coloré|3
TRUITE|Poisson d'eau vive|2
TURBOT|Poisson plat noble|5
VAUTOUR|Charognard aux grandes ailes|3
VIPÈRE|Serpent venimeux d'Europe|3
WOMBAT|Marsupial fouisseur d'Australie|5
ACACIA|Arbre épineux de la savane|3
AJONC|Arbuste épineux à fleurs jaunes|5
ALOÈS|Plante grasse aux vertus médicinales|4
ANÉMONE|Fleur printanière ou animal marin|4
BOULEAU|Arbre à écorce blanche|3
BRUYÈRE|Plante des landes à petites fleurs roses|4
CAMÉLIA|Arbuste à fleurs roses ou blanches|4
CAPUCINE|Fleur orangée comestible|4
CÈDRE|Grand conifère du Liban|3
CHARME|Arbre des haies|5
CHÂTAIGNIER|Arbre qui donne des marrons comestibles|4
CIPRÈS|Conifère élancé des cimetières|4
COQUELICOT|Fleur rouge des champs de blé|2
DAHLIA|Fleur aux pétales nombreux|3
EDELWEISS|Fleur blanche et laineuse des cimes|4
ÉPICÉA|Sapin de Noël classique|4
ÉRABLE|Arbre dont la feuille orne le drapeau canadien|3
EUCALYPTUS|Arbre australien aux feuilles parfumées|3
FOUGÈRE|Plante sans fleurs à frondes|3
FUSAIN|Arbuste dont le charbon sert à dessiner|5
GÉRANIUM|Fleur de balcon|2
GLYCINE|Liane à grappes mauves|4
HÊTRE|Arbre à écorce lisse grise|4
HIBISCUS|Fleur tropicale à grands pétales|3
HORTENSIA|Arbuste à boules bleues ou roses|3
IRIS|Fleur à trois pétales dressés|3
JACINTHE|Fleur de bulbe très parfumée|4
JASMIN|Fleur blanche très odorante|3
LIERRE|Plante grimpante toujours verte|3
LOTUS|Fleur sacrée des étangs d'Asie|3
MAGNOLIA|Arbre à grandes fleurs blanches ou roses|4
MAÏS|Céréale à épis jaunes|2
MENTHE|Herbe fraîche des infusions|2
MIMOSA|Arbuste aux pompons jaunes de l'hiver|3
MYRTILLE|Baie bleue des sous-bois|3
NARCISSE|Fleur jaune de printemps|3
NÉNUPHAR|Plante aquatique à larges feuilles flottantes|4
NOYER|Arbre qui donne des noix|2
OLIVIER|Arbre du Midi qui porte des olives|2
ORTIE|Plante qui pique|2
PAQUERETTE|Petite fleur blanche à cœur jaune|2
PENSÉE|Fleur aux pétales veloutés|3
PERVENCHE|Petite fleur bleue|4
PEUPLIER|Grand arbre élancé des routes|3
PIN|Conifère à aiguilles par deux|2
PISSENLIT|Fleur jaune qui devient boule de duvet|3
PLATANE|Arbre aux feuilles larges et à l'écorce qui s'écaille|3
PRIMEVÈRE|Fleur printanière jaune|4
RHUBARBE|Plante dont on mange les tiges en tarte|4
ROSEAU|Plante creuse des marais|3
SAULE|Arbre pleureur au bord de l'eau|3
SEQUOIA|Arbre géant de Californie|4
SOUCI|Fleur orangée ou préoccupation|3
TILLEUL|Arbre dont on fait une tisane|3
TOURNESOL|Grande fleur qui suit le soleil|2
TRÈFLE|Plante à trois feuilles|3
VIGNE|Arbrisseau grimpant des vignobles|2
VIOLETTE|Petite fleur parfumée mauve|3
YUCCA|Plante d'intérieur aux feuilles en épée|4
AVALANCHE|Masse de neige qui dévale la pente|3
BANQUISE|Glace de mer des pôles|3
BOURRASQUE|Coup de vent violent et bref|4
CANYON|Gorge profonde et étroite|3
CÔTE|Rivage d'une mer|2
CRATÈRE|Cavité au sommet d'un volcan|3
CREVASSE|Fente profonde dans un glacier|4
CUMULUS|Nuage blanc en chou-fleur|4
DÉLUGE|Pluie diluvienne|3
DÉPRESSION|Zone de basses pressions|4
ÉBOULIS|Amas de pierres au pied d'une pente|5
ÉROSION|Usure lente du relief|4
ÉTANG|Petite étendue d'eau stagnante|2
FALAISES|Parois de craie au bord de la Manche|3
GÉLÉE|Petit gel du matin|4
GORGE|Vallée étroite et encaissée|3
GROTTE|Cavité naturelle de la roche|2
HORIZON|Ligne lointaine où le ciel touche la terre|2
HUMUS|Terre noire riche en matière organique|4
LAGON|Étendue d'eau abritée par un récif corallien|4
LAVE|Roche en fusion émise par un volcan|2
MARAIS|Terrain détrempé et couvert de roseaux|3
MARÉE|Montée et descente de la mer|2
MIRAGE|Illusion d'optique dans le désert|3
OASIS|Point d'eau et de verdure au désert|2
PÉNINSULE|Terre entourée d'eau sauf d'un côté|4
PLAINE|Vaste étendue plate|2
PLATEAU|Haute terre plane|3
POLDER|Terre gagnée sur la mer aux Pays-Bas|5
PRÉCIPICE|Gouffre abrupt|4
RAFALE|Brusque coup de vent|3
RÉCIF|Barrière rocheuse ou corallienne proche de la surface|4
RIVAGE|Bord de mer ou de lac|3
ROSÉE|Gouttelettes du matin sur l'herbe|3
SAVANE|Plaine herbeuse tropicale|2
SÉISME|Tremblement de terre|3
SOURCE|Endroit où naît un cours d'eau|2
TORNADE|Tourbillon de vent destructeur|3
TORRENT|Cours d'eau de montagne impétueux|3
TSUNAMI|Immense vague d'origine sismique|3
TOURBIÈRE|Marais produisant de la tourbe|5
ARCHIPEL|Groupe d'îles|3
ATMOSPHÈRE|Enveloppe de gaz d'une planète|3
BAROMÈTRE|Instrument de mesure de la pression|4
CLIMAT|Ensemble des conditions météo d'une région|3
ÉCOSYSTÈME|Milieu et êtres vivants qui l'habitent|4
ÉQUATEUR|Ligne qui divise la Terre en deux hémisphères|3
FAUNE|Ensemble des animaux d'une région|3
FLORE|Ensemble des plantes d'une région|3
HÉMISPHÈRE|Moitié de la Terre|4
HYGROMÈTRE|Instrument mesurant l'humidité de l'air|6
LATITUDE|Distance angulaire à l'équateur|4
LONGITUDE|Distance angulaire au méridien d'origine|4
MÉRIDIEN|Demi-cercle reliant les deux pôles|4`,
    // Faune, ciel, terre et Histoire (84)
    div: `BOURDON|Gros insecte velu, ou cloche à son grave|3
PUCERON|Petit insecte des rosiers|3
SAUTERELLE|Insecte sauteur vert|2
TARENTULE|Grosse araignée|5
TERMITE|Insecte rongeur de bois|3
TRITON|Petit amphibien aquatique|5
PHOQUE|Mammifère marin à moustaches|3
MORSE|Grand mammifère marin à défenses|3
CACHALOT|Cétacé à grosse tête carrée|5
RAIE|Poisson plat aux nageoires en ailes|3
SEICHE|Mollusque à os blanc|5
HIPPOPOTAME|Gros mammifère africain des fleuves|2
LAMA|Camélidé des Andes|3
ALPAGA|Camélidé à laine précieuse|5
ORANG-OUTAN|Singe roux d'Asie|4
LÉMURIEN|Primate de Madagascar|5
SURICATE|Petit animal du désert qui se tient debout|5
PUMA|Félin d'Amérique|3
HERMINE|Fourrure blanche des rois|4
BELETTE|Petit carnassier au corps allongé|5
CHINCHILLA|Rongeur à fourrure très douce|5
LOIR|Rongeur dormeur|6
TAUPE|Animal creuseur de galeries|2
BREBIS|Femelle du bélier|2
AGNEAU|Petit de la brebis|1
ÂNE|Animal têtu au braiment|1
JUMENT|Femelle du cheval|5
POULAIN|Petit du cheval|3
POUSSIN|Petit de la poule|1
OISON|Petit de l'oie|5
LEVRAUT|Petit du lièvre|6
FAON|Petit du cerf ou du chevreuil|4
LOUVETEAU|Petit du loup|5
CHEVREUIL|Cervidé des forêts|2
SANGLIER|Cochon sauvage|2
RENNE|Cervidé tirant le traîneau du Père Noël|2
ISARD|Chamois des Pyrénées|6
MOUFLON|Mouton sauvage|6
VERGLAS|Fine couche de glace sur la route|3
OURAGAN|Tempête tropicale violente|2
CYCLONE|Dépression tropicale tournante|3
TYPHON|Cyclone du Pacifique|5
SIROCCO|Vent chaud du Sahara|6
MISTRAL|Vent froid du Midi|3
TRAMONTANE|Vent du Languedoc|5
CANICULE|Forte chaleur|2
ÉCLAIRCIE|Passage dégagé dans les nuages|4
ARC-BOUTANT|Soutien extérieur d'une cathédrale|6
SUPERNOVA|Explosion d'une étoile|5
ASTÉROÏDE|Petit corps rocheux du système solaire|4
MÉTÉORITE|Pierre tombée de l'espace|4
SATELLITE|Corps en orbite|2
ASTRONAUTE|Voyageur de l'espace|2
NEPTUNE|Planète bleue lointaine|3
URANUS|Planète penchée|4
SATURNE|Planète aux anneaux|2
JUPITER|Géante gazeuse du système solaire|2
VÉNUS|Étoile du berger|2
POLAIRE|Étoile du nord, ou relatif aux pôles|4
ORION|Constellation du chasseur|4
CASSIOPÉE|Constellation en forme de W|5
PLÉIADES|Amas d'étoiles de la constellation du Taureau|6
TROPIQUE|Ligne du Cancer ou du Capricorne|4
LAGUNE|Étendue d'eau séparée de la mer par un cordon|4
TOUNDRA|Plaine glacée sans arbres|5
MANGROVE|Forêt d'arbres de la mer tropicale|5
MARÉCAGE|Terrain bourbeux|4
GOUFFRE|Abîme très profond|4
MENHIR|Pierre dressée préhistorique|3
DOLMEN|Table de pierre préhistorique|4
CROMLECH|Cercle de menhirs|6
NÉOLITHIQUE|Âge de la pierre polie|6
MAMMOUTH|Éléphant préhistorique à poil|2
TRICÉRATOPS|Dinosaure à trois cornes|5
MOMIE|Corps embaumé|2
HIÉROGLYPHE|Signe de l'écriture égyptienne|5
CÉSAR|Dictateur romain assassiné aux ides de mars|2
NÉRON|Empereur romain, accusé d'avoir joué de la lyre pendant un incendie|4
CHARLEMAGNE|Empereur couronné en l'an 800|3
CLOVIS|Premier roi des Francs chrétien|4
LOUIS XIV|Le Roi-Soleil|3
JEANNE D'ARC|Pucelle d'Orléans|2
RICHELIEU|Cardinal de Louis XIII|5
COLBERT|Ministre de Louis XIV|5`,
    // Sciences (211)
    sci: `ACIDE|Substance au goût aigre qui fait virer le papier tournesol|3
ADN|Molécule porteuse du code génétique|3
ALCALIN|Se dit d'un milieu basique|5
ALGUE|Végétal aquatique sans racines|2
AMPÈRE|Unité d'intensité du courant|4
ANION|Ion chargé négativement|6
ANODE|Électrode positive|5
ANTENNE|Elle capte ou émet des ondes|3
ARGON|Gaz rare de l'air|5
ARSENIC|Poison célèbre, élément de numéro 33|4
AZOTE|Gaz majoritaire de l'air|3
BACTÉRIE|Être unicellulaire sans noyau|3
BASE|Substance qui neutralise un acide|3
BÉTON|Mélange de ciment, sable et gravier|2
BIOMASSE|Matière organique utilisable comme énergie|5
BORE|Élément chimique de numéro 5|6
BRONCHE|Conduit de l'air dans le poumon|4
CALCIUM|Minéral des os et du lait|3
CALORIE|Unité d'énergie des aliments|3
CAPTEUR|Dispositif qui mesure une grandeur|3
CATHODE|Électrode négative|5
CELLULOSE|Constituant principal des parois végétales|5
CHLORE|Gaz vert qui désinfecte les piscines|3
CIMENT|Poudre grise des maçons|3
CIRCUIT|Parcours fermé du courant|3
COBALT|Métal bleu de numéro 27|5
COMBUSTION|Réaction avec le feu|4
CONDUCTEUR|Matériau qui laisse passer le courant|4
CORROSION|Rouille qui ronge le métal|4
CRISTAL|Solide aux atomes ordonnés|3
CYCLE|Suite de phases qui se répète|3
DENSITÉ|Masse par unité de volume|4
DIAMANT|Carbone cristallisé le plus dur|2
DIFFRACTION|Étalement d'une onde sur un obstacle|6
DYNAMO|Générateur de courant d'un vélo|4
ÉBULLITION|Passage d'un liquide à la vapeur à gros bouillons|5
ÉLECTRODE|Pôle d'un générateur ou d'une pile|5
ÉLÉMENT|Substance simple du tableau de Mendeleïev|3
ÉMULSION|Mélange de deux liquides non miscibles|5
ENGRENAGE|Roues dentées qui s'entraînent|3
ÉQUATION|Égalité à résoudre|3
ÉVAPORATION|Passage lent du liquide à la vapeur|4
FERMENT|Agent biologique qui transforme le moût|5
FIBRE|Filament textile ou alimentaire|3
FILTRE|Il retient les impuretés|2
FLUOR|Halogène protecteur des dents|5
FORMULE|Écriture d'une relation ou d'une molécule|3
FRÉQUENCE|Nombre de cycles par seconde|4
FRICTION|Frottement entre deux surfaces|4
FUSIBLE|Il saute en cas de surtension|3
GÉNÉTIQUE|Science de l'hérédité|4
GÉNOME|Ensemble des gènes d'un être vivant|4
GÉOLOGIE|Science de l'écorce terrestre|4
GLUCOSE|Sucre simple du sang|4
GRAPHITE|Carbone des mines de crayon|4
GYROSCOPE|Appareil qui conserve son orientation|6
HÉLIUM|Gaz léger des ballons|3
HÉMOGLOBINE|Pigment rouge du sang|5
HORMONE|Messager chimique du corps|4
HUMIDITÉ|Quantité de vapeur d'eau dans l'air|3
HYDRAULIQUE|Qui fonctionne avec la pression d'un liquide|5
IMMUNITÉ|Résistance de l'organisme aux agents infectieux|4
INERTIE|Tendance d'un corps à garder son mouvement|5
INSULINE|Hormone qui régule la glycémie|4
IODE|Antiseptique brun, élément 53|5
IONISATION|Création d'ions|6
ISOLANT|Il ne laisse pas passer le courant|3
JOULE|Unité d'énergie du système international|4
KELVIN|Unité de température absolue|5
LASER|Faisceau de lumière cohérente|3
LEVIER|Barre qui multiplie la force|3
LITHIUM|Métal léger des batteries|4
MAGNÉTISME|Propriété d'attirer le fer|4
MASSE|Quantité de matière d'un corps|3
MATIÈRE|Ce dont les corps sont faits|3
MÉCANIQUE|Science des mouvements et des forces|3
MEMBRANE|Mince paroi souple de la cellule|4
MICRON|Millième de millimètre|6
MINERAI|Roche dont on extrait un métal|4
MUTATION|Modification du matériel génétique|4
NÉON|Gaz des enseignes lumineuses|4
NEURONE|Cellule du système nerveux|3
NICKEL|Métal blanc des pièces de monnaie|4
NOYAU|Centre d'une cellule ou d'un atome|3
NUCLÉAIRE|Relatif au noyau de l'atome|3
OHM|Unité de résistance électrique|4
ONDE|Propagation d'une perturbation|3
OPTIQUE|Science de la lumière et de la vision|3
ORBITE|Trajectoire autour d'un astre|3
ORGANISME|Être vivant|3
OXYDE|Combinaison d'un corps avec l'oxygène|4
OZONE|Gaz de la couche qui filtre les ultraviolets|3
PENDULE|Masse oscillante au bout d'un fil|3
PHOSPHORE|Élément de numéro 15 des allumettes|5
PIGMENT|Substance colorante|4
PILE|Source portative d'électricité|1
PISTON|Pièce coulissante d'un cylindre|3
PLANCTON|Organismes minuscules des eaux|4
PLATINE|Métal précieux plus rare que l'or|4
POLYMÈRE|Grande molécule faite de motifs répétés|6
POTASSIUM|Élément des bananes, de symbole K|5
PRESSION|Force par unité de surface|3
PROTÉINE|Molécule des muscles et des enzymes|4
PROTOZOAIRE|Être vivant unicellulaire à noyau|6
RADAR|Appareil de détection par ondes radio|3
RADIATION|Rayonnement émis par une source|4
RADIUM|Élément découvert par les Curie|5
RÉACTEUR|Moteur à réaction ou cœur d'une centrale|4
RÉACTION|Transformation chimique|3
RÉFRACTION|Déviation d'un rayon à la surface de l'eau|5
RÉSISTANCE|Opposition au passage du courant|4
RESSORT|Pièce élastique en spirale|3
ROTATION|Mouvement autour d'un axe|3
RUBIDIUM|Métal alcalin de numéro 37|6
SALINITÉ|Teneur en sel|5
SÉDIMENT|Dépôt de particules au fond de l'eau|5
SILICIUM|Élément des puces électroniques|4
SODIUM|Élément du sel de cuisine|4
SOLVANT|Liquide qui dissout|4
SPECTRE|Décomposition de la lumière en couleurs|4
SPHÈRE|Solide rond comme un ballon|3
SUBLIMATION|Passage direct de l'état solide au gaz|6
SYNTHÈSE|Fabrication d'un composé à partir d'éléments|4
TANGENTE|Droite qui effleure une courbe|4
TENSION|Différence de potentiel entre deux points|3
THERMOMÈTRE|Il mesure la température|2
TITANE|Métal léger et solide des prothèses|4
TRANSISTOR|Composant électronique de base|4
TURBINE|Roue entraînée par un fluide|4
URANIUM|Métal fissile des centrales|3
VACCIN|Il stimule les défenses immunitaires|2
VAPEUR|Eau à l'état gazeux|2
VISCOSITÉ|Résistance d'un fluide à l'écoulement|5
VITAMINE|Substance indispensable en petite quantité|3
VOLT|Unité de tension électrique|3
VOLUME|Espace occupé par un corps|3
WATT|Unité de puissance|3
ZINC|Métal des toits parisiens|4
ZOOLOGIE|Science des animaux|4
ABSCISSE|Coordonnée horizontale|5
ADDITION|Opération qui réunit des quantités|1
CALCUL|Opération sur les nombres|2
COEFFICIENT|Nombre multipliant une variable|5
CUBE|Solide à six faces carrées|2
DÉCIMAL|Qui s'écrit avec une virgule|3
DIAGONALE|Droite reliant deux sommets non consécutifs|3
DIAMÈTRE|Corde qui passe par le centre du cercle|3
DIVISION|Opération de partage|2
ENTIER|Nombre sans virgule|2
ÉQUERRE|Instrument à angle droit|3
FRACTION|Quotient de deux nombres écrit en deux étages|2
FONCTION|Relation qui associe à chaque x un seul y|4
GRAPHIQUE|Représentation visuelle de données|2
INTÉGRALE|Aire sous une courbe|5
LOSANGE|Quadrilatère aux quatre côtés égaux|3
MATRICE|Tableau de nombres en lignes et colonnes|5
MÉDIANE|Valeur qui partage une série en deux|5
MOYENNE|Somme divisée par le nombre de termes|2
MULTIPLE|Produit d'un nombre par un entier|3
ORDONNÉE|Coordonnée verticale|5
PÉRIMÈTRE|Longueur du contour d'une figure|3
PREMIER|Se dit d'un nombre divisible seulement par 1 et lui-même|3
PROBABILITÉ|Chance qu'un évènement se produise|4
PYTHAGORE|Savant du carré de l'hypoténuse|5
RAPPORT|Quotient de deux grandeurs|3
RAYON|Distance du centre au bord du cercle|2
RECTANGLE|Quadrilatère à quatre angles droits|2
SÉRIE|Suite de termes ou de données|3
STATISTIQUE|Science du recueil et de l'analyse de données|4
SYMÉTRIE|Correspondance des deux côtés d'un axe|3
TRAPÈZE|Quadrilatère à deux côtés parallèles|4
TRIANGLE|Polygone à trois côtés|1
VARIABLE|Quantité qui peut changer|3
VECTEUR|Segment orienté|4
ALTIMÈTRE|Instrument qui mesure l'altitude|5
ASCENSEUR|Cabine qui monte et descend|1
BOUSSOLE|Aiguille qui montre le nord|2
CARBURANT|Combustible des moteurs|3
CATAPULTE|Machine de guerre qui lance des projectiles|3
CENTRALE|Usine produisant de l'électricité|3
CHARBON|Roche noire combustible|2
COMBUSTIBLE|Matière qui brûle pour produire de l'énergie|4
COMPTEUR|Appareil qui mesure une consommation|3
CRAMPON|Pointe fixée sous une semelle|4
DÉMOLITION|Destruction d'un bâtiment|4
ÉCLUSE|Dispositif pour faire passer un bateau entre deux niveaux d'eau|4
ÉOLIENNE|Moulin moderne qui produit du courant|2
ÉTINCELLE|Petite particule incandescente|3
FORGE|Atelier où l'on travaille le métal chaud|3
GÉNÉRATEUR|Appareil qui produit de l'électricité|4
GOUDRON|Substance noire collante des routes|3
GRUE|Machine de levage de chantier|2
HÉLICE|Pales qui propulsent un bateau ou un avion|3
INGÉNIERIE|Conception de systèmes techniques|4
MÉTALLURGIE|Industrie du travail des métaux|5
MOULIN|Machine à moudre, à vent ou à eau|2
NAVETTE|Véhicule faisant la liaison entre deux lieux|3
OLÉODUC|Canalisation pour le pétrole|6
PÉTROLE|Or noir|2
PLATEFORME|Surface plane surélevée|3
PONTON|Plancher flottant d'accostage|5
POULIE|Roue à gorge pour lever des charges|3
PROTOTYPE|Premier exemplaire d'un modèle|4
RAFFINERIE|Usine de traitement du pétrole|4
RÉSERVOIR|Cuve qui contient un liquide|2
ROULEMENT|Pièce à billes qui facilite la rotation|5
SOUDURE|Assemblage de métaux par fusion|4
TÉLÉGRAPHE|Appareil de transmission de messages codés|4
TRACTEUR|Engin agricole puissant|2
VANNE|Robinet de grande taille ou plaisanterie|4
VENTILATEUR|Appareil qui brasse l'air|2`,
    // Médecine, droit, musique, langue, technique (218)
    tec: `ABDOMEN|Partie du corps entre le thorax et le bassin|3
ADRÉNALINE|Hormone de l'urgence|4
ALLERGIE|Réaction excessive à une substance|2
ANESTHÉSIE|Perte provisoire de la sensibilité|4
ANGINE|Inflammation de la gorge|2
ARTÈRE|Vaisseau qui part du cœur|3
ARTHROSE|Usure des articulations|5
ASTHME|Maladie qui coupe le souffle|3
CARDIOLOGUE|Médecin du cœur|4
CHIRURGIE|Soin par opération|3
CHOLESTÉROL|Graisse du sang à surveiller|3
CLAVICULE|Os de l'épaule|4
COCCYX|Petit os au bas de la colonne|6
COLONNE|Axe osseux du dos, ou pilier|2
CORNÉE|Membrane transparente de l'œil|5
CRÂNE|Boîte osseuse de la tête|2
DIABÈTE|Maladie du sucre dans le sang|3
DIAGNOSTIC|Identification d'une maladie|3
DIGESTION|Transformation des aliments|3
DOSAGE|Quantité d'un médicament|3
ÉPIDERME|Couche superficielle de la peau|5
ÉPIDÉMIE|Maladie qui se propage vite|3
FÉMUR|Os de la cuisse|4
FRACTURE|Os cassé|2
GLANDE|Organe qui sécrète|3
GLYCÉMIE|Taux de sucre dans le sang|5
GREFFE|Transplantation d'un organe ou d'un tissu|4
HÉPATITE|Inflammation du foie|5
HUMÉRUS|Os du bras|5
INFARCTUS|Mort d'une zone du cœur|5
INTESTIN|Tube digestif après l'estomac|3
LARYNX|Organe de la voix|5
LIGAMENT|Cordon qui relie les os|5
MÂCHOIRE|Os qui porte les dents|3
MÉNISQUE|Cartilage du genou|6
MIGRAINE|Violent mal de tête|2
MOELLE|Tissu au centre des os|4
MUQUEUSE|Membrane humide interne|6
OMOPLATE|Os plat de l'épaule|5
ORDONNANCE|Papier du médecin|2
PANCRÉAS|Glande de l'insuline|5
PÉDIATRE|Médecin d'enfants|4
PÉRONÉ|Os fin de la jambe|6
PLAQUETTE|Cellule du sang qui coagule|5
PNEUMONIE|Infection des poumons|4
PRONOSTIC|Prévision de l'évolution d'une maladie|5
PROTHÈSE|Remplacement d'un membre|4
RÉÉDUCATION|Soins pour retrouver l'usage d'un membre|4
RÉTINE|Fond de l'œil|4
ROTULE|Os du genou|4
SCOLIOSE|Déviation de la colonne|6
SÉRUM|Liquide de perfusion|4
STÉTHOSCOPE|Instrument du médecin pour écouter le cœur|5
SUTURE|Couture d'une plaie|5
SYMPTÔME|Signe d'une maladie|3
TENDON|Cordon qui attache le muscle à l'os|4
THORAX|Cage thoracique|4
TIBIA|Os de la jambe|3
TRACHÉE|Conduit de l'air de la gorge|5
URGENCES|Service hospitalier qui ne dort pas|2
VERTÈBRE|Os de l'épine dorsale|4
ABONNEMENT|Contrat de durée pour un service|3
ARBITRAGE|Règlement par un tiers|5
BILAN|Document comptable annuel|3
BOURSE|Marché des actions|2
BUDGET|Prévision de dépenses|2
CAPITAL|Somme investie|3
CHÔMAGE|Absence d'emploi|2
COTISATION|Somme versée régulièrement|4
CRÉANCE|Somme due à quelqu'un|5
DÉFICIT|Excès des dépenses|3
DIVIDENDE|Part des bénéfices d'une société|5
DOUANE|Contrôle aux frontières|2
ÉCHÉANCE|Date limite de paiement|4
ÉPARGNE|Argent mis de côté|2
FAILLITE|Cessation de paiement|4
FISCALITÉ|Système des impôts|4
FRANCHISE|Part restant à votre charge, ou sincérité|4
HYPOTHÈQUE|Garantie sur un bien immobilier|5
INFLATION|Hausse générale des prix|3
LOYER|Prix d'une location|2
MONNAIE|Ce qu'on rend après paiement|1
OBLIGATION|Titre de dette, ou devoir|3
PATRIMOINE|Biens d'une personne|4
PÉNURIE|Manque de produits|4
PLUS-VALUE|Gain à la revente|5
RÉCESSION|Recul de l'activité économique|5
SALAIRE|Paie du travail|1
SUBVENTION|Aide financière publique|5
TARIF|Prix fixé d'un service|2
TAXE|Impôt sur un achat|2
ABROGER|Annuler une loi|6
ASSIGNATION|Convocation à comparaître|6
AUDIENCE|Séance d'un tribunal|3
BARREAU|Ordre des avocats|5
CASSATION|Plus haute cour de recours en France|5
CAUTION|Garantie donnée pour autrui|4
CLAUSE|Disposition d'un contrat|4
CONTRAT|Accord écrit|1
DÉLIT|Infraction jugée en correctionnelle|3
DIFFAMATION|Atteinte à l'honneur par la parole|5
ÉDIT|Décret d'un roi|5
HUISSIER|Officier ministériel de justice|5
JURÉ|Citoyen siégeant aux assises|3
JURIDICTION|Pouvoir de juger|5
LÉGISLATEUR|Celui qui fait les lois|5
LITIGE|Conflit porté en justice|4
MAGISTRAT|Juge ou procureur|4
NOTAIRE|Officier des actes de vente|3
PLAIDOIRIE|Discours de l'avocat|5
PROCÈS|Débat devant un tribunal|2
PROCUREUR|Il requiert contre l'accusé|4
SENTENCE|Décision d'un juge|3
TÉMOIN|Il dépose à la barre|2
TESTAMENT|Dernières volontés écrites|3
VERDICT|Décision d'un jury|3
ADAGIO|Mouvement lent en musique|5
ALTO|Voix ou violon intermédiaire|3
ARPÈGE|Accord joué note par note|5
BASSON|Instrument à anche double|4
CANTATE|Œuvre vocale de Bach|5
CLARINETTE|Instrument à anche simple|3
CLAVECIN|Ancêtre du piano à cordes pincées|4
CONCERTO|Œuvre pour soliste et orchestre|4
CONTREBASSE|Plus grand instrument à cordes de l'orchestre|4
CRESCENDO|Intensité qui augmente peu à peu|4
CYMBALES|Disques de métal frappés|3
DIAPASON|Instrument qui donne le la|5
ÉTUDE|Pièce pour travailler la technique|3
FANFARE|Orchestre de cuivres|3
FUGUE|Composition à voix qui se répondent|5
HARMONICA|Petit instrument à anches qu'on souffle|3
HARPE|Instrument à cordes pincées de l'ange|3
HAUTBOIS|Instrument à anche double aigu|4
LUTH|Ancien instrument à caisse en poire|5
MANDOLINE|Instrument à cordes napolitain|4
MÉTRONOME|Il bat la mesure|5
NOCTURNE|Pièce de Chopin|5
OCTAVE|Intervalle de huit notes|4
ORATORIO|Œuvre religieuse pour chœur et orchestre|6
ORCHESTRE|Ensemble de musiciens|2
ORGUE|Instrument d'église à tuyaux|3
PARTITION|Texte écrit de la musique|3
PICCOLO|Petite flûte|6
PIZZICATO|Jeu en pinçant les cordes|6
POLKA|Danse vive d'Europe centrale|5
PRÉLUDE|Pièce d'introduction|4
REQUIEM|Messe des morts|5
RONDO|Forme à refrain musical|6
SAXOPHONE|Instrument de jazz à anche|3
SOLFÈGE|Étude de la lecture musicale|4
SONATE|Pièce en plusieurs mouvements|4
SOPRANO|Voix aiguë de femme|3
SYMPHONIE|Œuvre pour orchestre en mouvements|3
TAMBOURIN|Percussion à cymbalettes tenue à la main|5
TIMBALE|Percussion à peau, ou petit moule|4
TROMBONE|Cuivre à coulisse|3
UKULÉLÉ|Petite guitare hawaïenne|5
VALSE|Danse à trois temps|3
VIOLONCELLE|Grand instrument à archet tenu entre les genoux|3
XYLOPHONE|Instrument à lames de bois|4
ADJECTIF|Mot qui qualifie un nom|2
ADVERBE|Mot invariable qui précise un verbe|3
APOSTROPHE|Signe qui marque l'élision|4
CONJUGAISON|Variation des formes d'un verbe|3
CONJONCTION|Mot qui relie deux propositions|4
CONSONNE|Lettre qui n'est pas une voyelle|2
DÉTERMINANT|Mot qui précède le nom|5
DIPHTONGUE|Voyelle qui change de timbre dans une syllabe|6
ÉTYMOLOGIE|Origine d'un mot|5
FÉMININ|Genre d'un mot comme « table »|2
GRAMMAIRE|Règles d'une langue|2
INFINITIF|Mode du verbe non conjugué|4
ONOMATOPÉE|Mot qui imite un bruit|5
ORTHOGRAPHE|Écriture correcte des mots|3
PARTICIPE|Forme verbale en -é, -i ou -ant|5
PLURIEL|Nombre qui désigne plusieurs|2
PONCTUATION|Virgules et points|3
PRÉFIXE|Élément placé avant un radical|4
PRONOM|Mot qui remplace un nom|3
SUFFIXE|Élément placé après un radical|4
SYLLABE|Groupe de sons prononcés d'une seule émission|3
VOYELLE|A, E, I, O, U ou Y|2
COURRIEL|E-mail en bon français|3
CURSEUR|Petite flèche à l'écran|3
FICHIER|Document informatique|2
NAVIGATEUR|Logiciel pour parcourir le web|3
RÉSEAU|Ensemble de machines reliées|2
TÉLÉCHARGER|Copier un fichier depuis le web|3
IMPRIMANTE|Elle sort les pages sur papier|2
ABORDAGE|Attaque d'un navire contre un autre|5
AMARRE|Cordage qui retient un bateau|4
ANCRE|Elle retient le navire au fond|2
BABORD|Côté gauche du navire|3
BASTINGAGE|Garde-corps du pont d'un navire|6
CALE|Fond d'un bateau|4
CAP|Pointe de terre avancée dans la mer|2
CARÈNE|Partie immergée de la coque|5
CABESTAN|Treuil à axe vertical|6
DÉRIVE|Mouvement involontaire d'un navire|4
ÉQUIPAGE|Personnel d'un navire|3
ESCALE|Arrêt d'un navire dans un port|3
FLOTTILLE|Petit groupe de bateaux|5
GOUVERNAIL|Dispositif pour diriger le bateau|4
HUBLOT|Petite fenêtre ronde d'un navire|3
MOUSSAILLON|Jeune matelot|5
NAUFRAGE|Perte d'un navire|3
PROUE|Avant du navire|3
RADE|Vaste bassin ouvert près du rivage|5
SILLAGE|Trace d'un bateau sur l'eau|5
TANGAGE|Mouvement d'avant en arrière du navire|5
TRIBORD|Côté droit du navire|4
COSINUS|Fonction trigonométrique|5
HEXAGONE|Polygone à six côtés|3
HYPOTÉNUSE|Plus grand côté d'un triangle rectangle|5
OCTOGONE|Polygone à huit côtés|4
PARABOLE|Courbe du jet d'eau, ou récit imagé|5
SINUS|Fonction trigonométrique, ou cavité du crâne|5`,
    // Histoire et institutions (133)
    his: `ABOLITION|Suppression officielle d'une loi ou de l'esclavage|4
ALLIANCE|Accord entre États ou anneau de mariage|3
AMBASSADE|Représentation officielle d'un pays à l'étranger|3
AMBASSADEUR|Représentant diplomatique d'un État|4
ANARCHIE|Absence de pouvoir organisé|4
ANTIQUITÉ|Période de la Grèce et de Rome|3
ARMISTICE|Cessation des combats avant la paix|4
ARMURE|Protection métallique du chevalier|2
ASSEMBLÉE|Réunion de députés ou de personnes|3
BLOCUS|Encerclement pour empêcher les approvisionnements|5
BOURGEOIS|Habitant aisé de la ville|4
BOURGEOISIE|Classe sociale des commerçants et patrons|5
CAPITALISME|Système fondé sur la propriété privée des moyens de production|5
CARAVELLE|Navire des grands explorateurs|4
CHAMBELLAN|Officier de la chambre du roi|6
CHANCELIER|Haut dignitaire ou chef du gouvernement allemand|5
CHARTE|Texte fondamental ou règlement|3
CITOYEN|Membre d'une cité avec des droits civiques|3
CITOYENNETÉ|Statut de membre d'une communauté politique|5
COLONIE|Territoire dépendant d'une métropole|3
COMMUNE|Plus petite division administrative|2
CONCORDAT|Accord entre un État et le Saint-Siège|6
CONGRÈS|Grande réunion ou assemblée parlementaire|4
CONQUÊTE|Prise par les armes|3
CONSEIL|Avis ou assemblée consultative|2
CONSUL|Magistrat romain ou diplomate|4
COURONNE|Coiffe royale|2
COUTUME|Usage ancien devenu règle|4
CROISÉ|Combattant de la guerre sainte du Moyen Âge|4
DÉCRET|Décision du pouvoir exécutif|4
DÉPUTÉ|Élu de l'Assemblée nationale|2
DESPOTE|Souverain absolu et arbitraire|5
DICTATEUR|Dirigeant aux pleins pouvoirs|4
DICTATURE|Régime sans contre-pouvoir|3
DIPLOMATE|Négociateur entre les États|4
DROIT|Ensemble des règles juridiques|2
DUCHÉ|Terre d'un duc|4
ÉCHEVIN|Magistrat municipal de l'Ancien Régime|6
ÉLECTION|Choix par le vote|2
EMPEREUR|Souverain d'un empire|2
ÉMIGRATION|Départ vers un autre pays|4
ÉMIR|Prince ou chef arabe|5
ESCLAVAGE|Servitude de l'être humain réduit en marchandise|3
ÉTENDARD|Drapeau de guerre|4
ÉTAT|Territoire organisé et gouverné|2
EXIL|Éloignement forcé de sa patrie|3
FIEF|Terre concédée par un seigneur à un vassal|5
FRONTIÈRE|Ligne qui sépare deux pays|2
GALÈRE|Navire à rames ou situation pénible|3
GAULOIS|Habitant de la Gaule|2
GRÈVE|Arrêt de travail collectif|2
GUILDE|Association médiévale de marchands|5
GUILLOTINE|Instrument de la Terreur|3
HÉRALDIQUE|Relatif aux blasons|6
HÉRÉSIE|Doctrine condamnée par l'Église|5
HÉRITIER|Personne qui reçoit un héritage|3
HOPLITE|Fantassin de la Grèce antique|6
IMPÔT|Prélèvement de l'État|2
INQUISITION|Tribunal ecclésiastique du Moyen Âge|5
JACOBIN|Révolutionnaire du club de Robespierre|5
LÉGION|Unité de l'armée romaine|4
LIGUE|Union de forces pour un but commun|4
MANDAT|Durée d'une fonction élective|3
MARÉCHAL|Plus haut grade militaire français|4
MARTYR|Personne morte pour sa foi|4
MÉDIÉVAL|Qui date du Moyen Âge|3
MERCENAIRE|Soldat payé pour combattre|4
MIGRATION|Déplacement d'une population|3
MILICE|Troupe armée non régulière|4
MINISTRE|Membre du gouvernement|2
MUTINERIE|Révolte d'équipage|5
NOBLESSE|Classe sociale de naissance privilégiée|3
OCCUPATION|Présence d'une armée étrangère sur un territoire|4
OLIGARCHIE|Pouvoir d'un petit groupe|6
PALAIS|Somptueuse demeure royale|2
PARLEMENT|Assemblée qui vote les lois|3
PATRICIEN|Aristocrate de la Rome antique|5
PLÉBÉIEN|Homme du peuple à Rome|6
PLÉBISCITE|Vote direct sur une question de confiance|6
PONTIFE|Grand prêtre|5
PRÉFET|Représentant de l'État dans le département|3
PRISONNIER|Personne privée de liberté|2
PROPAGANDE|Diffusion d'idées pour influencer l'opinion|4
RÉBELLE|Qui se révolte contre l'autorité|3
RÉFORME|Changement profond d'une institution|3
RÉGENT|Dirigeant en l'absence du roi|5
RÉGIME|Forme de gouvernement|3
RÉGIMENT|Unité militaire|4
RELIQUE|Objet conservé d'un saint|5
RÉPUBLICAIN|Partisan de la république|4
RÉSISTANT|Combattant de l'ombre contre l'occupant|3
SCEPTRE|Bâton de commandement du roi|4
SÉNAT|Assemblée haute|3
SÉNATEUR|Membre de la chambre haute|3
SEIGNEUR|Maître d'un fief|3
SIÈGE|Encerclement d'une ville par une armée|3
SOCIALISME|Doctrine de la propriété collective|4
SOUVERAIN|Chef suprême d'un État|3
SUFFRAGE|Vote ou voix exprimée|4
SULTAN|Souverain musulman|4
SUZERAIN|Seigneur dont dépendent des vassaux|6
TERREUR|Période sanglante de la Révolution|3
TRAITÉ|Accord entre États|3
TRIBUNAL|Lieu où l'on juge|2
TRIBUT|Somme versée au vainqueur|5
TRIUMVIRAT|Gouvernement de trois hommes à Rome|6
TROUBADOUR|Poète-chanteur médiéval|5
VASSAL|Homme lié à un seigneur par serment|5
VERSAILLES|Château du Roi-Soleil|3
VOTE|Expression d'un choix par scrutin|1
ANNEXION|Rattachement d'un territoire par la force|5
APARTHEID|Régime de ségrégation sud-africain|5
BASTILLE|Prison parisienne prise en 1789|3
BOLCHEVIK|Révolutionnaire russe de 1917|6
CROMWELL|Dirigeant de la République anglaise au XVIIe siècle|6
DREYFUS|Capitaine de l'Affaire|5
FRONDE|Révolte contre Mazarin|6
GUTENBERG|Inventeur de l'imprimerie à caractères mobiles|4
JEANNE|Pucelle d'Orléans|3
LOUIS|Prénom de seize rois de France|2
MAZARIN|Ministre de Louis XIV|6
ROBESPIERRE|Figure de la Terreur|5
SPARTE|Cité grecque guerrière|3
TROIE|Ville du cheval de bois|3
VERDUN|Bataille de 1916|4
WATERLOO|Dernière bataille de Napoléon|3
CARTHAGE|Cité de Hannibal|4
HANNIBAL|Général carthaginois traversant les Alpes avec des éléphants|4
PÉRICLÈS|Homme d'État athénien du Ve siècle av. J.-C.|6
ALEXANDRE|Roi de Macédoine surnommé le Grand|3
ATHÈNES|Cité grecque de Périclès|3
BYZANCE|Ancienne Constantinople|5
GAULE|Pays de Vercingétorix|2`,
    // Géographie (219)
    geo: `ABIDJAN|Grande ville ivoirienne|4
ACCRA|Capitale du Ghana|5
ADDIS-ABEBA|Capitale de l'Éthiopie|5
ALGER|Capitale dont la Casbah est le quartier historique|3
AMMAN|Capitale de la Jordanie|5
ANKARA|Capitale turque|4
ANVERS|Grand port belge|4
BAGDAD|Capitale irakienne|3
BAKOU|Capitale de l'Azerbaïdjan|6
BANGKOK|Capitale thaïlandaise|3
BELGRADE|Capitale serbe|4
BERNE|Capitale suisse|3
BEYROUTH|Capitale libanaise|4
BOGOTA|Capitale colombienne|4
BRUGES|Ville flamande aux canaux|4
BRUXELLES|Capitale belge|2
BUDAPEST|Capitale hongroise|3
CARACAS|Capitale vénézuélienne|5
CARDIFF|Capitale du pays de Galles|5
CASABLANCA|Grande ville marocaine|3
COLOGNE|Ville allemande à la cathédrale gothique|4
COPENHAGUE|Capitale danoise|4
DAKAR|Capitale sénégalaise|3
DAMAS|Capitale syrienne|4
DUBLIN|Capitale irlandaise|3
EDIMBOURG|Capitale écossaise|4
FLORENCE|Ville toscane des Médicis|3
FRANCFORT|Ville allemande de la banque centrale européenne|4
GENÈVE|Ville suisse du Léman|2
GÊNES|Port italien de Ligurie|4
GLASGOW|Grande ville d'Écosse|5
HANOÏ|Capitale vietnamienne|4
HAVANE|Capitale cubaine|3
HELSINKI|Capitale finlandaise|4
ISTANBUL|Ancienne Constantinople|3
JAKARTA|Capitale indonésienne|5
JÉRUSALEM|Ville sainte de trois religions|3
KABOUL|Capitale afghane|5
KIEV|Capitale ukrainienne|3
LAGOS|Plus grande ville du Nigeria|5
LIMA|Capitale péruvienne|3
LISBONNE|Capitale portugaise|2
LIVERPOOL|Port anglais des Beatles|3
LONDRES|Capitale britannique|1
LUXEMBOURG|Petit grand-duché|3
MADRID|Capitale espagnole|1
MANILLE|Capitale philippine|4
MILAN|Capitale italienne de la mode|2
MONTRÉAL|Grande ville francophone du Québec|3
MOSCOU|Capitale russe|2
MUNICH|Ville bavaroise de la bière|3
NAIROBI|Capitale kényane|5
NAPLES|Ville italienne au pied du Vésuve|3
NICOSIE|Capitale chypriote|6
OSLO|Capitale norvégienne|2
OTTAWA|Capitale canadienne|3
PÉKIN|Capitale chinoise|2
PRAGUE|Capitale tchèque|2
QUITO|Capitale équatorienne|5
RABAT|Capitale marocaine|3
REYKJAVIK|Capitale islandaise|5
RIGA|Capitale lettone|5
SANTIAGO|Capitale chilienne|4
SÉOUL|Capitale sud-coréenne|3
SOFIA|Capitale bulgare|5
STOCKHOLM|Capitale suédoise|3
SYDNEY|Grande ville australienne à l'opéra célèbre|3
TÉHÉRAN|Capitale iranienne|4
TOKYO|Capitale japonaise|1
TUNIS|Capitale du pays de Carthage|3
TURIN|Ville piémontaise de la Fiat|4
VARSOVIE|Capitale polonaise|3
VENISE|Cité des doges|2
VIENNE|Capitale autrichienne|2
VILNIUS|Capitale lituanienne|6
ZAGREB|Capitale croate|5
ZURICH|Plus grande ville de Suisse|3
AMIENS|Ville picarde à la grande cathédrale|3
ANGERS|Ville angevine|3
ANNECY|Ville au bord d'un lac alpin|3
AVIGNON|Ville du palais des Papes|2
BAYONNE|Ville basque connue pour son jambon|4
BESANÇON|Préfecture du Doubs|4
BIARRITZ|Station balnéaire basque|3
BREST|Grand port du Finistère|2
CAEN|Ville de Guillaume le Conquérant|3
CANNES|Ville du festival du film|1
CARCASSONNE|Cité médiévale de l'Aude|4
CHAMBÉRY|Ville de Savoie|4
CHARTRES|Ville de la cathédrale au labyrinthe|4
CLERMONT|Ville auvergnate, avec Ferrand|4
COLMAR|Ville alsacienne aux maisons à colombages|4
DIJON|Ville de la moutarde|2
DUNKERQUE|Port du Nord, souvenir de 1940|3
GRENOBLE|Capitale des Alpes|2
LIMOGES|Ville de la porcelaine|3
LORIENT|Port breton et son festival interceltique|4
METZ|Ville lorraine|3
MONTPELLIER|Grande ville de l'Hérault|3
MULHOUSE|Ville alsacienne de l'automobile|4
NANCY|Ville de la place Stanislas|3
NÎMES|Ville des Arènes et du pont du Gard|3
ORLÉANS|Ville de Jeanne d'Arc|3
PERPIGNAN|Ville catalane de France|4
POITIERS|Ville de la bataille de 732|4
REIMS|Ville du sacre des rois|3
ROUEN|Ville aux cent clochers|2
TOULON|Grand port militaire du Var|3
TOURS|Ville de la Loire, de Rabelais et des rillettes|3
TROYES|Ville de Champagne aux maisons à pans de bois|5
VICHY|Ville thermale de l'Allier|4
GARONNE|Fleuve de Toulouse|3
MEUSE|Fleuve de Verdun|4
MOSELLE|Rivière de Metz|4
DORDOGNE|Rivière et département du Périgord|3
CHARENTE|Fleuve de Cognac|5
SOMME|Fleuve picard|3
MARNE|Affluent de la Seine|3
OISE|Rivière de Compiègne|5
YONNE|Rivière de Bourgogne|5
ALLIER|Affluent de la Loire|5
LOT|Rivière de Cahors|4
TARN|Rivière d'Albi|4
RHIN|Fleuve de Strasbourg et Cologne|2
ELBE|Fleuve de Hambourg|4
UKRAINE|Pays dont la capitale est Kiev|3
NIL|Fleuve des pharaons|2
CONGO|Grand fleuve africain|3
NIGER|Fleuve d'Afrique de l'Ouest|4
ZAMBÈZE|Fleuve des chutes Victoria|5
MISSISSIPPI|Fleuve de la Nouvelle-Orléans|4
HUDSON|Fleuve de New York|5
YANGTSÉ|Fleuve bleu chinois|6
MÉKONG|Fleuve d'Asie du Sud-Est|5
GANGE|Fleuve sacré de l'Inde|3
INDUS|Fleuve du Pakistan|5
EUPHRATE|Fleuve de Mésopotamie (avec le Tigre)|5
JOURDAIN|Fleuve du baptême du Christ|5
VOSGES|Massif de l'Est de la France|3
JURA|Massif entre France et Suisse|3
CÉVENNES|Montagnes du sud du Massif central|4
HIMALAYA|Chaîne de l'Everest|3
OURAL|Chaîne séparant l'Europe de l'Asie|5
CAUCASE|Chaîne entre mer Noire et Caspienne|5
ETNA|Volcan sicilien|3
VÉSUVE|Volcan de Pompéi|3
STROMBOLI|Volcan des îles Éoliennes|6
FUJI|Volcan sacré du Japon|4
MATTERHORN|Mont Cervin en allemand|6
GOBI|Désert de Mongolie|5
KALAHARI|Désert d'Afrique australe|5
NAMIB|Désert côtier d'Afrique australe aux dunes rouges|6
ATACAMA|Désert chilien très aride|6
SIBÉRIE|Vaste région froide de la Russie|3
PATAGONIE|Région du bout de l'Amérique du Sud|4
LAPONIE|Région du Père Noël, au nord|3
TOSCANE|Région italienne de Florence|3
SICILE|Grande île italienne|3
SARDAIGNE|Île italienne au sud de la Corse|4
CRÈTE|Île du Minotaure|3
CHYPRE|Île de la Méditerranée orientale|4
MALTE|Petit État insulaire de la Méditerranée|3
MAJORQUE|Plus grande île des Baléares|4
IBIZA|Île festive des Baléares|3
GROENLAND|Plus grande île du monde|3
JAMAÏQUE|Île de Bob Marley|4
HAÏTI|Pays de l'île d'Hispaniola, avec la République dominicaine|4
MARTINIQUE|Île antillaise française|3
GUADELOUPE|Archipel antillais français|3
RÉUNION|Île française de l'océan Indien|3
MAURICE|Île de l'océan Indien, ancien repaire du dodo|4
TAHITI|Île de Polynésie française|3
HAWAÏ|Archipel du Pacifique, dont Honolulu|3
BORNÉO|Grande île d'Asie du Sud-Est|5
SUMATRA|Île indonésienne|5
JAVA|Île indonésienne de Jakarta|4
BALI|Île indonésienne touristique|3
CEYLAN|Ancien nom du Sri Lanka|5
TERRE-NEUVE|Île canadienne de l'Atlantique|5
FINLANDE|Pays des mille lacs|3
DANEMARK|Pays de Copenhague|2
ROUMANIE|Pays de Bucarest|3
BULGARIE|Pays de Sofia|4
CORÉE|Péninsule divisée en deux États|2
THAÏLANDE|Ancien Siam|2
VIETNAM|Pays d'Hanoï|3
CAMBODGE|Pays d'Angkor|3
BIRMANIE|Pays asiatique aussi nommé Myanmar|4
NÉPAL|Pays de l'Himalaya, de Katmandou|3
MONGOLIE|Pays de Gengis Khan|4
IRAN|Ancienne Perse|2
IRAK|Pays de Bagdad|2
SYRIE|Pays de Damas|2
LIBAN|Pays du Cèdre|2
ISRAËL|État de Tel-Aviv|2
JORDANIE|Pays de Pétra|4
LIBYE|Pays de Tripoli|4
MALI|Pays de Tombouctou|3
NIGERIA|Pays le plus peuplé d'Afrique|3
GHANA|Pays d'Accra|4
KENYA|Pays de Nairobi|3
ÉTHIOPIE|Pays d'Addis-Abeba|4
TANZANIE|Pays du Kilimandjaro|4
OUGANDA|Pays d'Afrique orientale, de Kampala|5
ANGOLA|Pays de Luanda|5
NAMIBIE|Pays africain aux dunes rouges|5
BOTSWANA|Pays du delta de l'Okavango|6
ZIMBABWE|Pays des chutes Victoria, avec la Zambie|5
MOZAMBIQUE|Pays de Maputo|5
MEXIQUE|Pays des Aztèques et des Mayas|2
ARGENTINE|Pays du tango|2
CHILI|Pays étroit et long des Andes|3
PÉROU|Pays du Machu Picchu|3
BOLIVIE|Pays de La Paz|4
URUGUAY|Pays de Montevideo|5
PARAGUAY|Pays d'Asunción|5
VÉNÉZUELA|Pays de Caracas|4
COLOMBIE|Pays de Bogota|3
CUBA|Île de La Havane|1`,
    // Lettres et arts (167)
    lit: `THÉÂTRE|Art de la scène et lieu où l'on joue|1
TRAGÉDIE|Pièce au dénouement funeste|2
ACTRICE|Elle joue un rôle|1
COULISSES|Envers du décor, côté loges|3
SOUFFLEUR|Il rappelle leur texte aux comédiens|4
RÉPLIQUE|Réponse d'un personnage|3
MONOLOGUE|Discours d'un personnage seul|3
DIALOGUE|Échange de paroles entre personnages|2
PROLOGUE|Texte d'ouverture d'une œuvre|4
ÉPILOGUE|Conclusion d'une œuvre|4
CHAPITRE|Division d'un livre|2
INTRIGUE|Enchaînement des faits d'un récit|3
PERSONNAGE|Être imaginaire d'une histoire|2
HÉROÏNE|Protagoniste féminine|2
NARRATEUR|Celui qui raconte l'histoire|3
ÉCRIVAIN|Homme de lettres|2
ÉDITEUR|Il publie les livres|2
LIBRAIRE|Il vend des livres|2
ÉNÉIDE|Épopée latine de Virgile|5
STROPHE|Groupe de vers dans un poème|3
OCTOSYLLABE|Vers de huit syllabes|6
HÉMISTICHE|Moitié d'un alexandrin|6
RIME|Retour du même son en fin de vers|2
BALLADE|Poème à forme fixe, ou chanson narrative|3
CALLIGRAMME|Poème dont les lettres dessinent un objet|6
ACROSTICHE|Poème dont les initiales forment un mot|6
PASTICHE|Imitation du style d'un auteur|5
PARODIE|Imitation satirique|3
SATIRE|Œuvre qui se moque des vices|3
PAMPHLET|Court écrit polémique|5
ESSAI|Ouvrage de réflexion personnelle|2
BIOGRAPHIE|Récit de la vie d'une personne|3
MÉMOIRES|Souvenirs écrits d'une vie|3
JOURNAL|Écrit tenu chaque soir, ou quotidien de presse|1
ROMANCIER|Auteur de longs récits en prose|3
NOUVELLE|Récit court|2
FEUILLETON|Roman publié par épisodes|4
ANTHOLOGIE|Recueil de textes choisis|5
ALMANACH|Calendrier avec renseignements divers|5
LEXIQUE|Petit dictionnaire spécialisé|4
GLOSSAIRE|Liste de termes expliqués en fin d'ouvrage|4
THÉSAURUS|Dictionnaire de synonymes|6
ÉPIGRAPHE|Citation placée en tête d'un livre|6
PRÉFACE|Texte d'introduction d'un livre|3
POSTFACE|Texte placé à la fin d'un livre|5
MANUSCRIT|Texte écrit à la main|4
PARCHEMIN|Peau préparée pour écrire|4
PAPYRUS|Support d'écriture égyptien|4
ENCRE|Liquide du stylo-plume|1
PLUME|Elle écrit à l'encre|2
CALAME|Roseau taillé pour écrire|6
CORNEILLE|Auteur du Cid|3
ZOLA|Auteur de Germinal|3
STENDHAL|Auteur du Rouge et le Noir|4
SARTRE|Auteur de La Nausée|4
DIDEROT|Maître d'œuvre de l'Encyclopédie|5
RABELAIS|Créateur de Gargantua|5
MONTAIGNE|Auteur des Essais|5
LAFONTAINE|Fabuliste du Corbeau et du Renard|4
VERLAINE|Poète des Fêtes galantes|5
BAUDELAIRE|Poète des Fleurs du mal|4
MALLARMÉ|Poète de L'Après-midi d'un faune|6
APOLLINAIRE|Poète d'Alcools|5
PRÉVERT|Poète de Paroles|4
LAMARTINE|Poète des Méditations|5
MUSSET|Auteur de Lorenzaccio|5
VIGNY|Poète de La Mort du loup|6
NERVAL|Poète des Chimères|6
DUMAS|Auteur des Trois Mousquetaires|2
VERNE|Auteur de Vingt mille lieues sous les mers|2
MAUPASSANT|Auteur de Bel-Ami|4
SAND|Romancière, amie de Chopin|4
COLETTE|Romancière de Chéri|5
GIONO|Auteur de Regain|6
GIDE|Auteur des Faux-monnayeurs|5
SHAKESPEARE|Auteur d'Hamlet|3
DICKENS|Auteur d'Oliver Twist|4
TOLSTOÏ|Auteur de Guerre et Paix|4
CERVANTÈS|Créateur de Don Quichotte|5
DANTE|Auteur de la Divine Comédie|3
OVIDE|Poète latin des Métamorphoses|5
VIRGILE|Poète latin de l'Énéide|5
HORACE|Poète latin de l'Art poétique, ou héros de Corneille|5
SOPHOCLE|Tragique grec auteur d'Antigone|6
ESCHYLE|Tragique grec auteur des Perses|6
EURIPIDE|Tragique grec auteur de Médée|6
ARISTOPHANE|Comique grec des Grenouilles|6
KAFKA|Auteur du Procès|4
ORWELL|Auteur de 1984|4
HEMINGWAY|Auteur du Vieil Homme et la Mer|5
TWAIN|Père de Tom Sawyer|4
POE|Auteur de la Chute de la maison Usher|4
TINTIN|Reporter à la houppe|1
ASTÉRIX|Gaulois à moustaches|1
OBÉLIX|Livreur de menhirs|1
IDÉFIX|Petit chien d'un Gaulois|2
SPIROU|Groom en bande dessinée|3
LUCKY LUKE|Cow-boy qui tire plus vite que son ombre|2
GASTON|Gaffeur de bande dessinée|3
MAFALDA|Fillette contestataire de Quino|5
ROMANESQUE|Digne d'une histoire à rebondissements|4
LITTÉRAIRE|Relatif aux lettres|3
LYRIQUE|Qui exprime des sentiments personnels|4
ÉPIQUE|Relatif à l'épopée|4
DRAMATURGE|Auteur de pièces de théâtre|4
SCÉNARISTE|Il écrit des scénarios|4
SCÉNARIO|Trame d'un film|2
RÉALISATEUR|Il dirige un film|3
CLAP|Planche qui annonce le début d'une prise|3
FIGURANT|Acteur sans texte|4
VEDETTE|Artiste très connue|2
GÉNÉRIQUE|Liste des participants d'un film|3
TRAILER|Bande-annonce, en anglais|3
DESSIN ANIMÉ|Film de personnages dessinés|2
SCULPTEUR|Artiste qui taille le marbre|3
SCULPTURE|Œuvre en trois dimensions|2
BUSTE|Sculpture de la tête et des épaules|3
MARBRE|Roche polie des statues|2
TOILE|Support du peintre|1
CHEVALET|Il soutient la toile du peintre|3
PALETTE|Plaque où l'on mélange les couleurs|2
AQUARELLE|Peinture à l'eau|3
PASTEL|Craie colorée tendre|3
GOUACHE|Peinture opaque à l'eau|4
LAVIS|Dessin à l'encre étendue d'eau|6
ESQUISSE|Premier jet d'un dessin|3
CROQUIS|Dessin rapide|3
PORTRAIT|Représentation d'une personne|2
PAYSAGE|Vue d'un site naturel peint|2
VANITÉ|Nature morte rappelant la mort|5
VITRAIL|Vitre colorée d'une église|3
TAPISSERIE|Tissu mural décoré|4
ESTAMPE|Image imprimée à partir d'une planche gravée|5
GRAVURE|Image tirée d'une planche creusée|3
CAMÉE|Pierre sculptée en relief|6
FAUVISME|Mouvement des couleurs vives, avec Matisse|6
MONET|Peintre des Nymphéas|2
MANET|Peintre du Déjeuner sur l'herbe|4
DEGAS|Peintre de danseuses|4
RENOIR|Peintre des Canotiers|4
CÉZANNE|Peintre de la montagne Sainte-Victoire|5
GAUGUIN|Peintre parti à Tahiti|4
MATISSE|Peintre de La Danse|4
PICASSO|Peintre de Guernica|2
KLIMT|Peintre du Baiser doré|5
MUNCH|Peintre du Cri|5
GOYA|Peintre espagnol des Désastres de la guerre|5
VERMEER|Peintre de La Laitière|6
REMBRANDT|Peintre de La Ronde de nuit|4
RUBENS|Peintre flamand aux chairs généreuses|5
DÜRER|Graveur allemand de Mélancolie|6
GIOTTO|Peintre florentin du Trecento|6
LÉONARD|Prénom de l'auteur de La Joconde|3
RAPHAËL|Peintre de L'École d'Athènes|5
MICHEL-ANGE|Sculpteur du David et peintre de la Sixtine|4
RODIN|Sculpteur du Penseur|4
CAMILLE|Prénom de Claudel, sculptrice|5
LOUVRE|Musée de la Joconde|1
ORSAY|Musée de l'impressionnisme à Paris|4
PRADO|Grand musée de Madrid|5
UFFIZI|Musée de Florence|6
HERMITAGE|Musée de Saint-Pétersbourg|6
EXPOSITION|Présentation publique d'œuvres|2
GALERIE|Lieu où l'on expose et vend des œuvres|2
VERNISSAGE|Soirée d'ouverture d'une exposition|4
ANTIQUAIRE|Marchand d'objets anciens|4
ENCHÈRE|Offre lors d'une vente publique|4`,
    // Vocabulaire soutenu (186)
    phi: `ABSTRAIT|Qui n'a pas de réalité concrète|3
ACCESSOIRE|Qui n'est pas essentiel|3
ADAGE|Maxime populaire|5
AFFABLE|D'un abord aimable|5
AFFRES|Angoisses cruelles|6
AGRÉER|Accepter avec bienveillance|6
AMBIGU|Qui peut s'interpréter de deux façons|4
AMBIVALENT|Qui comporte deux sens opposés|6
ANATHÈME|Condamnation solennelle|6
ANTINOMIE|Contradiction entre deux lois|6
APATHIE|Absence de réaction, mollesse|5
APLOMB|Assurance parfois insolente|4
APOLOGIE|Discours de défense ou d'éloge|5
APORIE|Difficulté logique sans issue|6
ARBITRAIRE|Qui dépend du seul bon plaisir|4
ARDEUR|Vive énergie|4
ASCÈSE|Discipline de vie austère|5
ASSIDU|Régulier dans sa présence|4
ATAVISME|Retour d'un caractère ancestral|6
AUDACE|Hardiesse|3
AUSTÈRE|Sévère, sans ornement|4
AUTARCIE|Économie fermée qui se suffit|6
AVIDITÉ|Désir ardent de posséder|4
AXIOME|Vérité première non démontrée|5
BANAL|Sans originalité|3
BIENFAIT|Acte qui rend service|3
BLÂME|Reproche sévère|4
BRIÈVETÉ|Caractère de ce qui est court|5
CANDEUR|Pureté naïve|4
CAPRICE|Fantaisie soudaine|3
CATHARSIS|Purgation des passions par le spectacle|6
CAUSTIQUE|Mordant, d'une ironie piquante|5
CÉLÉRITÉ|Grande rapidité|5
CLAIRVOYANT|Qui voit juste et loin|4
CLÉMENCE|Indulgence du juge|4
COHÉRENT|Dont les parties s'accordent|3
CONCIS|Bref et précis|3
CONCORDE|Accord des volontés|4
CONJECTURE|Hypothèse sans preuve|5
CONSCIENCE|Connaissance de soi, voix intérieure|3
CONTINGENT|Qui peut ne pas être|6
CONVICTION|Certitude profonde|3
CORRUPTION|Fait d'acheter des faveurs|3
CRÉDULE|Qui croit trop facilement|4
CUPIDITÉ|Désir avide d'argent|5
CYNIQUE|Qui affiche son mépris des convenances|4
DÉCADENCE|Déclin d'une civilisation|4
DÉDAIN|Mépris hautain|4
DÉFÉRENCE|Respect poli|5
DÉLICATESSE|Finesse, tact|3
DÉMESURE|Excès, outrance|4
DÉPIT|Chagrin mêlé de colère|5
DÉSINVOLTE|Qui agit avec une aisance un peu insolente|5
DÉVOUEMENT|Don de soi aux autres|3
DILEMME|Choix entre deux partis également fâcheux|4
DISSIMULER|Cacher ses sentiments|4
DOGME|Point de doctrine non discuté|5
DOLÉANCE|Plainte, réclamation|5
ÉCLECTIQUE|Qui puise dans plusieurs sources|5
ÉGOÏSME|Amour exclusif de soi|3
ÉLOQUENCE|Art de bien parler|4
ÉMANCIPER|Affranchir d'une tutelle|5
ÉMULATION|Désir de rivaliser positivement|5
ÉPHÉMÈRE|Qui ne dure qu'un jour|4
ÉPICURIEN|Amateur de plaisirs raisonnés|5
ÉQUITÉ|Justice fondée sur l'impartialité|4
ÉQUIVOQUE|Qui prête à confusion|5
ÉRUDIT|Très savant|4
ESCIENT|Mot de la locution « à bon ... »|6
ÉTHIQUE|Science de la morale|4
EUPHORIE|Sentiment de bien-être intense|4
EXALTATION|Excitation vive de l'esprit|5
EXHORTER|Encourager vivement|6
EXIGU|Très étroit|5
FALLACIEUX|Trompeur, qui vise à abuser|6
FASTE|Luxe éclatant|5
FATALISME|Croyance au destin inévitable|5
FÉLICITÉ|Bonheur parfait|5
FIDÉLITÉ|Constance dans ses attachements|2
FLEGME|Calme imperturbable|5
FRUGAL|Simple et sobre dans ses repas|5
FUTILE|Sans importance|4
GÉNÉROSITÉ|Libéralité, grandeur d'âme|3
GLORIOLE|Vanité pour de petites choses|6
HARANGUE|Discours solennel à la foule|5
HÉDONISME|Doctrine du plaisir|5
HÉGÉMONIE|Suprématie d'un État sur d'autres|5
HOMÉLIE|Sermon familier d'un prêtre|6
HUMILITÉ|Modestie sincère|3
HYPOCRISIE|Fait de feindre des vertus|4
HYPOTHÈSE|Supposition à vérifier|3
IDÉAL|Modèle de perfection|2
IDÉOLOGIE|Système d'idées d'un groupe|4
ILLUSION|Perception trompeuse|2
IMPASSE|Situation sans issue|3
IMPAVIDE|Qui ne tremble pas|6
IMPERTINENT|Irrévérencieux|4
INDOLENT|Mou, nonchalant|5
INÉLUCTABLE|Dont on ne peut échapper|6
INEXORABLE|Qui ne fléchit pas|6
INFAILLIBLE|Qui ne peut se tromper|4
INGÉNU|D'une naïveté candide|5
INIQUE|Contraire à l'équité|6
INSOLENCE|Impertinence offensante|4
INTÉGRITÉ|Probité absolue|4
INTUITION|Connaissance immédiate sans raisonnement|3
IRONIE|Moquerie qui dit le contraire|3
JACTANCE|Vantardise|6
JUBILATION|Joie très vive|5
LASSITUDE|Fatigue morale|5
LATENT|Qui existe sans se manifester|5
LAUDATIF|Qui contient des louanges|6
LÉTHARGIE|Sommeil profond, torpeur|5
LOQUACE|Qui parle sans arrêt|6
LUCIDITÉ|Clarté d'esprit|4
MAGNANIME|Généreux envers les vaincus|6
MALICE|Espièglerie|3
MANIFESTE|Texte public qui expose des principes|4
MÉCRÉANT|Qui ne croit pas en Dieu|6
MÉDIOCRE|Qui ne dépasse pas la moyenne|3
MÉLANCOLIE|Tristesse vague et douce|4
MÉPRIS|Sentiment de dédain|3
MODÉRATION|Absence d'excès|4
MORALE|Ensemble de règles de conduite|2
NAÏVETÉ|Simplicité excessive|3
NÉFASTE|Funeste, nuisible|5
NÉGLIGENCE|Manque de soin|3
NOSTALGIE|Regret du passé|3
OBSÉQUIEUX|Excessivement poli et servile|6
OBSTINATION|Entêtement|4
OPPORTUN|Qui vient à propos|4
OPULENCE|Grande richesse|5
ORGUEIL|Opinion exagérée de soi|3
OSTENTATION|Étalage pour se faire remarquer|5
PALLIER|Atténuer provisoirement un mal|6
PANÉGYRIQUE|Discours à la louange de quelqu'un|6
PARTIALITÉ|Manque d'objectivité|5
PATHÉTIQUE|Qui émeut fortement|4
PENCHANT|Inclination naturelle|4
PERFIDE|Déloyal|5
PERPLEXE|Hésitant, indécis|5
PERTINENT|Qui convient exactement|4
PHILOSOPHE|Ami de la sagesse|2
PIÉTÉ|Dévotion|4
PITOYABLE|Qui inspire la compassion ou le mépris|4
PLÉNITUDE|État d'achèvement complet|5
PRÉCAIRE|Instable, fragile|4
PRÉJUGÉ|Opinion toute faite|3
PRODIGALITÉ|Générosité excessive|5
PROBITÉ|Honnêteté scrupuleuse|5
PRUDENCE|Vertu qui évite les risques|2
PUDEUR|Retenue devant l'intime|4
QUIÉTUDE|Tranquillité parfaite|5
RANCUNE|Ressentiment durable|3
RÉSIGNATION|Acceptation sans révolte|4
RÉTICENCE|Hésitation à parler|5
RHÉTORIQUE|Art de persuader par la parole|5
SAGACITÉ|Perspicacité|6
SARCASME|Raillerie amère|5
SCEPTIQUE|Qui doute de tout|4
SCRUPULE|Hésitation morale|4
SÉRÉNITÉ|Calme profond|4
SOBRIÉTÉ|Modération|5
SOPHISME|Raisonnement faux d'apparence juste|6
SOLITUDE|État de qui est seul|2
SORTILÈGE|Maléfice jeté par un sorcier|4
STOÏCISME|Philosophie de l'impassibilité|5
SUBTIL|Fin, délicat|4
TÉMÉRAIRE|Imprudemment hardi|4
TÉNACITÉ|Persévérance obstinée|5
TERGIVERSER|Chercher des détours pour éviter de décider|6
TIMIDITÉ|Manque d'aplomb|2
TOLÉRANCE|Respect des opinions d'autrui|3
TORPEUR|Engourdissement|5
TRANQUILLE|Calme, paisible|2
TRIVIAL|Plat, sans élévation|6
TURPITUDE|Action honteuse|6
UBIQUITÉ|Faculté d'être en plusieurs lieux à la fois|6
UTOPIE|Société idéale imaginaire|4
VALEUR|Ce qui fait le prix d'une chose|2
VERTU|Disposition au bien|3
VÉRACITÉ|Respect de la vérité|5
VERBIAGE|Abondance de paroles creuses|6
VIGILANCE|Attention soutenue|3
VOLUPTÉ|Plaisir des sens|4
ZÈLE|Ardeur à servir une cause|4`,
    // Mots composés et expressions (122)
    exp: `ARC-EN-CIEL|Phénomène lumineux après la pluie|2
AUJOURD'HUI|Le jour présent|1
SOUS-COTÉ|Jugé en dessous de sa vraie valeur|5
CHOU-FLEUR|Légume blanc en bouquet|2
BEAU-FRÈRE|Mari de ma sœur|2
TIRE-BOUCHON|Il ouvre une bouteille de vin|2
ESSUIE-GLACE|Il balaie le pare-brise|3
ABAT-JOUR|Il tamise la lumière d'une lampe|4
PASSE-TEMPS|Occupation distrayante|3
SAVOIR-FAIRE|Habileté pratique|3
SAVOIR-VIVRE|Politesse et bonnes manières|3
RENDEZ-VOUS|Rencontre convenue|1
PORTE-PAROLE|Il s'exprime au nom d'un groupe|3
VA-ET-VIENT|Mouvement alternatif|4
FAIT-DIVERS|Rubrique des petits événements|3
LIEU-DIT|Endroit portant un nom traditionnel|5
GRATTE-CIEL|Très haut immeuble|2
PIE-GRIÈCHE|Passereau qui empale ses proies|6
COUP D'ÉTAT|Prise du pouvoir par la force|3
COUP DE MAIN|Aide ponctuelle|3
PAS DE LOUP|Marche silencieuse|5
FAUX PAS|Maladresse sociale|4
SANS-GÊNE|Manque de retenue|4
SANS-ABRI|Personne qui dort dehors|3
SANS FIL|Qui n'a pas de câble|3
MI-TEMPS|Pause d'un match|2
CHEZ-SOI|Domicile personnel|3
MOT DE PASSE|Sésame numérique|1
PLEIN AIR|Extérieur|2
BONNE FOI|Sincérité de l'intention|4
CAFÉ NOIR|Boisson sans lait|1
CASSE-TÊTE|Problème difficile ou jeu de patience|2
CASSE-CROÛTE|Repas léger improvisé|4
CASSE-PIEDS|Personne ennuyeuse|3
COUPE-GORGE|Lieu dangereux isolé|5
COUPE-FILE|Carte pour passer avant les autres|6
COUPE-PAPIER|Lame pour ouvrir le courrier|5
GARDE-ROBE|Ensemble des vêtements d'une personne|3
GARDE-FOU|Barrière qui protège du vide|4
GARDE-MANGER|Placard pour conserver les aliments|4
PARE-BRISE|Vitre avant d'une voiture|2
PARE-CHOCS|Protection avant ou arrière d'un véhicule|2
PARE-FEU|Protection d'un réseau informatique|4
PARASOL|Protection contre le soleil à la plage|2
PASSE-PLAT|Ouverture entre cuisine et salle à manger|6
PORTE-AVIONS|Navire de guerre à piste|3
REMUE-MÉNAGE|Agitation bruyante|5
LAVE-LINGE|Machine à laver|2
LAVE-GLACE|Liquide pour nettoyer le pare-brise|4
GRILLE-PAIN|Appareil à toaster|3
PIQUE-NIQUE|Repas sur l'herbe|2
PIÈCE MONTÉE|Gâteau de mariage en choux|4
PETIT-FOUR|Pâtisserie minuscule|3
PETIT-SUISSE|Fromage frais en pot|4
PETIT-LAIT|Liquide qui s'écoule du caillé|5
PETIT POIS|Légume vert rond|2
HAUT-PARLEUR|Appareil qui diffuse le son|3
HAUT-DE-FORME|Chapeau cylindrique du magicien|4
BAS-RELIEF|Sculpture à faible saillie|5
BAS-FOND|Zone peu profonde de l'eau|5
BASSE-COUR|Partie de la ferme pour la volaille|3
BASSE-FOSSE|Cachot profond d'un château|5
ARRIÈRE-PAYS|Territoire loin de la côte|5
ARRIÈRE-PLAN|Fond d'un tableau|4
AVANT-GARDE|Mouvement novateur en art|4
AVANT-SCÈNE|Partie du théâtre devant le rideau|6
AVANT-PROPOS|Texte introductif d'un livre|5
CONTRE-COUP|Conséquence indirecte|5
CONTRE-JOUR|Éclairage face à l'objectif|5
CONTRE-PIED|Direction opposée prise par surprise|4
CONTRE-TEMPS|Incident imprévu|4
DEMI-TOUR|Changement de direction à 180°|3
DEMI-LUNE|Forme en arc|5
DEMI-MESURE|Solution incomplète|5
ENTRE-DEUX|Position intermédiaire|5
ENTRE-TEMPS|Pendant cet intervalle|4
EXTRA-MUROS|Hors de la ville|6
LONGUE-VUE|Lunette à observer au loin|5
MAL-AIMÉ|Qui ne reçoit pas d'affection|5
MAL-ÊTRE|Sentiment de malaise|4
MI-FIGUE|Ni bon ni mauvais, avec « mi-raisin »|6
NU-PIEDS|Sans chaussures|4
NOUVEAU-NÉ|Bébé de quelques jours|3
PEAU-ROUGE|Ancien nom d'un Amérindien|5
PREMIER-NÉ|Aîné des enfants|5
SAINT-ESPRIT|Troisième personne de la Trinité|4
SALLE DE BAIN|Pièce pour la toilette|1
SAUTE-MOUTON|Jeu d'enfants qui sautent par-dessus|5
SOUS-MARIN|Navire qui plonge|2
SOUS-ENTENDU|Allusion non exprimée|5
TIRE-LIRE|Boîte pour économiser|3
TRAIT D'UNION|Petit tiret qui relie|3
VIDE-GRENIER|Brocante entre particuliers|4
VIDE-POCHE|Petit plateau pour les menus objets|5
VIS-À-VIS|Face à face|3
VOLTE-FACE|Changement brusque d'opinion|5
WEEK-END|Samedi et dimanche|1
ARRÊT DE BUS|Endroit où l'on attend la ligne|2
CAFÉ CRÈME|Boisson chaude lactée|3
CERF-VOLANT|Jouet porté par le vent|2
CHAT BOTTÉ|Conte de Perrault|3
COURANT D'AIR|Déplacement d'air qui claque les portes|3
CROIX-ROUGE|Organisation humanitaire|3
EAU DE ROSE|Liquide parfumé aux pétales|4
ÉTOILE DE MER|Animal marin à cinq bras|2
LUNE DE MIEL|Voyage des jeunes mariés|3
MAL DE MER|Nausée du passager d'un bateau|3
MONT-BLANC|Toit de l'Europe occidentale|2
NID DE POULE|Trou dans la chaussée|3
PLACE FORTE|Ville protégée par des remparts|5
POIDS LOURD|Gros camion|3
RAZ-DE-MARÉE|Vague gigantesque|4
SAC À DOS|Bagage porté sur les épaules|1
SENS UNIQUE|Rue où l'on roule dans une direction|2
TABLE DE NUIT|Petit meuble près du lit|2
TERRE-PLEIN|Plate-forme au milieu d'une route|5
TOUR EIFFEL|Dame de fer parisienne|1
TOUT DE SUITE|Immédiatement|1
VER DE TERRE|Lombric|2
VERRE DE VIN|Contenu d'un ballon rouge|1
VIEUX GARÇON|Célibataire endurci|4
VOIE LACTÉE|Notre galaxie|2`,
    // Mots plus rares (206)
    rar: `ABSIDE|Fond arrondi d'une église|6
ACANTHE|Plante dont la feuille orne le chapiteau corinthien|6
ACROPOLE|Ville haute de la Grèce antique|4
ALCÔVE|Renfoncement pour un lit|5
ALLÉGORIE|Représentation d'une idée par une image|5
ALUN|Sel utilisé pour arrêter les saignements|6
AMPHORE|Vase antique à deux anses|4
ARBALÈTE|Arme de jet à ressort|4
ARCHIVOLTE|Moulure d'un arc de porche|6
ARGILE|Terre grasse pour poterie|3
ARQUEBUSE|Ancienne arme à feu à mèche|6
ATRIUM|Cour intérieure d'une maison romaine|6
AUBE|Moment où le jour se lève|3
AURÉOLE|Cercle lumineux autour d'une tête de saint|5
BALISTE|Machine de guerre antique lançant des traits|6
BARBACANE|Ouvrage défensif devant une porte de château|6
BASTION|Ouvrage saillant d'une fortification|5
BESTIAIRE|Recueil de descriptions d'animaux|6
BLASON|Armoiries|4
BOURGADE|Petite agglomération rurale|5
BRIGANTIN|Voilier à deux mâts|6
BUCOLIQUE|Qui évoque la vie pastorale|6
CADASTRE|Registre des propriétés foncières|6
CAMÉLÉON|Reptile qui change de couleur|3
CARILLON|Ensemble de cloches mélodieuses|4
CARTOUCHE|Encadrement ornemental d'une inscription|6
CATACOMBES|Cimetières souterrains de Rome ou de Paris|5
CÉNOTAPHE|Tombeau vide|6
CHALUTIER|Bateau qui pêche au filet traînant|4
CHAMBRANLE|Encadrement d'une porte|6
CHANOINE|Ecclésiastique d'une cathédrale|6
CHÂTELAIN|Seigneur d'un château|4
CHIMÉRISME|Mélange de tissus d'origine différente|6
CIBORIUM|Dais au-dessus de l'autel|6
CLEPSYDRE|Horloge à eau|6
COLOSSE|Statue gigantesque|4
COLONNADE|Rangée de colonnes|5
CORBEILLE|Panier d'osier|3
CORNICHE|Saillie moulurée en haut d'un mur|5
CRÉNEAU|Ouverture dentelée d'un rempart|4
CULÉE|Massif d'appui d'un pont|6
DOUVE|Fossé rempli d'eau autour d'un château|4
ÉCHAUGUETTE|Guérite de guet en saillie|6
ÉCUYER|Jeune noble au service d'un chevalier|5
ÉGIDE|Protection, patronage|6
ENTABLEMENT|Partie supérieure d'un ordre antique|6
ÉPERON|Pointe fixée au talon du cavalier|5
ESCARPIN|Chaussure légère à talon|4
FAÇADE|Face avant d'un bâtiment|2
FAUCONNIER|Il dresse les rapaces à la chasse|6
FENIL|Lieu où l'on entasse le foin|6
FIBULE|Broche antique pour fermer un manteau|6
FRONTON|Couronnement triangulaire d'un temple|5
GARGOUILLE|Gouttière sculptée d'une cathédrale|5
GÉNIE|Divinité ou esprit de la lampe|2
GONFALON|Bannière médiévale italienne|6
GOUTTIÈRE|Conduit d'eau au bord d'un toit|3
GRIFFON|Monstre mi-aigle mi-lion|5
GUÉRITE|Abri de sentinelle|4
HALLEBARDE|Arme à fer en croissant|6
HAUBERT|Cotte de mailles|6
HÉRAUT|Messager annonçant les décisions du roi|5
HYPOCAUSTE|Chauffage au sol des Romains|6
IMPLUVIUM|Bassin de l'atrium romain|6
JOUTE|Combat de chevaliers|4
LANTERNON|Petite tour vitrée sur une coupole|6
LAVOIR|Bassin où l'on lavait le linge|4
LIMON|Pièce latérale d'un escalier|6
LINTEAU|Pièce horizontale au-dessus d'une porte|5
LUCARNE|Petite fenêtre en toiture|4
MACHICOULIS|Galerie défensive au sommet d'une muraille|6
MANDRAGORE|Plante magique à racine humaine|6
MÉNESTREL|Musicien du Moyen Âge|6
MEURTRIÈRE|Fente d'une muraille pour tirer|5
MIRADOR|Tour de surveillance|4
MOELLON|Pierre brute de construction|6
MONASTÈRE|Maison de moines|3
MÔLE|Jetée de port|5
NARTHEX|Vestibule d'une église|6
NÉCROPOLE|Cité des morts|5
OBÉLISQUE|Pierre dressée d'origine égyptienne|5
ORIFLAMME|Bannière de guerre|6
PALANQUIN|Siège porté par des esclaves|6
PALISSADE|Clôture de pieux|5
PANOPLIE|Collection d'armes ou déguisement complet|5
PARVIS|Place devant une cathédrale|4
PAVOIS|Ensemble des drapeaux d'un navire en fête|6
PÉRISTYLE|Colonnade autour d'un édifice|6
PILORI|Poteau d'exposition des condamnés|6
POTERNE|Petite porte dérobée d'un fort|6
POURPOINT|Vêtement d'homme du XVIe siècle|6
PUISARD|Fosse pour recevoir les eaux|6
REMPART|Mur d'enceinte fortifié|4
RETABLE|Panneau décoratif derrière l'autel|6
RÉVERBÈRE|Lampadaire de rue ancien|5
ROSACE|Grande fenêtre ronde|4
SARCOPHAGE|Cercueil de pierre|4
SCRIPTORIUM|Atelier des copistes d'un monastère|6
SÉNESCHAL|Grand officier d'un seigneur|6
STÈLE|Pierre dressée portant une inscription|5
TALUS|Terrain en pente|5
TÉMÉRITÉ|Hardiesse imprudente|5
TOURELLE|Petit donjon d'angle|3
TRÉBUCHET|Machine de guerre à contrepoids|6
TRIGLYPHE|Élément d'une frise dorique|6
TYMPAN|Surface au-dessus d'une porte d'église|6
VESTIBULE|Entrée d'un bâtiment|4
VOÛTE|Plafond cintré|3
ABSINTHE|Liqueur verte anisée|5
ACAJOU|Bois rouge précieux|5
AGATE|Pierre fine rubanée|5
ALBÂTRE|Pierre blanche translucide|5
AMÉTHYSTE|Quartz violet|5
ANTHRACITE|Charbon très pur|5
BASALTE|Roche volcanique sombre|5
BAUXITE|Minerai d'aluminium|6
BÉRYL|Minéral dont l'émeraude est une variété|6
CALCAIRE|Roche contenant du carbonate de calcium|4
CALCITE|Minéral du calcaire|6
CINABRE|Minerai de mercure rouge|6
CORAIL|Squelette de polypes marins|3
CORINDON|Minéral dont le rubis est une variété|6
DOLOMIE|Roche carbonatée, comme dolomite|6
ÉMERAUDE|Pierre précieuse verte|3
FELDSPATH|Minéral commun du granit|6
FLUORINE|Minéral coloré qui sert aussi de fondant|6
GALÈNE|Minerai de plomb|6
GRANIT|Roche des Vosges et de Bretagne|3
GYPSE|Roche dont on tire le plâtre|5
HÉMATITE|Minerai de fer rouge|6
JADE|Pierre verte d'Asie|4
JASPE|Roche siliceuse colorée|6
LAPIS-LAZULI|Pierre bleue des pharaons|6
MAGNÉTITE|Minerai de fer aimanté|6
MALACHITE|Pierre verte de cuivre|6
MICA|Minéral en feuillets brillants|5
OBSIDIENNE|Verre volcanique noir|6
ONYX|Pierre noire fine|5
OPALE|Pierre aux reflets changeants|4
PÉRIDOT|Pierre fine verte|6
PYRITE|Or des fous|6
QUARTZ|Minéral du cristal de roche|3
RUBIS|Pierre rouge précieuse|3
SAPHIR|Pierre bleue précieuse|3
SCHISTE|Roche qui se débite en feuillets|5
SILEX|Roche dure des premiers outils|4
SMARAGDE|Autre nom de l'émeraude|6
SPATH|Minéral lamelleux|6
TOPAZE|Pierre fine jaune|5
TOURMALINE|Pierre fine de couleurs variées|6
TURQUOISE|Pierre bleu-vert|4
ZIRCON|Minéral servant de gemme|6
ALOUETTE|Oiseau des champs qui chante en montant|2
BÉCASSE|Oiseau au long bec|4
BOUVREUIL|Oiseau à poitrine rouge|5
BUSARD|Rapace des plaines|6
CAILLE|Petit oiseau d'élevage|3
CHOUCAS|Petit corbeau|5
COUCOU|Oiseau pondeur dans les nids des autres|2
CYGNE|Bel oiseau blanc des lacs|2
FAUVETTE|Petit passereau chanteur|5
FOULQUE|Oiseau d'eau noir au front blanc|6
FRÉGATE|Grand oiseau marin, ou navire de guerre|5
GÉLINOTTE|Oiseau forestier voisin du coq de bruyère|6
GOÉLAND|Oiseau de mer|3
GRIVE|Oiseau chanteur de la vigne|4
HUPPE|Oiseau à crête érectile|6
MÉSANGE|Petit oiseau bleu et jaune|3
MERLE|Oiseau noir au bec jaune|2
PERDRIX|Gibier de plaine|4
PLUVIER|Petit échassier|6
ROITELET|Plus petit oiseau d'Europe|6
RAPACE|Oiseau de proie|3
SITTELLE|Petit oiseau grimpant tête en bas|6
TOURTERELLE|Oiseau de paix|3
BAR|Poisson de mer, ou café|2
BROCHET|Poisson d'eau douce carnassier|4
CARPE|Poisson d'étang|2
DAURADE|Poisson de mer à la chair fine|4
ESTURGEON|Poisson dont les œufs donnent le caviar|5
GOUJON|Petit poisson d'eau douce|5
LIEU|Poisson de mer voisin du colin|5
LOTTE|Poisson à tête plate|5
MULET|Poisson de mer côtier|5
PERCHE|Poisson d'eau douce épineux|4
ROUGET|Poisson de mer à la livrée écarlate|4
TANCHE|Poisson d'étang|6
VANDOISE|Poisson d'eau vive|6
BÉGONIA|Plante d'appartement aux fleurs colorées|5
BLEUET|Fleur azurée des champs de blé|3
BOUTON D'OR|Fleur jaune des prés|4
CLÉMATITE|Plante grimpante à fleurs|5
CYCLAMEN|Plante d'hiver aux fleurs retournées|5
ÉGLANTINE|Rose sauvage|5
GENTIANE|Fleur bleue des montagnes|5
JONQUILLE|Narcisse jaune|4
PÉTUNIA|Fleur de jardinière|5
PIVOINE|Grosse fleur rose|4
RENONCULE|Fleur à pétales jaunes brillants|5
ZINNIA|Fleur de jardin colorée|6
CYPRÈS|Arbre des cimetières méditerranéens|4
FRÊNE|Arbre aux feuilles composées|4
MARRONNIER|Arbre qui donne des bogues|4
MÉLÈZE|Conifère qui perd ses aiguilles|5
ORME|Arbre décimé par la graphiose|5
TREMBLE|Arbre aux feuilles qui frémissent|5`,
  };
  // total : 2063 entrées
  /* </v2-words> */

  /* <explain> */
  // Explications « Comprendre le mot » : MOT|explication simple|exemple (facultatif). Une ligne par mot.
  // Texte seulement : aucun lien ni code. Source de travail : words/explic/*.txt (voir tools/check-explic.js).
  const EXPLAIN_RAW = `ABAT-JOUR|Écran de tissu ou de papier placé autour d'une lampe pour adoucir ou diriger la lumière.|
ABBAYE|Monastère dirigé par un abbé ou une abbesse, où vivent des moines ou des moniales.|
ABDOMEN|Partie du corps entre le thorax et le bassin, qui contient l'estomac et les intestins. Aussi : partie arrière d'un insecte.|
ABEILLE|Insecte à rayures qui butine les fleurs, fabrique du miel et de la cire, et vit dans une ruche.|
ABIDJAN|Plus grande ville de Côte d'Ivoire, grand port sur le golfe de Guinée.|
ABOLITION|Suppression officielle d'une loi, d'une pratique ou d'un système, comme l'abolition de l'esclavage (1848 en France) ou de la peine de mort (1981).|
ABONNEMENT|Contrat qui donne accès à un service pendant une durée (magazine, téléphone, salle de sport) contre paiement régulier.|
ABORDAGE|Attaque d'un navire en s'accrochant à son bord, ou collision de deux bateaux. « À l'abordage ! » est le cri des pirates.|
ABRICOT|Fruit orangé à noyau et à peau veloutée, qui mûrit en été.|
ABROGER|Supprimer officiellement une loi ou un règlement, par décision de l'autorité qui l'avait établi.|La loi est abrogée par un nouveau texte.
ABSCISSE|Coordonnée horizontale d'un point, lue sur l'axe des x.|
ABSIDE|Partie arrondie au fond d'une église, derrière le chœur.|
ABSINTHE|Plante amère aromatique, et alcool vert très fort fait avec, interdit en France de 1915 à 2011 dans sa forme traditionnelle.|
ABSTRAIT|Qui n'a pas de forme concrète ou réelle : une idée, un concept. En peinture, art non figuratif, fait de formes et de couleurs (Kandinsky).|
ABSURDE|Qui va contre la raison, qui n'a pas de sens. Pour Camus, l'absurde naît du décalage entre le désir de sens de l'homme et le silence du monde.|
ACACIA|Arbre ou arbuste épineux de la savane africaine, à feuillage léger. Aussi : robinier, dont les fleurs sont comestibles en beignets.|
ACAJOU|Bois rouge-brun, dur et précieux, utilisé en ébénisterie pour les meubles.|
ACANTHE|Plante méditerranéenne aux grandes feuilles découpées. Sa feuille, stylisée, décore le chapiteau des colonnes corinthiennes.|
ACCESSOIRE|Qui n'est pas essentiel, secondaire. Aussi : objet complémentaire, comme un sac ou une ceinture, ou élément d'un décor.|
ACCRA|Capitale du Ghana, sur le golfe de Guinée.|
ACIDE|Substance au goût aigre, qui peut ronger les métaux. Le citron et le vinaigre sont acides.|
ACROPOLE|Ville haute d'une cité grecque, construite sur une colline fortifiée. Celle d'Athènes porte le Parthénon.|
ACROSTICHE|Poème dont les premières lettres de chaque vers, lues de haut en bas, forment un mot ou un nom.|
ACTEUR|Personne qui joue un rôle au théâtre, au cinéma ou à la télévision. Au figuré : personne qui prend part à quelque chose.|
ACTRICE|Femme qui joue un rôle dans une pièce, un film ou une série. L'équivalent masculin est « acteur ».|
ADAGE|Formule courte et connue qui exprime un conseil ou une vérité d'expérience, transmise de génération en génération.|« Qui vivra verra » est un adage.
ADAGIO|Indication musicale pour jouer lentement, avec calme. Désigne aussi un morceau lent.|
ADDIS-ABEBA|Capitale de l'Éthiopie, située en altitude. Siège de l'Union africaine.|
ADDITION|Opération qui consiste à réunir des nombres pour en trouver le total. Aussi : note à payer au restaurant.|
ADJECTIF|Mot qui accompagne un nom pour le qualifier ou le préciser : une grande maison, un livre intéressant.|
ADN|Molécule en forme de double hélice qui contient les instructions génétiques de chaque être vivant. Sigle de « acide désoxyribonucléique ».|
ADRÉNALINE|Hormone libérée en cas de peur ou d'effort, qui accélère le cœur et prépare le corps à agir ou à fuir. Le « shoot d'adrénaline » désigne ce coup d'excitation.|
ADVERBE|Mot invariable qui précise un verbe, un adjectif ou un autre adverbe : vite, très, hier.|
AÉROPORT|Lieu aménagé pour le décollage, l'atterrissage et l'accueil des avions et des passagers.|
AFFABLE|Aimable et poli, d'un abord facile : qui accueille chacun avec gentillesse.|
AFFRES|Angoisses, souffrances violentes ; le mot s'emploie presque toujours au pluriel.|Il vit les affres du doute avant l'examen.
AFRIQUE|Deuxième plus grand continent, avec 54 pays. On y trouve le Sahara, le Nil et la savane. C'est le berceau de l'humanité.|
AGATE|Pierre fine aux couleurs rayées, forme de quartz. Une bille d'agate est une bille de jeu.|
AGNEAU|Petit de la brebis, jusqu'à un an. Sa viande se mange à Pâques.|
AGORA|Place publique des cités grecques, où l'on se réunissait pour discuter, commercer et prendre les décisions. Au figuré : lieu de débat.|
AGRÉER|Accepter quelque chose avec bienveillance, le trouver bon. On le lit surtout dans la formule de politesse d'une lettre.|Veuillez agréer, Madame, mes salutations distinguées.
AIGLE|Grand oiseau de proie aux ailes larges, à la vue perçante, symbole de force et de puissance.|
AIL|Bulbe composé de gousses, au goût et à l'odeur forts, qui parfume les plats. Dans les histoires, il éloigne les vampires.|
AIMANT|Objet qui attire le fer et certains métaux. Il possède un pôle nord et un pôle sud.|
AIR|Mélange de gaz (azote, oxygène…) qu'on respire. Aussi : mélodie, ou apparence (avoir l'air content).|
AJONC|Arbuste épineux aux fleurs jaunes, très courant dans les landes en Bretagne.|
ALAMBIC|Appareil de distillation : on chauffe un liquide, la vapeur est refroidie et recueillie. On s'en sert pour faire de l'eau-de-vie ou des parfums.|
ALBÂTRE|Pierre blanche, tendre et translucide, qu'on sculpte pour faire des vases ou des statuettes. « Peau d'albâtre » : peau très blanche.|
ALBATROS|Grand oiseau de mer aux ailes très longues (jusqu'à 3,5 m), qui plane des heures au-dessus des océans. Baudelaire en a fait un poème.|
ALBUM|Recueil de morceaux de musique d'un artiste. Aussi : livre d'images ou de photographies.|
ALCALIN|Se dit des métaux très réactifs, comme le sodium, le potassium ou le lithium, et de leurs composés qui donnent des solutions basiques.|
ALCHIMIE|Pratique ancienne mêlant chimie, philosophie et magie, dont le but était de changer les métaux en or et de trouver l'élixir de longue vie. Elle a précédé la chimie moderne.|
ALCÔVE|Petit renfoncement dans une chambre où l'on place un lit. Au figuré, la vie intime.|
ALEXANDRE|Alexandre le Grand (356-323 av. J.-C.), roi de Macédoine. Il conquit un immense empire jusqu'à l'Inde avant ses 33 ans.|
ALEXANDRIN|Vers de douze syllabes, le grand vers de la poésie et du théâtre classiques français. Il est coupé en deux moitiés de six syllabes.|
ALGÈBRE|Branche des mathématiques qui utilise des lettres pour représenter des nombres inconnus, afin de résoudre des équations.|Dans x + 3 = 5, on trouve x = 2.
ALGER|Capitale de l'Algérie, grand port de la Méditerranée. Son vieux quartier, la Casbah, domine la baie.|
ALGÉRIE|Pays d'Afrique du Nord, le plus grand d'Afrique par la superficie. Sa capitale est Alger, dont la Casbah est le vieux quartier.|
ALGORITHME|Suite d'étapes précises permettant de résoudre un problème ou d'effectuer une tâche, comme une recette de cuisine. Les ordinateurs en exécutent en permanence.|
ALGUE|Végétal aquatique, sans racines, tiges ni feuilles vraies, qui vit dans la mer ou l'eau douce. Certaines se mangent (nori).|
ALIZÉ|Vent régulier et doux qui souffle toute l'année vers l'équateur, dans les zones tropicales. Les navigateurs s'en servaient pour traverser l'Atlantique.|
ALLÉGORIE|Image ou récit symbolique qui représente une idée abstraite par des personnages ou des objets concrets. La Justice avec sa balance en est une.|
ALLEMAGNE|Grand pays d'Europe centrale, dont la capitale est Berlin. Divisé en deux de 1949 à 1990.|
ALLERGIE|Réaction excessive du corps à une substance normalement inoffensive (pollen, arachide, poils de chat), avec éternuements, démangeaisons.|
ALLIAGE|Mélange de plusieurs métaux (ou d'un métal et d'un autre élément). L'acier est un alliage de fer et de carbone.|
ALLIANCE|Accord entre États ou personnes, pour s'entraider. Aussi : bague de mariage.|
ALLIER|Rivière du Massif central, affluent de la Loire. Aussi un département du centre de la France.|
ALLIGATOR|Reptile proche du crocodile, au museau large et arrondi, qui vit dans les eaux douces d'Amérique et de Chine.|
ALLITÉRATION|Répétition d'un même son consonne dans une suite de mots, pour créer un effet sonore (rythme, bruit, ambiance).|« Trois gros rats gris grignotent » répète le son [gr].
ALMANACH|Calendrier annuel qui contient aussi des informations pratiques : saints du jour, fêtes, conseils, prévisions météo.|
ALOÈS|Plante grasse aux feuilles épaisses et charnues, dont le gel soigne la peau, brûlures et coups de soleil.|
ALOUETTE|Petit oiseau brun des champs, qui chante en s'élevant à la verticale. Chantée dans la comptine « Alouette, gentille alouette ».|
ALPAGA|Animal des Andes proche du lama, élevé pour sa laine très douce et chaude.|
ALPES|Plus grande chaîne de montagnes d'Europe de l'Ouest, avec le Mont-Blanc (4 805 m), qui touche la France, l'Italie, la Suisse, l'Autriche…|
ALSACE|Région de l'est de la France, à la frontière allemande, connue pour ses vins blancs, sa choucroute et ses maisons à colombages.|
ALTIMÈTRE|Instrument qui mesure l'altitude, par exemple dans un avion ou une montre de randonnée.|
ALTO|Voix de femme grave, ou instrument à cordes un peu plus grand que le violon. Aussi : chanteur à voix aiguë.|
ALUN|Sel minéral utilisé comme antiseptique et pour arrêter les petits saignements, par exemple après le rasage.|
AMANDE|Graine comestible de l'amandier, riche en huile. On en fait du lait, de la pâte d'amande (massepain) et des pralines.|
AMARRE|Cordage qui retient un bateau à quai ou à une bouée. « Larguer les amarres » : partir.|
AMAZONE|Fleuve le plus puissant du monde, en Amérique du Sud, bordé de la plus grande forêt tropicale. Dans la mythologie : femme guerrière.|
AMBASSADE|Représentation officielle d'un pays dans un autre pays, et bâtiment où elle se trouve. Aussi : mission confiée à un ambassadeur.|
AMBASSADEUR|Diplomate de haut rang qui représente son pays auprès d'un État étranger. Au figuré : celui qui incarne une marque ou une cause.|
AMBIGU|Qui peut être compris de plusieurs façons, ou qui est équivoque, qui n'est pas clair.|
AMBIVALENT|Qui contient à la fois deux sentiments ou deux sens opposés.|Elle a un sentiment ambivalent : heureuse de partir, triste de quitter ses amis.
AMÉRIQUE|Continent à l'ouest de l'Atlantique, nommé d'après Amerigo Vespucci, explorateur italien. Il comprend le Nord, le Centre et le Sud.|
AMÉTHYSTE|Pierre fine violette, variété de quartz.|
AMI|Personne à qui l'on est attaché par l'amitié, avec qui on partage des moments et des secrets. Au féminin : amie.|
AMIE|Personne de sexe féminin avec laquelle on a de l'amitié. L'équivalent au masculin est « ami ».|
AMIENS|Ville de la Somme, en Picardie, connue pour sa cathédrale gothique, la plus vaste de France, et ses macarons.|
AMMAN|Capitale de la Jordanie.|
AMOUR|Sentiment profond d'affection et d'attachement pour quelqu'un. Aussi : passion pour quelque chose.|
AMPÈRE|Unité qui mesure l'intensité d'un courant électrique, de symbole A. Le nom vient de André-Marie Ampère, physicien français.|
AMPHORE|Grand vase antique à deux anses et au col étroit, utilisé pour conserver du vin, de l'huile ou des grains.|
AMPOULE|Globe de verre contenant un filament qui éclaire quand on y fait passer l'électricité. Aussi : cloque sur la peau, ou petit flacon.|
ANACOLUTHE|Rupture dans la construction d'une phrase : elle commence d'une manière et se termine d'une autre, sans respecter la grammaire. À l'oral, on en fait sans s'en rendre compte.|
ANACONDA|Énorme serpent d'Amérique du Sud, non venimeux, qui étouffe ses proies. Il vit dans l'eau des marais.|
ANAGRAMME|Mot obtenu en changeant l'ordre des lettres d'un autre mot.|« Chien » donne l'anagramme « niche ».
ANANAS|Fruit tropical à peau piquante et à chair jaune sucrée, couronné de feuilles raides.|
ANARCHIE|Absence de pouvoir organisé, désordre. Pour les anarchistes, c'est au contraire une société sans chef, fondée sur l'entraide.|
ANATHÈME|Condamnation solennelle prononcée par l'Église. Aujourd'hui, jeter l'anathème sur quelqu'un, c'est le condamner publiquement.|
ANCHOIS|Petit poisson de mer argenté, qu'on mange salé et en conserve. Il garnit les pizzas et se retrouve dans l'anchoïade.|
ANCRE|Lourde pièce de fer qu'on jette au fond de l'eau pour retenir un bateau. « Lever l'ancre » : partir.|
ANDES|Longue chaîne de montagnes qui borde l'ouest de l'Amérique du Sud, de la Colombie au Chili.|
ÂNE|Animal proche du cheval, plus petit, aux longues oreilles, réputé têtu, qui brait. Familier : personne bête.|
ANÉMONE|Fleur printanière colorée. L'anémone de mer, elle, est un animal marin à tentacules, qui vit fixé aux rochers.|
ANESTHÉSIE|Perte provisoire de la sensibilité à la douleur (locale) ou de la conscience (générale), provoquée par un médicament, pour opérer sans souffrir.|
ANGERS|Ville du Maine-et-Loire, en Anjou, avec son château fort aux murs rayés et sa célèbre tenture de l'Apocalypse.|
ANGINE|Inflammation des amygdales ou de la gorge, qui provoque une douleur à la déglutition et de la fièvre.|
ANGLE|Ouverture entre deux droites qui se coupent, mesurée en degrés. Aussi : coin d'une rue ou d'un meuble.|
ANGOLA|Pays d'Afrique australe, sur l'Atlantique, ancienne colonie portugaise. Sa capitale est Luanda.|
ANION|Atome ou molécule qui a gagné des électrons, et porte donc une charge électrique négative.|Le chlorure Cl⁻ est un anion.
ANKARA|Capitale de la Turquie, au centre du pays, et non Istanbul, la plus grande ville.|
ANNECY|Ville de Haute-Savoie, au bord d'un lac alpin très pur, surnommée « la Venise des Alpes ».|
ANNÉE|Période de 365 jours (366 les années bissextiles), temps que met la Terre pour tourner autour du Soleil. Divisée en 12 mois.|
ANNEXION|Fait d'ajouter un territoire à un pays, souvent par la force.|L'Alsace fut annexée par l'Allemagne en 1871.
ANODE|Électrode positive où se produit l'oxydation, par où le courant entre dans un appareil.|
ANORAK|Veste chaude et imperméable à capuche, à l'origine vêtement inuit.|
ANTENNE|Dispositif qui capte ou émet des ondes radio ou TV. Aussi : organe sensoriel des insectes et crustacés sur la tête.|
ANTHOLOGIE|Recueil de textes choisis, de poèmes ou de morceaux de musique.|
ANTHRACITE|Charbon très pur, noir et brillant, qui brûle avec peu de fumée. Aussi : gris très foncé.|
ANTILOPE|Mammifère herbivore élancé, aux cornes en lyre ou droites, qui vit surtout en Afrique et se déplace en troupeaux.|
ANTINOMIE|Contradiction entre deux idées ou deux lois qui semblent toutes deux valables.|
ANTIQUAIRE|Marchand d'objets, de meubles et d'œuvres d'art anciens.|
ANTIQUITÉ|Période historique des civilisations de la Grèce et de Rome, jusqu'à la chute de l'Empire romain d'Occident en 476. Aussi : objet ancien.|
ANTONYME|Mot de sens contraire à un autre.|« Chaud » est l'antonyme de « froid ».
ANVERS|Grande ville et grand port de Belgique, sur l'Escaut, connue pour ses diamantaires et sa gare.|
APARTHEID|Système de ségrégation raciale en Afrique du Sud, de 1948 à 1991. Nelson Mandela fut emprisonné pour l'avoir combattu. Le mot signifie « séparation » en afrikaans.|
APATHIE|Absence de réaction, d'énergie et d'envie : état de quelqu'un que rien n'intéresse ni n'émeut.|
APHORISME|Phrase courte et frappante qui résume une vérité, un conseil ou une réflexion.|« Connais-toi toi-même » est un aphorisme célèbre.
APLOMB|Assurance, sang-froid devant les difficultés. Au sens propre : direction verticale. « D'aplomb » : droit, ou en bonne santé.|
APOLLINAIRE|Guillaume Apollinaire (1880-1918), poète français, auteur d'Alcools et de Calligrammes, ami des peintres cubistes.|
APOLOGIE|Discours qui défend et fait l'éloge de quelqu'un ou de quelque chose. Attention : ce n'est pas des excuses, contrairement à l'anglais.|
APORIE|En philosophie, difficulté logique qui semble sans issue : on a des arguments valables pour deux conclusions opposées.|
APOSTROPHE|Signe (') qui marque qu'une voyelle a disparu : l'arbre, qu'il. Aussi : interpellation brusque, ou mot par lequel on s'adresse à quelqu'un.|
AQUARELLE|Peinture à l'eau, transparente, sur papier. Les couleurs se mélangent et créent des effets délicats.|
AQUEDUC|Ouvrage qui amène l'eau sur de longues distances, souvent sur une suite d'arches. Les Romains en bâtirent beaucoup, comme le pont du Gard.|
ARAIGNÉE|Petit animal à huit pattes qui fabrique des toiles de soie pour attraper des insectes. Ce n'est pas un insecte.|
ARBALÈTE|Arme de jet composée d'un arc monté sur un bois, qui tire des carreaux. Plus puissante que l'arc, mais plus lente à recharger.|
ARBITRAGE|Règlement d'un conflit par un tiers choisi par les deux parties. En sport, rôle de l'arbitre. En bourse : opération qui profite d'un écart de prix.|
ARBITRAIRE|Qui dépend du seul caprice de quelqu'un, sans règle ni justification : une décision arbitraire.|
ARBITRE|Personne chargée de faire respecter les règles pendant un match et de trancher les litiges.|
ARBRE|Grand végétal avec un tronc, des branches et des feuilles ou des aiguilles. Il peut vivre des centaines d'années.|
ARBUSTE|Petite plante à tige ligneuse et ramifiée dès la base, moins haute qu'un arbre : lilas, rosier, noisetier.|
ARC-BOUTANT|Demi-arc bâti à l'extérieur d'une cathédrale gothique pour contrebalancer la poussée de la voûte et soutenir les murs. Notre-Dame de Paris en a beaucoup.|
ARC-EN-CIEL|Arc lumineux aux sept couleurs (rouge, orange, jaune, vert, bleu, indigo, violet), qui apparaît quand le soleil brille pendant la pluie.|
ARC|Arme qui lance des flèches grâce à une corde tendue. Aussi : courbe en demi-cercle (arc de triomphe, arc-en-ciel).|
ARCADE|Salle de jeux vidéo avec de grosses bornes payantes. Aussi : ouverture en arc d'un mur ou d'un pont.|
ARCHIPEL|Groupe d'îles proches les unes des autres, comme la Polynésie ou les Açores.|
ARCHITECTE|Professionnel qui conçoit les plans des bâtiments et en suit la construction. Aussi : au figuré, auteur d'un projet.|
ARCHIVOLTE|Bandeau mouluré qui entoure et décore un arc, notamment les arcs successifs d'un portail d'église.|
ARDEUR|Énergie vive et passion qu'on met à faire quelque chose.|
ARGENT|Monnaie, ce qui sert à payer. Aussi : métal blanc précieux, de symbole Ag.|
ARGENTINE|Pays d'Amérique du Sud, du tango et de la pampa, aux Andes à l'ouest. Sa capitale est Buenos Aires.|
ARGILE|Terre fine et grasse, imperméable, qui devient malléable avec l'eau. On s'en sert pour la poterie, les briques et la sculpture.|
ARGON|Gaz rare, incolore et inerte, qui représente environ 1 % de l'air. On l'utilise dans les ampoules.|
ARGOT|Langage particulier d'un groupe (voleurs, élèves, métier…), souvent codé ou imagé. Il passe parfois dans le langage courant.|
ARISTOPHANE|Auteur comique athénien (Ve-IVe siècle av. J.-C.), qui se moque des puissants dans Les Grenouilles, Les Nuées ou Lysistrata.|
ARISTOTE|Philosophe grec, élève de Platon et précepteur d'Alexandre le Grand. Il a étudié la logique, la morale, la politique et les sciences de la nature.|
ARMISTICE|Accord qui arrête les combats avant un traité de paix. Celui du 11 novembre 1918 a mis fin à la Première Guerre mondiale.|
ARMOIRE|Grand meuble fermé par des portes, pour ranger les vêtements ou le linge.|
ARMURE|Vêtement de protection en métal que portaient les chevaliers au combat. Aussi : tricot en relief.|
ARPÈGE|Accord joué note par note, en montant ou en descendant, au lieu d'être joué d'un seul coup.|
ARQUEBUSE|Ancienne arme à feu portative, que l'on allumait avec une mèche. Utilisée entre le XVe et le XVIIe siècle.|
ARRÊT DE BUS|Endroit où le bus s'arrête pour prendre et déposer des voyageurs, signalé par un panneau.|
ARRIÈRE-PAYS|Territoire situé derrière une région côtière, loin de la mer.|
ARRIÈRE-PLAN|Partie d'une image qui est la plus éloignée de l'observateur, derrière le sujet principal. Au figuré : ce qui est en retrait.|
ARROSOIR|Récipient à bec en pomme percée de trous, pour arroser des plantes.|
ARSENIC|Élément chimique de numéro 33, très toxique. Il a longtemps servi de poison.|
ARTÈRE|Vaisseau qui emporte le sang du cœur vers les organes. Aussi : grande voie de circulation d'une ville.|
ARTHROSE|Usure du cartilage d'une articulation, qui provoque douleurs et raideur. Elle touche surtout les personnes âgées, aux genoux, hanches et mains.|
ARTICHAUT|Légume dont on mange la base des feuilles écailleuses et le cœur tendre, qui est la fleur non éclose d'un chardon.|
ARTISTE|Personne qui crée des œuvres d'art : peintre, musicien, sculpteur, comédien…|
ASCENSEUR|Cabine qui monte et descend dans un immeuble pour éviter l'escalier.|
ASCÈSE|Effort de discipline sur soi, par privations, pour progresser spirituellement ou moralement.|
ASIE|Plus vaste et plus peuplé des continents, de la Turquie au Japon.|
ASPERGE|Légume en forme de longue tige à pointe, blanc, vert ou violet, qui se mange au printemps.|
ASPIRATEUR|Appareil ménager qui aspire la poussière et les miettes du sol, avec un moteur et un sac ou un bac.|
ASSEMBLÉE|Réunion de personnes pour délibérer. L'Assemblée nationale est la chambre des députés.|
ASSIDU|Qui est régulier et appliqué, qui ne manque pas : un élève assidu.|
ASSIETTE|Récipient plat ou creux où l'on met la nourriture pour la manger.|
ASSIGNATION|Acte de justice remis par un huissier pour convoquer quelqu'un à un procès. On parle aussi d'assignation à résidence.|
ASTÉRIX|Petit guerrier gaulois à moustaches, héros de BD de Goscinny et Uderzo, qui résiste aux Romains grâce à une potion magique.|
ASTÉROÏDE|Petit corps rocheux qui tourne autour du Soleil, surtout entre Mars et Jupiter. Un astéroïde aurait provoqué la disparition des dinosaures.|
ASTHME|Maladie chronique des bronches qui provoque des crises de gêne respiratoire, avec sifflements. On soigne avec un inhalateur.|
ASTROLABE|Instrument ancien qui permet de mesurer la hauteur des astres dans le ciel, donc de se repérer, de connaître l'heure ou la latitude. Ancêtre du sextant.|
ASTRONAUTE|Personne entraînée à voyager dans l'espace. Se dit cosmonaute en Russie, spationaute en France.|
ASYMPTOTE|Droite dont une courbe se rapproche de plus en plus, sans jamais la toucher.|La courbe de 1/x s'approche des axes sans jamais les atteindre : ce sont ses asymptotes.
ATACAMA|Désert du nord du Chili, l'un des plus secs du monde, où certaines stations ne reçoivent presque jamais de pluie. Son ciel clair attire de grands observatoires.|
ATAVISME|Réapparition chez quelqu'un d'un caractère de ses lointains ancêtres. Au figuré : comportement hérité du passé.|
ATHÈNES|Capitale de la Grèce, ville antique où est née la démocratie, avec l'Acropole et le Parthénon. Cité de Périclès.|
ATLAS|Titan de la mythologie grecque qui portait le ciel sur ses épaules. Aussi : recueil de cartes, et chaîne de montagnes du Maroc.|
ATMOSPHÈRE|Couche de gaz qui entoure la Terre et nous protège. Aussi : ambiance d'un lieu.|
ATOLL|Île de corail en forme d'anneau, qui entoure une lagune. Fréquent dans l'océan Pacifique et l'océan Indien.|
ATOME|Plus petite particule d'un élément chimique : un noyau (protons, neutrons) autour duquel tournent des électrons.|
ATRIUM|Dans une maison romaine, cour centrale entourée de pièces, ouverte sur le ciel. Aujourd'hui : grand hall vitré d'un bâtiment.|
ATTAQUANT|Joueur d'une équipe de football, de rugby ou de hockey, dont le rôle est de marquer des buts.|
AUBE|Moment où le jour se lève, avec les premières lueurs. Aussi : vêtement blanc d'un prêtre, ou pale d'une roue à eau.|
AUBERGINE|Légume violet foncé et brillant, à chair blanche spongieuse, utilisé dans la ratatouille ou la moussaka. Familier : contractuelle.|
AUDACE|Hardiesse, courage de tenter des choses risquées ou nouvelles. « Il faut de l'audace ».|
AUDIENCE|Séance d'un tribunal où l'on plaide. Aussi : nombre de personnes qui regardent une émission, ou entretien accordé par un chef.|
AUJOURD'HUI|Le jour présent, celui où l'on est. Mot composé de « au jour d'hui », ancien « hui » signifiant « ce jour ».|
AURÉOLE|Cercle de lumière autour de la tête des saints dans l'art religieux. Au figuré : prestige.|
AURORE|Première lueur du jour, avant le lever du soleil. L'aurore polaire (boréale ou australe) est une lumière colorée dans le ciel des pôles.|
AUSTÈRE|Sévère, sans confort ni ornement : un mode de vie austère, un lieu austère.|
AUSTRALIE|Pays-continent de l'hémisphère sud, célèbre pour ses kangourous, ses koalas et l'opéra de Sydney. Capitale : Canberra.|
AUTARCIE|Situation d'un pays ou d'un groupe qui se suffit à lui-même et ne fait pas d'échanges avec l'extérieur.|
AUTEUR|Personne qui a écrit un livre, une pièce ou une chanson. Aussi : celui qui est à l'origine de quelque chose.|
AUTOBUS|Grand véhicule à moteur pour transporter des passagers en ville, sur une ligne régulière. On dit plutôt « bus ».|
AUTOMNE|Saison entre l'été et l'hiver, de septembre à décembre : les feuilles tombent. Époque des vendanges.|
AUTOROUTE|Route rapide à plusieurs voies, sans croisement ni feu, souvent à péage.|
AUTRICHE|Pays d'Europe centrale, pays des Alpes et de Mozart. Sa capitale est Vienne.|
AUTRUCHE|Plus grand oiseau du monde (jusqu'à 2,5 m), qui court très vite (70 km/h) mais ne vole pas. Mythe : elle cache sa tête dans le sable.|
AVALANCHE|Masse de neige qui se détache brusquement et dévale une pente de montagne. Au figuré : grande quantité.|
AVANT-GARDE|Mouvement artistique ou intellectuel novateur, qui précède son époque. Au sens militaire : troupe qui marche en tête.|
AVANT-PROPOS|Texte au début d'un livre, où l'auteur présente son œuvre. Synonyme de préface.|
AVANT-SCÈNE|Partie de la scène située devant le rideau, côté public. Désigne aussi certaines loges de théâtre.|
AVATAR|Personnage ou image qui représente un joueur ou un internaute en ligne. Dans l'hindouisme, incarnation d'un dieu.|
AVENTURE|Expérience inattendue et risquée, pleine de péripéties. Aussi : récit qui raconte de telles expériences.|
AVIDITÉ|Désir ardent et excessif de posséder ou d'obtenir quelque chose, argent, nourriture ou pouvoir.|
AVIGNON|Ville de Vaucluse, siège des papes au XIVe siècle, avec son palais et son pont Saint-Bénézet, célèbre pour son festival de théâtre.|
AVION|Appareil à ailes et à moteur qui vole dans les airs et transporte des passagers ou du fret.|
AVOCAT|Professionnel du droit qui conseille et défend ses clients devant la justice. Aussi : fruit à chair verte et onctueuse.|
AXIOME|Principe de départ, admis sans démonstration, sur lequel on construit un raisonnement, surtout en mathématiques.|
AZOTE|Gaz qui forme environ 78 % de l'air, de symbole N. Il est utilisé dans les engrais.|
BABORD|Côté gauche d'un navire quand on regarde vers l'avant (le côté droit est tribord). Sa couleur sur les cartes est le rouge.|
BABOUIN|Grand singe d'Afrique au museau allongé comme un chien, qui vit en troupes au sol.|
BACTÉRIE|Être vivant microscopique d'une seule cellule, sans noyau. Certaines causent des maladies, beaucoup sont utiles, comme celles du yaourt.|
BAGAGE|Valise, sac et autres affaires qu'on emporte en voyage. Aussi : ensemble de connaissances (bagage intellectuel).|
BAGDAD|Capitale de l'Irak, sur le Tigre, fondée au VIIIe siècle et célèbre au temps des Mille et Une Nuits.|
BAGUE|Anneau qu'on porte au doigt. La bague de fiançailles se donne en promesse de mariage.|
BAGUETTE|Pain long et fin, de forme allongée, emblème de la France. Aussi : petit bâton (baguette magique, de chef d'orchestre) ou baguettes asiatiques.|
BAKOU|Capitale de l'Azerbaïdjan, port sur la mer Caspienne, grande ville pétrolière.|
BALAI|Instrument à manche avec des brins, pour nettoyer le sol en poussant la poussière. Dans les contes, c'est le moyen de transport des sorcières.|
BALANÇOIRE|Siège suspendu par des cordes ou des chaînes, qui va et vient et que l'on balance. Aussi : planche en bascule.|
BALAYETTE|Petit balai à manche court qu'on utilise avec une pelle pour ramasser la poussière. Aussi : prise de judo qui fait tomber l'adversaire.|
BALCON|Plateforme en saillie sur la façade d'un immeuble, fermée par une balustrade. Au théâtre, galerie en hauteur.|
BALEINE|Plus grand animal du monde, mammifère marin qui respire par des évents. La baleine bleue mesure jusqu'à 30 m.|
BALI|Île d'Indonésie, surnommée « l'île des Dieux », réputée pour ses plages, ses temples et ses rizières.|
BALISTE|Machine de guerre antique : une sorte d'énorme arbalète lançant des flèches ou des pierres.|
BALLADE|Poème à forme fixe du Moyen Âge, ou chanson narrative. Aussi : morceau de musique romantique (les Ballades de Chopin). À ne pas confondre avec « balade », promenade.|
BALLON|Grosse balle gonflée d'air, pour jouer (foot, basket, volley). Aussi : montgolfière, verre à vin rond.|
BALZAC|Honoré de Balzac (1799-1850), romancier français, auteur de La Comédie humaine, immense ensemble de romans sur la société de son temps.|
BAMBOU|Plante géante de la famille des graminées, à tige creuse et très solide, très rapide à croître. C'est la nourriture du panda.|
BANAL|Sans originalité, ordinaire, qu'on rencontre partout.|
BANANE|Fruit jaune et allongé, à peau épaisse, riche en potassium, qui pousse en régimes sur les bananiers.|
BANDIT|Hors-la-loi qui vit de vols et de violences, souvent à l'écart de la société.|
BANGKOK|Capitale de la Thaïlande, grande ville animée, connue pour ses temples bouddhistes et ses marchés flottants.|
BANQUE|Établissement qui garde l'argent des clients, accorde des prêts et gère les comptes. Aussi : réserve (banque du sang).|
BANQUET|Grand repas de fête ou de cérémonie réunissant de nombreux convives.|
BANQUISE|Couche de glace formée par la congélation de l'eau de mer dans les régions polaires.|
BAR|Poisson de mer à chair fine, appelé aussi loup. Aussi : lieu où l'on boit, comptoir. Unité de pression.|
BARBACANE|Ouvrage fortifié placé devant la porte d'un château pour mieux la défendre.|
BAROMÈTRE|Instrument qui mesure la pression de l'air et permet de prévoir le temps. Au figuré : indicateur de l'opinion.|
BAROQUE|Style artistique du XVIIe siècle, riche en décors, en courbes et en mouvements. Au figuré : extravagant.|
BARRACUDA|Grand poisson de mer tropicale, au corps fuselé et aux dents très aiguës.|
BARREAU|Ensemble des avocats d'une ville, ou la profession d'avocat. Aussi : barre d'une grille.|
BAS-FOND|Zone de la mer ou d'un cours d'eau où l'eau est peu profonde. Au pluriel, quartiers pauvres et malfamés d'une ville.|
BAS-RELIEF|Sculpture qui ressort légèrement sur un fond plat, comme sur une frise de temple.|
BASALTE|Roche volcanique noire et dure, issue d'une lave refroidie, comme les orgues de basalte.|
BASE|Substance qui neutralise les acides, comme la soude ou le bicarbonate. Aussi : fondement, ou camp militaire.|
BASILIC|Herbe aromatique au parfum puissant, ingrédient du pistou et de la sauce pesto, très utilisée dans la cuisine italienne et provençale.|
BASKET|Sport d'équipe où l'on lance un ballon dans un panier suspendu à 3,05 m. Aussi : chaussure de sport.|
BASSE-COUR|Partie d'une ferme où l'on élève les volailles et les lapins : poules, canards, oies.|
BASSE-FOSSE|Cachot profond et obscur, creusé sous un château, où l'on enfermait les prisonniers.|
BASSINE|Grande cuvette ronde, peu profonde, pour laver ou faire cuire (confiture).|
BASSON|Instrument à vent en bois, à anche double, au son grave, qui ressemble à un gros tube plié en deux.|
BASTILLE|Forteresse-prison de Paris, prise par le peuple le 14 juillet 1789, événement symbole de la Révolution et de la Fête nationale.|
BASTINGAGE|Garde-corps ou rambarde qui entoure le pont d'un navire, pour empêcher de tomber à l'eau.|Les passagers se penchent au bastingage pour voir le port.
BASTION|Ouvrage de fortification qui dépasse de la muraille. Au figuré : ce qui défend avec force une cause.|
BATAILLE|Combat de grande ampleur entre deux armées. Aussi : lutte acharnée, comme la bataille d'oreillers.|
BATEAU|Véhicule qui flotte et navigue sur l'eau : voilier, ferry, péniche.|
BATTERIE|Appareil qui stocke de l'énergie électrique pour la restituer plus tard. En musique : ensemble des percussions d'un groupe.|
BAUDELAIRE|Charles Baudelaire (1821-1867), poète français, auteur des Fleurs du mal. Il a influencé toute la poésie moderne.|
BAUXITE|Roche rouge dont on extrait l'aluminium. Son nom vient des Baux-de-Provence, où elle fut découverte.|
BAYONNE|Ville du Pays basque français, connue pour son jambon, son chocolat et ses fêtes. La baïonnette y a été inventée.|
BEAU-FRÈRE|Mari de la sœur, ou frère du conjoint. Se dit aussi du mari de la sœur de son conjoint.|
BÉCASSE|Oiseau de forêt au très long bec droit, discret et nocturne, recherché des chasseurs.|
BÊCHE|Outil de jardinage à lame plate et manche droit, qu'on enfonce dans la terre avec le pied pour la retourner.|
BEFFROI|Tour d'une ville (surtout dans le Nord et en Belgique) qui abritait la cloche d'alarme et un guetteur. Symbole des libertés des villes au Moyen Âge, plusieurs sont classés à l'UNESCO.|
BÉGONIA|Plante d'ornement aux feuilles asymétriques et aux fleurs colorées, qu'on cultive en pot.|
BEIGNET|Morceau de pâte, souvent garni (fruits, légumes), plongé dans la friture. Le beignet de carnaval est sucré.|
BELETTE|Petit carnivore au corps très allongé, au pelage roux et blanc. Il chasse les campagnols.|
BELGIQUE|Pays d'Europe du Nord-Ouest, voisin de la France. Capitale : Bruxelles, aussi siège de l'Union européenne.|
BELGRADE|Capitale de la Serbie, à la jonction de la Save et du Danube.|
BÉLIER|Mâle de la brebis, aux grandes cornes spiralées. Aussi : machine de guerre pour enfoncer les portes, et signe du zodiaque.|
BELOTE|Jeu de cartes très populaire en France, qui se joue à deux contre deux avec 32 cartes. La « belote-rebelote » récompense le roi et la dame d'atout.|
BÉRET|Coiffure ronde, plate et sans bord, en feutre ou en laine. Typique du Pays basque et symbole traditionnel du Français.|
BERNE|Capitale fédérale de la Suisse, ville médiévale sur l'Aar, avec une fosse aux ours.|
BÉRYL|Minéral (silicate de béryllium et d'aluminium) dont l'émeraude et l'aigue-marine sont des variétés.|
BESANÇON|Préfecture du Doubs, en Franche-Comté, patrie de Victor Hugo et des frères Lumière, ville de l'horlogerie.|
BESTIAIRE|Recueil du Moyen Âge décrivant des animaux, réels ou imaginaires, et leur symbolique morale.|
BÉTON|Matériau de construction qui mélange du ciment, du sable, du gravier et de l'eau, et durcit en séchant.|
BETTERAVE|Racine rouge ou jaune à saveur sucrée. Elle se mange en salade et sert aussi à fabriquer du sucre.|
BEURRE|Matière grasse jaune tirée de la crème du lait en la barattant. On le tartine ou le fait fondre en cuisine.|
BEYROUTH|Capitale du Liban, grand port de la Méditerranée.|
BIARRITZ|Station balnéaire du Pays basque, sur l'Atlantique, réputée pour le surf et ses plages.|
BIBELOT|Petit objet décoratif qu'on pose sur un meuble, sans grande valeur.|
BIBLIOTHÈQUE|Lieu où l'on peut consulter ou emprunter des livres. Aussi : meuble à étagères pour les ranger.|
BIENFAIT|Acte qui rend service à quelqu'un, ou effet positif de quelque chose : les bienfaits du sport.|
BIÈRE|Boisson alcoolisée obtenue par fermentation de céréales (orge) parfumées au houblon.|
BIJOU|Objet de parure précieux : bague, collier, bracelet. Un « bijou » désigne aussi quelque chose de très réussi.|
BILAN|Document comptable qui résume la situation d'une entreprise (ce qu'elle possède et doit). Aussi : résultat d'une période ou d'un événement.|
BILLARD|Jeu où l'on frappe des boules avec une queue sur une table recouverte de tissu vert, à six trous (pool) ou sans trous.|
BILLET|Titre qui donne droit de voyager ou d'entrer (billet de train, de cinéma). Aussi : papier-monnaie, ou court message.|
BINAIRE|Système de numération à deux chiffres seulement, 0 et 1, qui est le langage de base des ordinateurs.|
BIOGRAPHIE|Récit de la vie d'une personne, écrit par quelqu'un d'autre. Quand c'est la personne qui l'écrit, c'est une autobiographie.|
BIOLOGIE|Science du vivant : étude des êtres vivants, de leur fonctionnement et de leur évolution.|
BIOMASSE|Ensemble de la matière vivante, ou des déchets d'origine végétale ou animale, utilisée pour fabriquer de l'énergie.|
BIRMANIE|Pays d'Asie du Sud-Est, aussi appelé Myanmar, entre l'Inde et la Thaïlande.|
BISCUIT|Gâteau sec, croquant, qui se conserve. Aussi : porcelaine non vernissée.|
BISON|Grand bovidé sauvage aux épaules bossues et à la tête massive, qui vivait en troupeaux dans les prairies américaines.|
BLAIREAU|Mammifère nocturne trapu, au museau rayé de noir et blanc, qui vit dans un terrier. Aussi : pinceau de rasage.|
BLÂME|Reproche sévère. Aussi : sanction disciplinaire.|
BLANC|Couleur de la neige et du lait. Aussi : espace vide dans un texte.|
BLASON|Ensemble de signes et de figures qui forment les armoiries d'une famille ou d'une ville, dessinées sur un écu.|
BLEU|Couleur du ciel par temps clair et de la mer. Aussi : hématome (avoir un bleu).|
BLEUET|Fleur bleue des champs de blé, au cœur de la plaine. Symbole de mémoire des anciens combattants en France, le 11 novembre.|
BLOCUS|Encerclement d'un pays ou d'une ville pour la couper de tout approvisionnement. Napoléon décréta le « blocus continental » contre l'Angleterre.|
BLOUSON|Veste courte et ample, serrée à la taille, souvent en cuir ou en tissu épais.|
BOCAL|Récipient en verre à large ouverture, avec un couvercle, pour conserver des aliments ou des poissons.|
BOGOTA|Capitale de la Colombie, située à plus de 2 600 m d'altitude dans les Andes.|
BOIS|Matière dure tirée du tronc et des branches des arbres. Aussi : petite forêt.|
BOISSON|Liquide qu'on avale pour se désaltérer : eau, jus, soda, thé, vin.|
BOLCHEVIK|Révolutionnaire russe de la tendance de Lénine, qui prit le pouvoir en 1917. Le mot signifie « majoritaire » en russe.|
BOLIVIE|Pays d'Amérique du Sud sans accès à la mer, dans les Andes, dont La Paz est le siège du gouvernement.|
BONBON|Petite friandise sucrée, dure, molle ou gélifiée, qu'on suce ou croque.|
BONHEUR|État de satisfaction profonde, de joie durable. Aussi : chance (« porter bonheur »).|
BONNE FOI|Sincérité, absence d'intention de tromper. « De bonne foi » : en croyant sincèrement être dans son droit.|
BONNET|Coiffure de laine ou de tissu qui couvre la tête et parfois les oreilles, contre le froid. Aussi : partie d'un soutien-gorge.|
BORDEAUX|Grand port fluvial de la Gironde, sur la Garonne. Appelée « le port de la Lune » à cause de la forme du fleuve, elle est la capitale des vins.|
BORE|Élément chimique de numéro 5 (symbole B). On le trouve dans l'acide borique, le verre résistant à la chaleur et certains engrais.|
BORNÉO|Troisième plus grande île du monde, partagée entre l'Indonésie, la Malaisie et Brunei. Elle abrite une forêt tropicale et des orangs-outans.|
BOSS|Dans un jeu vidéo, ennemi puissant qu'il faut vaincre à la fin d'un niveau. Aussi : patron, en anglais.|
BOTSWANA|Pays d'Afrique australe, sans accès à la mer, célèbre pour le delta de l'Okavango et ses éléphants. Sa capitale est Gaborone.|
BOTTE|Chaussure montante qui couvre le pied et la jambe, souvent en caoutchouc ou en cuir. Aussi : paquet de fleurs ou de légumes.|
BOUCHE|Ouverture du visage, avec les dents et la langue, qui sert à manger, parler et respirer.|
BOUCHER|Commerçant qui prépare et vend de la viande.|
BOUCLE|Anneau pour fermer une ceinture ou des chaussures. Aussi : spirale de cheveux, ou courbe fermée sur elle-même.|
BOUCLIER|Arme défensive qu'on tient devant soi pour parer les coups. Au figuré : ce qui protège.|
BOUGIE|Cylindre de cire avec une mèche, qui éclaire en brûlant. Aussi : pièce d'un moteur à essence qui allume le mélange.|
BOUILLOIRE|Récipient muni d'un bec, qui sert à chauffer de l'eau pour les infusions, le thé ou le café.|
BOUILLON|Liquide obtenu en faisant cuire de la viande ou des légumes dans de l'eau. Aussi : bulles d'un liquide qui bout.|
BOULANGER|Artisan qui fabrique et vend du pain, des baguettes et des viennoiseries.|
BOULEAU|Arbre à écorce blanche qui se décolle en lamelles, aux feuilles légères et frémissantes.|
BOUQUETIN|Chèvre sauvage de montagne, mâle aux grandes cornes recourbées, qu'on voit dans les Alpes.|
BOURDON|Gros insecte velu, proche de l'abeille. Aussi : grosse cloche au son grave, ou erreur de typographie (mot oublié).|
BOURGADE|Petit bourg, gros village ou petite ville de campagne.|
BOURGEOIS|Au Moyen Âge, habitant d'une ville qui y vit de son commerce ; aujourd'hui, personne de milieu aisé aux valeurs traditionnelles.|
BOURGEOISIE|Classe sociale des habitants des villes qui vivent du commerce, de l'industrie ou de professions libérales. Elle a pris de l'importance après la Révolution française.|
BOURRASQUE|Coup de vent violent et soudain, souvent accompagné de pluie, qui dure peu.|
BOURSE|Marché où l'on achète et vend des actions et des titres financiers. Aussi : petit porte-monnaie, ou aide financière aux étudiants.|
BOUSSOLE|Instrument avec une aiguille aimantée qui indique toujours le nord magnétique, pour s'orienter.|
BOUTEILLE|Récipient à col étroit (verre ou plastique), qui contient des boissons.|
BOUTON D'OR|Petite fleur sauvage des prés, à pétales jaune vif et brillants, qui pousse au printemps. Elle est toxique pour le bétail.|
BOUTON|Petite pièce ronde qui sert à fermer un vêtement. Aussi : bouton d'acné, de fleur, ou commande sur un appareil.|
BOUVREUIL|Petit oiseau des bois, au ventre rouge vif chez le mâle et à la calotte noire.|
BOXE|Sport de combat où deux adversaires se frappent à coups de poing, avec des gants, pendant des reprises.|
BRAS|Membre du corps qui va de l'épaule à la main, avec le coude au milieu.|
BREBIS|Femelle du mouton, qui donne de la laine, du lait et des agneaux. Le fromage de brebis : roquefort.|
BRÉSIL|Plus grand pays d'Amérique du Sud, le seul où l'on parle portugais. Carnaval de Rio ; capitale : Brasilia.|
BREST|Grand port du Finistère, en Bretagne, base de la marine nationale, à l'extrémité ouest de la France. Reconstruit après la guerre.|
BRETAGNE|Région de l'ouest de la France, célèbre pour ses côtes, ses menhirs, ses crêpes et sa culture celtique.|
BRETELLE|Bande élastique qui passe sur les épaules pour tenir un pantalon. Aussi : portion de route qui relie deux voies.|
BRIÈVETÉ|Qualité de ce qui est court, que ce soit en durée ou en paroles.|
BRIGANTIN|Ancien navire à voiles à deux mâts, rapide et maniable, utilisé notamment par les pirates.|
BRIOCHE|Pâtisserie moelleuse et sucrée à base de pâte levée, d'œufs et de beurre.|
BRISE|Vent léger et doux, comme celui qui souffle de la mer vers la terre dans la journée.|
BROCHET|Grand poisson d'eau douce, carnassier, au long museau en bec de canard et aux nombreuses dents. Il se pêche en rivière.|
BROCHETTE|Petite tige sur laquelle on enfile des morceaux de viande ou de légumes pour les griller.|
BROCOLI|Légume vert qui ressemble à un petit arbre, de la famille du chou. Riche en vitamines.|
BRONCHE|Conduit qui amène l'air de la trachée vers chaque poumon, et qui se ramifie en tubes plus fins. La bronchite est son inflammation.|
BRONZE|Alliage de cuivre et d'étain, qui a donné son nom à l'âge du bronze. Utilisé pour les statues et les cloches.|
BROSSE|Outil à poils pour nettoyer, coiffer ou peindre : brosse à dents, brosse à cheveux.|
BROUETTE|Petit chariot à une roue et deux bras, qu'on pousse pour transporter de la terre ou des matériaux.|
BROUILLARD|Nuage très bas, composé de fines gouttelettes d'eau, qui réduit la visibilité.|
BRUGES|Ville de Flandre (Belgique), aux canaux et aux façades médiévales, surnommée « la Venise du Nord ».|
BRUIT|Son désagréable ou fort, gênant. Aussi : rumeur qui circule.|
BRUXELLES|Capitale de la Belgique et siège de l'Union européenne, dans le centre du pays. Célèbre pour son Manneken-Pis et ses gaufres.|
BRUYÈRE|Arbrisseau des landes aux petites fleurs roses ou violettes. Pipe en « bruyère » : fabriquée dans sa racine.|
BUCOLIQUE|Qui évoque la vie champêtre et paisible des bergers.|Un paysage bucolique de prés et de ruisseaux.
BUDAPEST|Capitale de la Hongrie, formée par Buda et Pest, de chaque côté du Danube.|
BUDGET|Prévision des recettes et des dépenses d'un foyer, d'une entreprise ou d'un État sur une période.|
BUFF|Dans un jeu vidéo, bonus temporaire ou amélioration d'un personnage. Le contraire est le nerf.|
BUFFLE|Bovin massif d'Asie ou d'Afrique, aux cornes recourbées, qu'on utilise parfois pour les travaux des champs. La mozzarella est faite avec son lait.|
BUG|Défaut dans un programme qui le fait mal fonctionner. Le mot anglais veut dire « insecte ».|
BUISSON|Touffe d'arbustes serrés, parfois épineux, comme les ronces. Au figuré : « battre les buissons ».|
BULGARIE|Pays des Balkans bordé par la mer Noire. Sa capitale est Sofia.|
BUS|Grand véhicule à moteur qui transporte de nombreux passagers sur une ligne régulière en ville. Abréviation d'autobus.|
BUSARD|Rapace des plaines et des marais, au vol bas, qui chasse petits rongeurs et oiseaux.|
BUSTE|Sculpture qui représente la tête et le haut du torse. Aussi : poitrine d'une femme.|
BUT|Objectif visé. Au sport, point marqué en envoyant le ballon dans les cages. Aussi : les cages elles-mêmes.|
BYZANCE|Ancienne ville grecque, devenue Constantinople puis Istanbul. Elle a donné son nom à l'Empire byzantin, héritier de l'Empire romain d'Orient.|
CABESTAN|Treuil à axe vertical, qui sert à lever l'ancre ou à tirer de lourds cordages sur un bateau.|
CACAHUÈTE|Graine d'une plante qui pousse sous terre, vendue grillée et salée, qu'on grignote à l'apéritif. Aussi : beurre de cacahuète.|
CACHALOT|Grand cétacé à tête carrée, qui plonge très profond pour chasser les calmars. Il porte des dents sur la mâchoire inférieure.|
CACTUS|Plante grasse des régions arides, couverte d'épines, qui stocke l'eau dans sa tige.|
CADASTRE|Registre public qui décrit chaque terrain d'une commune (plan, surface, propriétaire). Il sert notamment à calculer l'impôt foncier.|
CADEAU|Objet qu'on offre à quelqu'un pour lui faire plaisir, à Noël, pour un anniversaire…|
CAEN|Ville de Normandie où vécut Guillaume le Conquérant, qui y fit construire une abbaye. Elle abrite le Mémorial pour la paix.|
CAFARD|Insecte brun aplati, au corps luisant, qui vit dans les endroits sombres et humides, et envahit les cuisines. Familier : avoir le cafard : être triste.|
CAFÉ CRÈME|Boisson chaude faite de café et de lait, qu'on sert dans un grand verre ou une tasse.|
CAFÉ NOIR|Café servi sans lait ni crème, juste avec ou sans sucre.|
CAFÉ|Boisson chaude, amère, tirée de graines torréfiées du caféier. Aussi : lieu où l'on boit.|
CAFETIÈRE|Appareil qui prépare le café en faisant passer de l'eau chaude à travers le café moulu. Aussi : récipient pour servir le café.|
CAHIER|Assemblage de feuilles reliées dans une couverture, pour écrire ou dessiner, surtout à l'école.|
CAILLE|Petit oiseau trapu de la famille des perdrix, élevé pour sa chair et ses œufs. « Mignonne comme une caille ».|
CAIMAN|Reptile proche du crocodile, d'Amérique centrale et du Sud.|
CALAMAR|Mollusque marin allongé, à dix bras munis de ventouses, qu'on mange en rondelles frites ou farci. On dit aussi calmar.|
CALAME|Roseau taillé en pointe, utilisé comme plume dans l'Antiquité et en Orient pour écrire à l'encre.|
CALCAIRE|Roche formée de calcaire (carbonate de calcium), souvent blanche. Elle dépose du tartre dans les bouilloires.|
CALCITE|Minéral formé de carbonate de calcium, principal constituant du calcaire et du marbre.|
CALCIUM|Minéral essentiel aux os et aux dents, abondant dans le lait et les produits laitiers.|
CALCUL|Opération sur les nombres : addition, soustraction, multiplication, division. Aussi : caillou formé dans un organe (calcul rénal).|
CALE|Partie inférieure d'un bateau, où l'on stocke la cargaison. Aussi : pièce qu'on glisse sous un objet pour le caler.|
CALLIGRAMME|Poème dont les lettres sont disposées pour former un dessin en rapport avec le sujet (une tour, une pluie…). Apollinaire les a rendus célèbres.|
CALME|Absence d'agitation ou de bruit. Aussi : sang-froid, maîtrise de soi.|
CALORIE|Unité d'énergie fournie par les aliments. Un excès de calories non dépensées est stocké sous forme de graisse.|
CAMBODGE|Pays d'Asie du Sud-Est où se trouvent les temples d'Angkor. Capitale : Phnom Penh.|
CAMÉE|Pierre fine à plusieurs couches de couleurs, taillée en relief : le motif se détache en clair sur un fond sombre. On en fait des broches et des bijoux.|
CAMÉLÉON|Reptile aux yeux mobiles qui peut changer de couleur et capture ses proies avec sa langue. Au figuré : personne qui change d'avis selon les circonstances.|
CAMÉLIA|Arbuste à belles fleurs roses, rouges ou blanches, qui fleurit en hiver ou au printemps. « La Dame aux camélias » est un roman de Dumas fils.|
CAMÉRA|Appareil qui enregistre des images animées : au cinéma, à la télé, en surveillance, ou sur un téléphone.|
CAMILLE|Camille Claudel (1864-1943), sculptrice française, élève et compagne de Rodin, puis artiste à part entière.|
CAMION|Gros véhicule à moteur pour transporter des marchandises lourdes.|
CAMPER|Dans un jeu de tir, rester caché au même endroit pour surprendre les adversaires, au lieu de se déplacer.|
CAMUS|Albert Camus (1913-1960), écrivain français, auteur de L'Étranger et de La Peste. Prix Nobel de littérature en 1957.|
CANADA|Deuxième plus grand pays du monde, en Amérique du Nord. Sa feuille d'érable est son emblème. Capitale : Ottawa.|
CANAPÉ|Siège long et confortable pour plusieurs personnes. Aussi : petit toast garni, servi à l'apéritif.|
CANARD|Oiseau à bec plat et à pattes palmées, qui nage et cancane. Aussi : fausse nouvelle, ou morceau de sucre trempé.|
CANARI|Petit oiseau d'ornement au plumage jaune, qu'on élève pour son chant, originaire des îles Canaries.|
CANDEUR|Pureté d'âme qui rend naïf et sincère, qui ne soupçonne pas le mal.|
CANICULE|Période de très forte chaleur, de plusieurs jours, de jour comme de nuit. Le mot vient de Canicula, la « petite chienne », nom latin de l'étoile Sirius.|
CANNELLE|Épice brune venue de l'écorce d'un arbre, vendue en bâtons ou en poudre. Elle parfume les pâtisseries et le vin chaud.|
CANNES|Ville de la Côte d'Azur, célèbre pour son festival de cinéma, avec la Palme d'or, chaque mois de mai.|
CANTATE|Œuvre musicale composée pour une ou plusieurs voix avec un orchestre, souvent religieuse. Bach en a écrit plus de deux cents.|
CANYON|Vallée profonde aux parois abruptes, creusée par un cours d'eau dans un plateau. Le Grand Canyon est aux États-Unis.|
CAP|Pointe de terre qui avance dans la mer. Aussi : direction suivie par un bateau, ou diplôme professionnel (CAP).|
CAPITAL|Somme d'argent investie ou prêtée, qui produit des intérêts. Aussi : très important, ou ville principale (capitale).|
CAPITALISME|Système économique fondé sur la propriété privée des entreprises et la recherche du profit, où les prix se fixent par le marché.|
CAPRICE|Désir soudain et passager, souvent sans raison. Aussi : enfant qui fait un caprice, et œuvre musicale libre.|
CAPTEUR|Appareil qui mesure une grandeur (température, lumière, mouvement) et la transforme en signal électrique. Ton téléphone en contient plusieurs.|
CAPUCINE|Fleur orangée, jaune ou rouge, dont les feuilles et les fleurs se mangent en salade, au goût poivré.|
CARACAS|Capitale du Venezuela, entourée de montagnes.|
CARAFE|Récipient en verre avec un col étroit et sans anse, pour servir de l'eau ou du vin à table.|
CARAMEL|Sucre chauffé jusqu'à devenir doré et brun, utilisé pour napper des desserts. Aussi : bonbon mou.|
CARAVELLE|Navire à voiles léger et rapide du XVe siècle, utilisé par les grands explorateurs, comme Christophe Colomb.|
CARBONE|Élément chimique de symbole C, présent dans tous les êtres vivants. Le diamant et le graphite en sont des formes pures.|
CARBURANT|Combustible qui alimente un moteur : essence, gazole, éthanol, hydrogène.|
CARCASSONNE|Ville de l'Aude célèbre pour sa cité médiévale fortifiée, inscrite au patrimoine mondial de l'Unesco.|
CARDIFF|Capitale du pays de Galles, port sur la mer d'Irlande.|
CARDIOLOGUE|Médecin spécialiste du cœur et des vaisseaux sanguins.|
CARÈNE|Partie immergée de la coque d'un bateau. « Caréner » un bateau, c'est la nettoyer et l'entretenir.|
CARILLON|Ensemble de cloches accordées qui jouent des mélodies. Aussi : horloge qui sonne les heures avec une mélodie.|
CAROTTE|Racine orangée croquante, riche en vitamine A, qu'on mange crue ou cuite. Les lapins l'adorent.|
CARPE|Poisson d'eau douce, vivant en étang ou en rivière, aux écailles dorées. « Muet comme une carpe » : très silencieux.|
CARRÉ|Figure à quatre côtés égaux et quatre angles droits. En mathématiques, le carré d'un nombre est ce nombre multiplié par lui-même.|
CARREFOUR|Endroit où plusieurs routes se croisent. Au figuré : point de rencontre.|
CARTABLE|Sac rigide ou souple que portent les écoliers pour leurs livres et cahiers.|
CARTHAGE|Cité antique fondée par les Phéniciens près de l'actuelle Tunis, grande rivale de Rome. Rome la détruisit en 146 av. J.-C.|
CARTOUCHE|Cadre ornemental qui entoure une inscription. Dans l'Égypte antique, ovale qui encadre le nom d'un pharaon. Autre sens : étui d'une munition.|
CASABLANCA|Plus grande ville du Maroc, port de l'Atlantique, avec une immense mosquée, celle de Hassan II. Titre d'un film célèbre.|
CASCADE|Chute d'eau naturelle, quand un cours d'eau tombe d'un relief. Au figuré : suite rapide d'événements.|
CASQUE|Coiffure rigide qui protège la tête (moto, chantier, vélo). Aussi : appareil à écouteurs pour écouter de la musique.|
CASQUETTE|Coiffure à visière, en tissu souple, pour se protéger du soleil.|
CASSATION|Plus haute juridiction en France : la Cour de cassation ne rejuge pas les faits, mais vérifie que la loi a été bien appliquée.|
CASSE-CROÛTE|Repas léger et rapide, pris sur le pouce. À l'origine, ce qui sert à « casser la croûte » du pain.|
CASSE-PIEDS|Personne ennuyeuse, importune, qui dérange. Se dit aussi d'une situation lassante.|
CASSE-TÊTE|Problème très difficile à résoudre ; jeu de patience ou de logique. Au sens propre, arme.|
CASSEROLE|Ustensile de cuisine rond, profond, à manche (la queue), pour cuire des aliments dans l'eau ou une sauce.|
CASSIOPÉE|Constellation en forme de W ou de M, du ciel du nord. Dans la mythologie, reine orgueilleuse d'Éthiopie.|
CASSOULET|Plat mijoté de haricots blancs, de saucisse de Toulouse, de confit de canard et de porc. Spécialité du Sud-Ouest.|
CASTOR|Rongeur aquatique à queue plate qui construit des barrages en abattant des arbres avec ses dents. Aussi : une étoile des Gémeaux.|
CATACOMBES|Galeries souterraines où l'on enterrait les morts, comme à Rome ou à Paris.|
CATALYSEUR|Substance qui accélère une réaction chimique sans être consommée. Au figuré : ce qui déclenche ou accélère un changement.|
CATAPULTE|Machine de guerre ancienne qui lançait de lourds projectiles. Aussi : dispositif qui lance un avion depuis un porte-avions.|
CATHARSIS|Purification des émotions (peur, pitié) que le spectacle tragique provoquerait chez le spectateur, selon Aristote. Aujourd'hui : soulagement émotionnel.|
CATHODE|Électrode négative d'un appareil, par où le courant sort.|
CAUCASE|Chaîne de montagnes entre la mer Noire et la mer Caspienne, qui sépare traditionnellement l'Europe et l'Asie.|
CAUSTIQUE|Qui critique avec ironie et mordant, de façon piquante. En chimie : qui brûle ou ronge.|
CAUTION|Garantie donnée par quelqu'un qui s'engage à payer à la place d'une autre personne si elle ne le fait pas. Aussi : somme déposée en garantie, comme pour un logement.|
CAVE|Pièce située sous une maison, au sous-sol, où l'on garde des bouteilles ou des réserves.|
CAVERNE|Grande cavité naturelle dans la roche, ouverte vers l'extérieur. L'homme préhistorique s'y abritait.|
CÈDRE|Grand conifère majestueux, au bois parfumé et très résistant. Le cèdre du Liban est le symbole du pays.|
CEINTURE|Bande de cuir ou de tissu qu'on serre à la taille. Au judo, bande colorée qui indique le niveau.|
CÉLERI|Légume dont on mange les côtes (célerie en branches) ou la racine (céleri-rave), au goût anisé.|
CÉLÉRITÉ|Grande rapidité dans l'action ou l'exécution.|
CELLULE|Plus petite unité vivante : tout être vivant est fait de cellules. Aussi : petite pièce d'une prison, d'un monastère ou d'une ruche.|
CELLULOSE|Substance qui forme la paroi des cellules des plantes. C'est le principal constituant du bois, du coton et du papier.|
CENDRIER|Petit récipient où l'on dépose les cendres et les mégots de cigarette.|
CÉNOTAPHE|Tombeau élevé à la mémoire d'un mort, mais qui ne contient pas son corps.|
CENTRALE|Usine qui produit de l'électricité : nucléaire, thermique, hydraulique ou solaire.|
CERBÈRE|Chien monstrueux à trois têtes qui gardait l'entrée des Enfers dans la mythologie grecque. Par extension : gardien intraitable.|
CERCLE|Ligne courbe fermée dont tous les points sont à égale distance du centre. Aussi : groupe de personnes.|
CERF-VOLANT|Jouet fait d'une toile tendue sur une armature, qu'on retient par une ficelle et que le vent fait voler. Aussi : gros insecte à longues mandibules.|
CERF|Grand mammifère des forêts dont le mâle porte des bois qui tombent et repoussent chaque année. La femelle est la biche.|
CERISE|Petit fruit rouge à noyau et à longue queue, du cerisier, qui mûrit en été.|
CERVANTÈS|Miguel de Cervantès (1547-1616), écrivain espagnol, auteur de Don Quichotte.|
CERVEAU|Organe protégé par le crâne, qui commande le corps et permet de penser, de sentir et de se souvenir.|
CÉSAR|Jules César (100-44 av. J.-C.), général et homme politique romain, qui conquit la Gaule. Il fut assassiné aux ides de mars (15 mars). Aussi : récompense du cinéma français.|
CÉVENNES|Montagnes du sud-est du Massif central, au relief de vallées étroites, célèbres pour la guerre des Camisards et Stevenson.|
CEYLAN|Ancien nom du Sri Lanka, l'île au sud de l'Inde. Il a donné son nom à un thé célèbre.|
CÉZANNE|Paul Cézanne (1839-1906), peintre français de Provence, précurseur du cubisme, célèbre pour ses natures mortes et la montagne Sainte-Victoire.|
CHACAL|Mammifère sauvage proche du loup, qui se nourrit de proies et de charognes, d'Afrique et d'Asie.|
CHAISE|Siège à dossier et sans accoudoirs, pour une personne.|
CHALEUR|Énergie qui fait monter la température, ou sensation de chaud. Au figuré : ardeur, enthousiasme.|
CHALUTIER|Bateau de pêche qui traîne un grand filet en forme de poche, le chalut, sur le fond ou entre deux eaux.|
CHAMBELLAN|Officier de la cour chargé de la chambre du roi, puis de l'étiquette et des cérémonies.|
CHAMBÉRY|Ville de Savoie, ancienne capitale des ducs de Savoie, aux portes des Alpes.|
CHAMBRANLE|Encadrement d'une porte, d'une fenêtre ou d'une cheminée.|
CHAMEAU|Grand animal du désert, à deux bosses (le dromadaire n'en a qu'une), qui peut rester longtemps sans boire.|
CHAMOIS|Antilope de montagne agile, aux petites cornes recourbées, qui vit dans les Alpes et les Pyrénées. Aussi : peau souple pour essuyer.|
CHAMP|Terre cultivée ou destinée à l'agriculture. Aussi : domaine d'activité (champ de recherche).|
CHAMPAGNE|Vin blanc pétillant produit en Champagne, dans le nord-est de la France, servi lors des fêtes. Seul le vin de cette région porte ce nom.|
CHAMPIGNON|Organisme qui n'est ni une plante ni un animal, comme le cèpe ou la girolle. Attention : certains sont mortels, il ne faut jamais en cueillir sans expert.|
CHAMPION|Vainqueur d'une compétition sportive. Aussi : personne exceptionnelle dans un domaine.|
CHANCE|Hasard favorable : être au bon endroit au bon moment, sans l'avoir cherché. Synonyme : veine.|
CHANCELIER|Haut dignitaire, ministre. En Allemagne et en Autriche, c'est le chef du gouvernement.|
CHANDELIER|Support à plusieurs branches pour des bougies. Aussi : fabricant de chandelles.|
CHANOINE|Prêtre membre du « chapitre » qui assiste l'évêque d'une cathédrale.|
CHANT|Mélodie produite avec la voix. Aussi : manière de chanter, ou cri d'un oiseau.|
CHANTEUR|Personne qui chante, par profession ou par plaisir.|
CHANTILLY|Crème fouettée et sucrée, qui garnit gâteaux et fraises. Ville de l'Oise, célèbre pour son château.|
CHAPEAU|Coiffure avec ou sans bord, qu'on met sur la tête. Au figuré : « Chapeau ! » : bravo.|
CHAPITRE|Chacune des grandes parties d'un livre, souvent numérotée et titrée. Au figuré : période de la vie.|
CHARBON|Roche noire combustible, issue de végétaux fossilisés, utilisée comme énergie. Aussi : charbon de bois pour le barbecue.|
CHARCUTERIE|Ensemble des produits à base de viande de porc : jambon, saucisson, pâté, rillettes. Aussi : magasin qui les vend.|
CHARENTE|Fleuve de l'ouest de la France qui se jette dans l'Atlantique. Il donne son nom à deux départements et à la région du cognac.|
CHARLEMAGNE|Roi des Francs, devenu empereur d'Occident, couronné à Rome en l'an 800. Il a fondé des écoles et réformé l'administration.|
CHARME|Arbre de nos forêts, aux feuilles dentelées et au tronc cannelé, proche du noisetier.|
CHARNIÈRE|Pièce de métal à deux parties articulées, qui permet à une porte ou un couvercle de pivoter. Au figuré : moment de transition.|
CHARTE|Texte fondamental qui fixe des droits ou des règles, comme la charte d'un forum. Au Moyen Âge, acte écrit qui accorde des droits.|
CHARTRES|Ville d'Eure-et-Loir, célèbre pour sa cathédrale gothique et ses vitraux bleus. Le labyrinthe est tracé sur le sol de la nef.|
CHAT BOTTÉ|Conte de Charles Perrault où un chat rusé, portant des bottes, fait la fortune de son jeune maître, un meunier.|
CHAT|Petit félin domestique, qui ronronne, chasse les souris et s'étire au soleil. Son petit est le chaton.|
CHÂTAIGNIER|Grand arbre qui donne les châtaignes. Ne pas confondre avec le marronnier, dont les marrons ne se mangent pas.|
CHÂTEAU|Grande demeure fortifiée au Moyen Âge, résidence d'un seigneur, ou grand palais plus tard (Versailles). « Château de cartes » : fragile.|
CHÂTELAIN|Seigneur qui possédait un château au Moyen Âge, ou propriétaire d'un château.|
CHAUFFEUR|Personne qui conduit un véhicule, comme un bus ou un taxi. Aussi : personne employée pour conduire une voiture.|
CHAUSSETTE|Vêtement qui couvre le pied et le bas de la jambe, porté dans les chaussures.|
CHAUSSURE|Article d'habillement qu'on porte aux pieds : basket, botte, mocassin, sandale.|
CHEMISE|Vêtement du haut du corps, avec des manches et un col, qui se boutonne sur le devant.|
CHÊNE|Grand arbre au bois dur, aux feuilles lobées et aux glands. Il vit parfois plus de 500 ans.|
CHENILLE|Larve du papillon, au corps mou en anneaux, qui se transforme ensuite en chrysalide. Aussi : tissu doux, ou véhicule à bandes.|
CHEVAL|Grand animal à crinière et à sabots, domestiqué depuis longtemps pour monter, tirer et courser. Sa femelle est la jument.|
CHEVALET|Support à trois pieds sur lequel le peintre pose sa toile. Aussi : pièce d'un violon qui soutient les cordes.|
CHEVALIER|Noble du Moyen Âge, soldat à cheval qui suivait un code d'honneur : la chevalerie. Aussi : membre d'un ordre (chevalier de la Légion d'honneur).|
CHEVEU|Poil qui pousse sur la tête de l'être humain. On en a environ 100 000.|
CHÈVRE|Animal de ferme qui fournit un lait dont on fait du fromage. Son mâle est le bouc, son petit le chevreau.|
CHEVREUIL|Petit cervidé de nos forêts, au pelage roux ou brun, dont le mâle porte de petits bois. Son petit est le faon.|
CHEZ-SOI|Lieu où l'on habite, le domicile personnel, qu'on considère comme à soi. « Se sentir chez soi ».|
CHIEN|Animal domestique qui aboie, descendant du loup. On l'appelle « le meilleur ami de l'homme ». Il existe des centaines de races.|
CHIFFRE|Signe qui sert à écrire les nombres : 0, 1, 2, 3, 4, 5, 6, 7, 8, 9. Aussi : montant.|
CHILI|Pays d'Amérique du Sud, très long et étroit, entre les Andes et l'océan Pacifique. Capitale : Santiago. À ne pas confondre avec chili, plat épicé.|
CHIMÈRE|Monstre de la mythologie, mélange de lion, de chèvre et de serpent. Au figuré : rêve irréalisable, illusion.|
CHIMÉRISME|Présence chez un même individu de cellules ou de tissus d'origines génétiques différentes, par exemple après une greffe.|
CHIMIE|Science qui étudie la composition de la matière et ses transformations, les réactions entre substances.|
CHIMPANZÉ|Grand singe africain très proche de l'homme (98 % de gènes en commun), qui sait se servir d'outils.|
CHINCHILLA|Petit rongeur des Andes, à la fourrure extrêmement douce et dense.|
CHINE|Pays le plus peuplé d'Asie avec 1,4 milliard d'habitants, doté de la Grande Muraille. Capitale : Pékin.|
CHIPS|Fines rondelles de pomme de terre frites et salées, qu'on grignote. Mot anglais qui signifie « copeaux ».|
CHIRURGIE|Soin qui consiste à opérer le corps avec des instruments : retirer, réparer, remplacer un organe.|
CHLORE|Gaz verdâtre, très réactif, de symbole Cl. Il désinfecte l'eau des piscines et entre dans le sel de cuisine (chlorure de sodium).|
CHOCOLAT|Aliment fait à partir des fèves de cacao broyées et sucrées, en tablette ou à boire.|
CHOLESTÉROL|Graisse présente dans le sang, utile en petite quantité. En excès, elle peut boucher les artères.|
CHÔMAGE|Situation des personnes sans emploi qui cherchent un travail. Aussi : allocation versée aux chômeurs.|
CHORALE|Groupe de personnes qui chantent ensemble, souvent à plusieurs voix.|
CHORIZO|Saucisson espagnol épicé au paprika, rouge orangé.|
CHOU-FLEUR|Légume à grosse tête blanche formée de petits bouquets, de la famille du chou. Cuit en gratin, en purée ou à la vapeur.|
CHOU|Légume à feuilles serrées en boule (chou blanc, rouge, chou de Bruxelles). Aussi : mot tendre (« mon chou »), ou pâtisserie (chou à la crème).|
CHOUCAS|Petit corbeau gris et noir qui niche dans les cheminées, les falaises ou les clochers.|
CHOUCROUTE|Chou blanc émincé et fermenté dans de l'eau salée, qu'on sert chaud avec de la charcuterie. Spécialité alsacienne.|
CHOUETTE|Oiseau de proie nocturne de petite taille, aux yeux ronds et fixes, sans aigrettes (contrairement au hibou). Familier : très bien.|
CHROMOSOME|Structure en bâtonnet, située dans le noyau des cellules, faite d'ADN enroulé et porteuse des gènes. L'être humain en a 46, soit 23 paires.|
CHRONOMÈTRE|Montre de très haute précision. Les chronomètres de marine, au XVIIIe siècle, ont permis de calculer la longitude en mer en gardant l'heure du port de départ.|
CHYPRE|Île de la Méditerranée orientale, divisée entre une partie grecque et une partie turque.|
CIBORIUM|Dais de pierre ou de bois placé au-dessus d'un autel. Désigne aussi le vase qui contient les hosties.|
CIBOULETTE|Herbe aromatique aux fines tiges vertes creuses, au goût d'oignon doux. On la coupe sur les omelettes et les salades.|
CIDRE|Boisson alcoolisée pétillante, issue de la fermentation du jus de pomme. Spécialité de Bretagne et de Normandie.|
CIGALE|Insecte aux ailes transparentes dont le mâle produit un chant strident l'été. Dans la fable, elle chante tout l'été au lieu de faire des provisions.|
CIGOGNE|Grand oiseau échassier au bec rouge, qui niche sur les toits et les clochers d'Alsace. Dans les histoires, elle apporte les bébés.|
CIMENT|Poudre grise qui, mélangée à de l'eau, du sable et des graviers, forme le béton en durcissant.|
CINABRE|Minerai de mercure d'un rouge vif, utilisé autrefois comme pigment (le vermillon).|
CINÉMA|Art de filmer des histoires en images animées. Aussi : salle où l'on voit des films, sur grand écran.|
CINTRE|Support en forme d'épaules pour suspendre un vêtement dans une armoire. Aussi : courbe d'une voûte.|
CIPRÈS|Conifère élancé en forme de flamme, fréquent dans les pays chauds et les cimetières.|
CIRCUIT|Chemin fermé que suit le courant électrique. Aussi : parcours d'une course automobile, ou trajet touristique.|
CITOYEN|Personne qui a des droits et des devoirs dans son pays (voter, payer ses impôts). À l'origine, habitant d'une cité.|
CITOYENNETÉ|Statut d'une personne qui a des droits (voter, être protégée) et des devoirs (respecter la loi, payer l'impôt) dans son pays.|
CITRON|Agrume jaune, très acide, riche en vitamine C. Aussi : couleur jaune vif.|
CITROUILLE|Grosse courge orange à chair molle, symbole d'Halloween. Dans le conte, Cendrillon l'utilise comme carrosse.|
CLAIRVOYANT|Qui comprend ce qui se passe et prévoit ce qui va arriver, qui voit les choses telles qu'elles sont. Aussi : qui voit l'avenir.|
CLAN|Groupe de joueurs unis dans un jeu en ligne. À l'origine, groupe de familles écossaises ou irlandaises sous un même chef.|
CLAP|Planche articulée qu'on claque au début d'une prise de vue pour caler le son et l'image. Dit aussi « claquette ». Cri de fin : « Clap de fin ! ».|
CLARINETTE|Instrument à vent en bois, à anche simple, au son chaud et rond, utilisé en jazz et en classique.|
CLASSE|Groupe d'élèves qui étudient ensemble ; salle où ils étudient. Aussi : catégorie ou niveau (classe sociale, première classe).|
CLAUSE|Disposition particulière d'un contrat ou d'un traité, qui fixe une condition ou une règle.|
CLAVECIN|Instrument à clavier, ancêtre du piano, dont les cordes sont pincées et non frappées. Très utilisé à l'époque baroque.|
CLAVICULE|Os long et fin qui relie le sternum à l'épaule. C'est l'os qu'on se casse souvent en tombant du vélo.|
CLAVIER|Ensemble de touches d'un ordinateur, d'un piano ou d'un synthétiseur, qu'on frappe pour écrire ou jouer.|
CLÉ|Petit objet métallique qui permet d'ouvrir ou de fermer une serrure. Aussi : solution (clé d'un mystère), ou signe musical.|
CLÉMATITE|Plante grimpante à grandes fleurs, souvent plantée sur les murs et les treillages.|
CLÉMENCE|Indulgence d'un juge ou d'un chef qui pardonne ou adoucit une peine.|
CLÉOPÂTRE|Dernière reine d'Égypte antique (69-30 av. J.-C.), alliée de Jules César puis de Marc Antoine.|
CLEPSYDRE|Horloge à eau, qui mesure le temps par l'écoulement régulier d'un liquide.|
CLERMONT|Désigne Clermont-Ferrand, grande ville d'Auvergne bâtie au pied de la chaîne des Puys (volcans), siège de Michelin. Il existe aussi d'autres villes nommées Clermont.|
CLIC|Action d'appuyer sur un bouton de la souris. Aussi : bruit sec et léger.|
CLIMAT|Ensemble des conditions météo (température, pluie, vent) d'une région sur de longues périodes. Ne pas confondre avec la météo du jour.|
CLOCHE|Instrument en métal en forme de coupe renversée, qui sonne quand on le frappe. Aussi : couvercle bombé qui garde un plat au chaud.|
CLOÎTRE|Galerie couverte qui entoure une cour intérieure, dans un monastère. Par extension : monastère.|
CLOU|Petite tige de métal pointue qu'on enfonce avec un marteau pour fixer quelque chose. « Le clou du spectacle » : le moment fort.|
CLOVIS|Roi des Francs (466-511), qui se fit baptiser vers 496 et fonda le royaume franc. Il fut le premier roi chrétien des Francs.|
COBALT|Métal bleuté de numéro 27, utilisé dans les batteries, les alliages et le bleu de cobalt, pigment.|
COCCINELLE|Petit insecte rond, rouge ou jaune avec des points noirs, qui mange les pucerons. On l'appelle aussi « bête à bon Dieu ».|
COCCYX|Petit os situé à l'extrémité de la colonne vertébrale, vestige de la queue de nos lointains ancêtres.|
COCHON|Animal de ferme élevé pour sa viande (jambon, saucisson). Synonyme de porc. Il a une queue en tire-bouchon.|
COCOTTE|Récipient en fonte avec couvercle, pour les plats mijotés. Aussi : jeu d'enfant en papier plié.|
CODE|Ensemble de règles ou de symboles : code de la route, code secret. En informatique, suite d'instructions qui forment un programme.|
COEFFICIENT|Nombre qui multiplie une grandeur dans une expression ou une équation. À l'école : poids d'une note dans la moyenne.|Dans 3x, le coefficient est 3.
COEUR|Organe musculaire qui pompe le sang dans tout le corps en battant. Aussi : siège des sentiments, ou symbole de l'amour.|
COHÉRENT|Dont les parties s'accordent logiquement, sans contradiction : un discours cohérent.|
COIFFEUR|Professionnel qui coupe, lave et coiffe les cheveux.|
COLBERT|Ministre de Louis XIV (1619-1683), organisateur de l'économie et de la marine. Il développa les manufactures du royaume.|
COLÈRE|Réaction vive d'irritation et d'emportement, devant ce qu'on juge injuste ou agaçant.|
COLETTE|Colette (1873-1954), romancière française, auteure de Gigi, Chéri et de la série des Claudine.|
COLIBRI|Minuscule oiseau d'Amérique qui bat des ailes si vite qu'il peut faire du sur-place pour butiner.|
COLLANT|Vêtement fin et élastique qui couvre les jambes jusqu'à la taille. Au figuré : qui colle, importun.|
COLLE|Substance qui sert à faire tenir deux choses ensemble. Familier : question difficile ou retenue à l'école.|
COLLIER|Bijou ou lien qu'on met autour du cou, pour un humain ou un animal.|
COLLINE|Petite élévation arrondie du terrain, moins haute qu'une montagne.|
COLMAR|Ville d'Alsace connue pour ses maisons à colombages colorées et son quartier de la « Petite Venise ».|
COLOGNE|Ville allemande sur le Rhin, célèbre pour sa cathédrale gothique, la plus visitée du pays, et son eau de Cologne.|
COLOMBIE|Pays d'Amérique du Sud, au nord, célèbre pour son café et ses émeraudes. Capitale : Bogota.|
COLONIE|Territoire occupé et gouverné par un pays étranger, la métropole. Aussi : groupe d'animaux vivant ensemble, ou camp de vacances.|
COLONNADE|Rangée de colonnes qui supporte ou décore un bâtiment, comme celle du Louvre.|
COLONNE|Pilier vertical rond qui soutient ou orne un édifice. La colonne vertébrale est l'axe osseux du dos. Aussi : file de personnes, ou rangée de chiffres.|
COLOSSE|Statue gigantesque, comme le Colosse de Rhodes. Au figuré : personne immense ou puissante.|
COMBUSTIBLE|Matière qui brûle pour produire de la chaleur ou de l'énergie : bois, charbon, pétrole, gaz.|
COMBUSTION|Réaction chimique qui dégage de la chaleur et souvent de la lumière : une bougie qui brûle, un moteur qui tourne.|
COMÉDIE|Pièce de théâtre ou film qui fait rire, avec une fin heureuse. « La comédie humaine » : œuvre de Balzac.|
COMÈTE|Astre glacé qui, près du Soleil, développe une longue queue lumineuse. Celle de Halley revient tous les 76 ans.|
COMMODE|Meuble bas à tiroirs, pour ranger le linge et les vêtements. Aussi : pratique, qui facilite la vie.|
COMMUNE|Plus petite division administrative en France, dirigée par un maire. Elle regroupe village ou ville. Il y en a environ 35 000.|
COMPAS|Instrument à deux branches articulées, dont une pointe sèche et un crayon, pour tracer des cercles. Aussi : instrument qui indique la direction du nord.|
COMPILATEUR|Programme qui traduit un code écrit par un humain (C, Rust…) en instructions que le processeur peut exécuter directement.|Le compilateur signale une erreur à la ligne 12.
COMPOTE|Dessert de fruits cuits en purée avec du sucre, comme la compote de pommes.|
COMPTEUR|Appareil qui mesure et affiche une consommation ou une vitesse : compteur électrique, d'eau, kilométrique.|
CONCERT|Spectacle où des musiciens ou chanteurs jouent devant un public. « De concert » : d'un commun accord.|
CONCERTO|Œuvre musicale pour un instrument soliste et un orchestre, qui dialoguent. Il comprend souvent trois mouvements.|
CONCIS|Bref et précis : qui exprime l'essentiel en peu de mots.|
CONCOMBRE|Légume vert allongé, rafraîchissant, composé surtout d'eau, mangé en salade ou en tzatziki.|
CONCORDAT|Accord signé entre un État et le pape pour régler la place de l'Église catholique dans le pays. Napoléon en signa un en 1801.|
CONCORDE|Accord, bonne entente entre des personnes. Place de la Concorde à Paris. Aussi : célèbre avion supersonique.|
CONDUCTEUR|Matière qui laisse passer le courant électrique ou la chaleur, comme les métaux. Aussi : celui qui conduit un véhicule.|
CONFITURE|Fruits cuits avec du sucre, qu'on étale sur le pain ou les tartines.|
CONGÉLATEUR|Appareil qui conserve les aliments à très basse température, autour de −18 °C.|
CONGO|Deuxième plus grand fleuve d'Afrique, qui traverse la forêt équatoriale. Donne son nom à deux pays : République du Congo et République démocratique du Congo.|
CONGRÈS|Grande réunion de personnes d'un même domaine, ou assemblée de parlementaires : en France, réunion de l'Assemblée et du Sénat à Versailles.|
CONJECTURE|Opinion fondée sur des indices, mais non prouvée. En mathématiques : énoncé qu'on croit vrai sans l'avoir démontré.|
CONJONCTION|Mot invariable qui relie deux mots ou deux propositions : « et », « mais », « parce que ». Aussi : rencontre apparente de deux astres.|
CONJUGAISON|Ensemble des formes d'un verbe selon le temps, le mode et la personne : je chante, nous chanterons.|
CONQUÊTE|Prise d'un territoire par les armes, ou fait de gagner quelque chose avec effort (conquête de l'espace).|
CONSCIENCE|Connaissance qu'on a de soi et du monde. Aussi : sens du bien et du mal, la « voix intérieure ». « Avoir bonne conscience ».|
CONSEIL|Avis qu'on donne pour guider quelqu'un. Aussi : assemblée qui délibère (conseil municipal).|
CONSOLE|Appareil qu'on branche sur la télévision pour jouer à des jeux vidéo : PlayStation, Xbox, Switch. Aussi : petit meuble.|
CONSONNE|Lettre ou son qui n'est pas une voyelle : b, c, d, f, g… Elle se prononce en gênant le passage de l'air.|
CONSUL|Dans la Rome antique, un des deux magistrats suprêmes élus pour un an. Aujourd'hui, diplomate qui aide ses compatriotes à l'étranger.|
CONTE|Court récit d'aventures imaginaires, souvent merveilleux, comme ceux de Perrault ou Andersen.|
CONTINGENT|Qui peut arriver ou ne pas arriver ; qui n'est pas nécessaire. Comme nom : groupe de personnes fourni selon un quota.|
CONTRAT|Accord écrit entre deux ou plusieurs personnes qui s'engagent à respecter des conditions.|
CONTRE-COUP|Effet indirect et retardé d'un événement, d'un choc ou d'une action.|
CONTRE-JOUR|Éclairage où la lumière arrive de face, derrière le sujet. Photographier à contre-jour donne des silhouettes sombres.|
CONTRE-PIED|Direction opposée à celle qu'on attendait ou à celle d'une opinion. « Prendre le contre-pied » : adopter l'attitude inverse.|
CONTRE-TEMPS|Événement imprévu qui retarde ou dérange. En musique : note jouée sur un temps faible.|
CONTREBASSE|Le plus grand et le plus grave des instruments à cordes frottées de l'orchestre. On en joue debout ou assis sur un tabouret.|
CONVICTION|Certitude profonde, croyance solide qu'on a sur un sujet. Aussi : preuve qui entraîne la condamnation (pièce à conviction).|
COPENHAGUE|Capitale du Danemark, où se trouve la statue de la Petite Sirène.|
COQUELICOT|Fleur sauvage rouge vif, aux pétales fins comme du papier, qui pousse dans les champs de blé. Symbole du souvenir au Royaume-Uni.|
CORAIL|Matière dure formée par de minuscules animaux marins (polypes), qui construisent des récifs colorés dans les mers chaudes. Aussi : bijou rouge.|
CORBEAU|Grand oiseau noir au bec fort, au cri rauque (croassement). Dans la fable de La Fontaine, il se laisse flatter par le renard et perd son fromage.|
CORBEILLE|Panier d'osier ou de métal. Dans un ordinateur, dossier où vont les fichiers supprimés. Aussi : balcon d'un théâtre.|
CORDE|Assemblage de fils tressés, épais et souple, qui sert à attacher ou à grimper. Aussi : fibre d'un instrument de musique.|
CORÉE|Péninsule d'Asie de l'Est, divisée depuis 1953 en deux États : la Corée du Nord et la Corée du Sud.|
CORINDON|Minéral d'oxyde d'aluminium très dur : le rubis (rouge) et le saphir (bleu) en sont des variétés.|
CORMORAN|Gros oiseau marin noir, qui plonge pour attraper des poissons et sèche ses ailes écartées.|
CORNÉE|Membrane transparente bombée, à l'avant de l'œil, qui laisse passer la lumière et la concentre. C'est la « vitre » de l'œil.|
CORNEILLE|Pierre Corneille (1606-1684), auteur de tragédies du XVIIe siècle, dont Le Cid et Horace. Aussi : petit corbeau noir, la corneille.|
CORNICHE|Saillie qui orne le haut d'un mur. Aussi : route en bord de mer, sur le flanc d'une falaise.|
CORNICHON|Petit concombre conservé dans du vinaigre, qu'on mange avec la charcuterie ou la raclette.|
CORROSION|Destruction lente d'un métal par une réaction chimique avec l'air ou l'eau. La rouille est la corrosion du fer.|
CORRUPTION|Fait d'acheter ou de vendre des faveurs contre de l'argent, en abusant de sa fonction. Aussi : altération, décomposition.|
CORSE|Île française de la Méditerranée, surnommée « l'île de Beauté », patrie de Napoléon. Capitale : Ajaccio.|
COSINUS|En trigonométrie, rapport entre le côté adjacent à un angle et l'hypoténuse, dans un triangle rectangle.|
COSTUME|Ensemble veste et pantalon assortis. Aussi : tenue spéciale de déguisement ou de théâtre.|
CÔTE|Bord de mer, rivage. Aussi : os de la cage thoracique, ou pente (monter une côte).|
CÔTELETTE|Morceau de viande (porc, agneau, veau) coupé avec un os de la côte.|
COTISATION|Somme versée régulièrement à un organisme (syndicat, assurance, club, caisse de retraite) pour y adhérer ou financer ses services.|
COUCOU|Oiseau au chant qui lui a donné son nom, qui pond ses œufs dans les nids d'autres oiseaux. Aussi : pendule, ou mot de salutation familier.|
COUDE|Articulation au milieu du bras, qui permet de le plier.|
COUETTE|Grosse couverture épaisse remplie de duvet, de plumes ou de fibres, qui remplace draps et couvertures. Dans un « lit fait à la couette ».|
COULISSES|Espace caché du public, derrière la scène d'un théâtre. Au figuré : ce qui se passe en secret, hors de vue. « Dans les coulisses du pouvoir ».|
COULOIR|Passage long et étroit qui dessert plusieurs pièces. Aussi : voie réservée à certains véhicules.|
COUP D'ÉTAT|Prise du pouvoir par la force, de façon illégale, par un groupe, souvent militaire. Dit aussi « putsch ».|
COUP DE MAIN|Aide ponctuelle qu'on donne à quelqu'un. Aussi : attaque militaire rapide et surprise.|
COUPE-FILE|Carte ou autorisation qui permet de passer devant les autres, sans faire la queue ou en roulant sur une voie réservée.|
COUPE-GORGE|Lieu écarté et mal fréquenté où l'on risque d'être attaqué.|
COUPE-PAPIER|Lame plate qui sert à ouvrir les enveloppes ou à couper les pages d'un livre.|
COURAGE|Force d'âme qui permet d'affronter la peur, le danger ou la difficulté.|
COURANT D'AIR|Mouvement d'air qui traverse une pièce, quand deux ouvertures sont ouvertes. Il fait claquer les portes.|
COURGETTE|Légume vert allongé de la famille des courges, qu'on mange cuit : gratin, ratatouille.|
COURONNE|Cercle d'or ou de pierres précieuses qu'on porte sur la tête, symbole du pouvoir d'un roi ou d'une reine. Aussi : cercle de fleurs ou de pain.|
COURRIEL|Mot français pour « e-mail » : message électronique envoyé par internet.|
COURS|Leçon donnée par un enseignant. Aussi : déplacement d'un fleuve (cours d'eau), prix d'une action en bourse.|
COURSE|Épreuve de vitesse entre concurrents. Aussi : trajet, ou achats alimentaires (faire les courses).|
COUSCOUS|Plat du Maghreb à base de semoule de blé, avec des légumes, de la viande et un bouillon épicé.|
COUSSIN|Petit sac rembourré qu'on pose sur un siège ou un lit pour s'appuyer ou décorer.|
COUTEAU|Instrument tranchant composé d'une lame et d'un manche, pour couper la nourriture ou découper.|
COUTUME|Usage ancien, transmis oralement, qui finit par avoir force de règle. Au Moyen Âge, elle servait de loi.|
COYOTE|Mammifère sauvage proche du loup, d'Amérique du Nord, qui hurle la nuit.|
CRABE|Crustacé à carapace plate et à deux pinces, qui se déplace de côté.|
CRAIE|Bâton de roche blanche tendre dont on se sert pour écrire sur le tableau. C'est aussi une roche calcaire.|
CRAMPON|Pointe fixée sous une semelle pour mieux adhérer à la glace, la neige ou l'herbe (rugby, football, alpinisme).|
CRÂNE|Os de la tête qui entoure et protège le cerveau. Aussi, symbole de la mort (tête de mort).|
CRAPAUD|Amphibien à peau verruqueuse et à pattes courtes, plus terrestre que la grenouille. Dans les contes, il peut devenir prince.|
CRATÈRE|Cavité en forme de bol au sommet d'un volcan, ou creusée dans le sol par un impact de météorite.|
CRAVATE|Bande de tissu qu'on noue autour du cou, sous le col de chemise. Elle vient de la Croatie.|
CRAYON|Instrument pour écrire ou dessiner, fait d'une mine (graphite ou couleur) entourée de bois.|
CRÉANCE|Somme d'argent qu'on a le droit de réclamer à quelqu'un. Celui qui doit s'appelle le débiteur, celui à qui l'on doit, le créancier.|
CRÉDULE|Qui croit trop facilement ce qu'on lui dit, sans vérifier.|
CRÈME BRÛLÉE|Dessert à base de crème aux œufs recouverte d'une fine croûte de sucre caramélisée au chalumeau ou au gril.|
CRÈME|Partie grasse du lait. Aussi : dessert, produit de soin pour la peau, ou le meilleur (la crème de la crème).|
CRÉNEAU|Ouverture en forme de dent creuse au sommet d'un rempart, pour tirer. Aussi : manœuvre pour garer une voiture entre deux autres, ou plage horaire.|
CRÊPE|Fine galette de pâte à base de farine, d'œufs et de lait, cuite à la poêle. On en mange à la Chandeleur, le 2 février.|
CRESCENDO|En musique, augmentation progressive de l'intensité sonore. Au figuré : montée graduelle.|
CRÈTE|Plus grande île grecque, où régnait Minos et où se trouvait le Labyrinthe. Aussi : arête d'un relief, ou touffe de plumes (crête de coq).|
CREVASSE|Profonde fente dans un glacier ou un champ de neige. Elle peut être cachée sous la neige : c'est un danger en montagne.|
CREVETTE|Petit crustacé marin à longues antennes, rose une fois cuit. Se mange en cocktail ou en salade.|
CRIME|Infraction très grave, comme un meurtre, jugée aux assises. Dans le langage courant, tout acte coupable.|
CRIQUET|Insecte sauteur voisin de la sauterelle, qui peut former des nuées dévastatrices pour les cultures.|
CRISTAL|Solide dont les atomes sont rangés de façon ordonnée, comme le sel ou le sucre. Aussi : verre très transparent et brillant.|
CROCODILE|Grand reptile aquatique à mâchoires puissantes et à nombreuses dents, qui vit dans les fleuves des régions chaudes.|
CROISADE|Expédition militaire chrétienne, entre le XIe et le XIIIe siècle, pour reprendre Jérusalem aux musulmans.|
CROISÉ|Combattant chrétien des croisades, qui portait une croix sur ses vêtements. Aussi : se dit de deux choses qui se croisent.|
CROISSANT|Viennoiserie feuilletée en forme de croissant de lune, au beurre. Aussi : forme de la lune à son début.|
CROIX-ROUGE|Organisation humanitaire internationale, fondée en 1863 par Henri Dunant, qui secourt les victimes de guerres et de catastrophes.|
CROMLECH|Cercle de menhirs (grandes pierres dressées) datant de la préhistoire. Le mot vient du breton.|
CROMWELL|Oliver Cromwell (1599-1658), chef de l'armée du Parlement anglais. Il fit exécuter le roi Charles Ier et gouverna l'Angleterre comme Lord Protecteur.|
CROQUIS|Dessin rapide à main levée, qui capte l'essentiel d'un sujet, d'un paysage ou d'un objet.|
CRUDITÉ|Légume cru qu'on mange en entrée, comme la carotte râpée ou le concombre. Aussi : caractère brut ou grossier d'un propos.|
CRYPTE|Salle souterraine sous une église, qui sert souvent de lieu de sépulture.|
CUBA|Île des Caraïbes dont la capitale est La Havane, célèbre pour ses vieilles voitures, son cigare et sa musique.|
CUBE|Solide à six faces carrées identiques, comme un dé. En mathématiques, le cube d'un nombre est ce nombre multiplié trois fois par lui-même.|
CUBISME|Mouvement artistique du début du XXe siècle, qui décompose les objets en formes géométriques vues sous plusieurs angles. Picasso et Braque l'ont lancé.|
CUILLÈRE|Couvert creux au manche allongé, pour manger les liquides, les soupes et les desserts.|
CUISINE|Pièce où l'on prépare les repas. Aussi : art de faire à manger.|
CUISINIER|Personne dont le métier est de préparer les repas, dans un restaurant ou une cantine.|
CUIVRE|Métal rougeâtre, bon conducteur de chaleur et d'électricité, qu'on trouve dans les fils électriques et les casseroles.|
CULÉE|Massif de maçonnerie à l'extrémité d'un pont, qui supporte l'arche et résiste à sa poussée.|
CUMULUS|Gros nuage blanc, aux contours bien dessinés, qui ressemble à un chou-fleur ou du coton.|
CUPIDITÉ|Désir excessif d'argent et de richesses.|
CURSEUR|Petite flèche ou trait qui indique la position à l'écran. Aussi : pièce mobile qui glisse le long d'une règle.|
CUVETTE|Récipient large et peu profond, pour se laver ou laver du linge. Aussi : trou d'un WC, ou dépression de terrain.|
CYCLAMEN|Plante d'appartement ou de jardin à fleurs rose, rouge ou blanches dont les pétales se redressent.|
CYCLE|Suite de phases qui se répète : les saisons, le cycle de l'eau. Aussi : vélo, ou programme de lavage.|
CYCLONE|Tempête tropicale formée de vents violents tournant autour d'un centre calme, l'œil. On dit aussi ouragan ou typhon.|
CYGNE|Grand oiseau blanc aux longs cou gracieux, qui nage sur les lacs et les étangs. Dans le conte d'Andersen, un vilain petit canard devient un cygne.|
CYMBALES|Deux disques de métal qu'on frappe l'un contre l'autre ou avec une baguette. Elles ponctuent l'orchestre d'un bruit éclatant.|
CYNIQUE|Qui se moque de la morale et des convenances, sans honte. À l'origine, philosophe grec comme Diogène, qui vivait dans un tonneau.|
CYPRÈS|Conifère élancé au feuillage sombre, typique des paysages méditerranéens et des cimetières. Van Gogh l'a peint.|
DAHLIA|Fleur de jardin aux pétales nombreux, de couleurs vives, qui s'épanouit en été et en automne.|
DAKAR|Capitale du Sénégal, port sur l'Atlantique, à la pointe de l'Afrique de l'Ouest. Ancienne arrivée du rallye Paris-Dakar.|
DAMAS|Capitale de la Syrie, l'une des plus anciennes villes habitées du monde. Acier de Damas : réputé pour ses lames.|
DAMES|Jeu de société à deux joueurs avec des pions sur un damier de 100 ou 64 cases. Le premier à prendre tous les pions de l'autre gagne.|
DANEMARK|Pays du nord de l'Europe, entre mer du Nord et mer Baltique. Sa capitale est Copenhague. Il est connu pour les Lego.|
DANSE|Suite de mouvements du corps en rythme, souvent sur de la musique. Valse, tango, hip-hop sont des danses.|
DANTE|Dante Alighieri (1265-1321), poète italien, auteur de La Divine Comédie, voyage en Enfer, Purgatoire et Paradis.|
DANUBE|Deuxième plus long fleuve d'Europe, qui traverse dix pays, dont l'Autriche et la Hongrie, de l'Allemagne à la mer Noire.|
DAUPHIN|Mammifère marin intelligent et joueur, qui émet des sifflements et communique par ultrasons. Aussi : fils aîné du roi de France.|
DAURADE|Poisson de mer à la chair fine, au front bombé et à la tache dorée entre les yeux. On écrit aussi « dorade ».|
DÉCADENCE|Déclin progressif d'une civilisation, d'un art, d'un empire, après une période de grandeur.|
DÉCIMAL|Qui s'écrit avec une virgule ou concerne les puissances de 10. Le système décimal compte par dizaines.|
DÉCRET|Décision écrite prise par le chef de l'État ou le gouvernement. Aussi : volonté du destin, ordre divin.|
DÉDAIN|Mépris hautain pour quelqu'un ou quelque chose qu'on juge indigne de son attention.|
DÉFAITE|Fait de perdre une bataille, un match ou une élection. Contraire : victoire.|
DÉFENSEUR|Joueur qui protège son but des attaques adverses. Aussi : celui qui prend la défense de quelqu'un.|
DÉFÉRENCE|Respect poli qu'on montre à quelqu'un par égard pour son âge, sa fonction ou son mérite.|
DÉFI|Provocation à faire quelque chose de difficile, épreuve qu'on lance à quelqu'un ou à soi-même. Comme le défi du jour.|
DÉFICIT|Excès des dépenses sur les recettes. Aussi : manque, par exemple un déficit d'attention.|
DEGAS|Edgar Degas (1834-1917), peintre et sculpteur français, célèbre pour ses danseuses de l'Opéra.|
DÉLICATESSE|Finesse, tact, qualité de quelqu'un qui évite de blesser. Aussi : mets fin et raffiné.|
DÉLIT|Infraction de gravité moyenne, jugée par le tribunal correctionnel. Il est moins grave qu'un crime, plus grave qu'une contravention.|
DELTA|Embouchure d'un fleuve qui se divise en plusieurs bras, en forme de triangle (comme la lettre grecque Δ). Celui du Nil est célèbre.|
DÉLUGE|Pluie torrentielle. Dans la Bible, inondation qui recouvre la Terre, d'où Noé et son arche.|
DÉMESURE|Excès, manque de mesure : ce qui dépasse les limites normales.|
DEMI-LUNE|Forme en demi-cercle. Désigne aussi un phase de la Lune, ou une pelouse en arc.|
DEMI-MESURE|Moyen qui ne va pas jusqu'au bout et ne règle pas vraiment le problème.|
DEMI-TOUR|Changement de direction à 180°, pour repartir en sens inverse. Au figuré : revirement.|
DÉMOCRATIE|Régime politique où le pouvoir appartient au peuple, qui choisit ses dirigeants par le vote. Le mot vient du grec « demos » (peuple) et « kratos » (pouvoir).|
DÉMOLITION|Destruction d'un bâtiment ou d'une construction, par exemple avec une pelleteuse ou des explosifs.|
DENSITÉ|Rapport entre la masse d'un objet et son volume : ce qui est dense est lourd pour sa taille. Le plomb est plus dense que le bois.|
DENT|Organe dur dans la bouche, qui sert à mordre et à mâcher. L'adulte en a 32.|
DENTIFRICE|Pâte ou gel qu'on met sur la brosse à dents pour nettoyer les dents et rafraîchir l'haleine.|
DENTISTE|Médecin qui soigne les dents : caries, détartrage, appareils.|
DÉPIT|Mélange de colère et de déception après un échec ou une injustice. « En dépit de » signifie « malgré ».|
DÉPRESSION|Zone de basse pression atmosphérique, qui amène souvent pluie et vent. Aussi : état de grande tristesse, maladie.|
DÉPUTÉ|Élu qui représente les citoyens à l'Assemblée nationale et vote les lois. Il y en a 577 en France.|
DÉRIVE|Mouvement involontaire d'un bateau ou d'un objet poussé par le vent ou le courant. Aussi : écart par rapport à une trajectoire normale. Sur un voilier, quille mobile.|
DESCARTES|Philosophe et mathématicien français du XVIIe siècle. Il part du doute pour trouver une certitude : « Je pense, donc je suis ». Les coordonnées « cartésiennes » viennent de lui.|
DÉSERT|Région aride et peu peuplée, où il pleut très rarement. Il en existe de chauds (Sahara) et de froids (Antarctique).|
DÉSINVOLTE|Qui agit avec une liberté un peu trop légère, sans se soucier des convenances ou des conséquences.|
DESPOTE|Souverain qui gouverne de manière absolue et arbitraire, sans respecter de loi. Au figuré : personne autoritaire.|
DESSIN ANIMÉ|Film réalisé avec des dessins successifs qui donnent l'illusion du mouvement. Blanche-Neige et Toy Story en sont.|
DESTIN|Suite d'événements censée être fixée à l'avance et que rien ne pourrait changer.|
DÉTECTIVE|Personne qui mène des enquêtes pour découvrir la vérité. Sherlock Holmes est un détective de fiction.|
DÉTERGENT|Produit qui détache la saleté, comme la lessive ou le liquide vaisselle.|
DÉTERMINANT|Mot placé devant un nom pour le préciser : article (le, un), possessif (mon), démonstratif (ce)… En mathématiques : nombre associé à une matrice.|
DÉVOUEMENT|Fait de se donner entièrement aux autres, au service d'une cause ou d'une personne, parfois en se sacrifiant.|
DIABÈTE|Maladie où le taux de sucre dans le sang est trop élevé, car le corps ne fabrique pas ou n'utilise pas bien l'insuline.|
DIAGNOSTIC|Identification d'une maladie par un médecin d'après les symptômes et les examens. Aussi : analyse d'une situation.|
DIAGONALE|Droite qui relie deux sommets non voisins d'un polygone. Aussi : ligne oblique.|
DIALECTIQUE|Art de raisonner en confrontant des idées opposées (thèse, antithèse) pour aboutir à une idée plus riche (synthèse).|
DIALOGUE|Échange de paroles entre deux ou plusieurs personnes, dans la vie ou dans un livre ou une pièce.|
DIAMANT|Pierre précieuse transparente, formée de carbone pur cristallisé : c'est la matière naturelle la plus dure. Aussi : outil pour couper le verre.|
DIAMÈTRE|Segment qui passe par le centre d'un cercle et joint deux de ses points : c'est la plus longue corde, égale à deux rayons.|
DIAPASON|Petite fourche d'acier qui vibre en produisant toujours le même son, le la, pour accorder les instruments. « Être au diapason » : être en harmonie avec les autres.|
DICKENS|Charles Dickens (1812-1870), romancier anglais, auteur d'Oliver Twist, de David Copperfield et d'Un chant de Noël.|
DICTATEUR|Dirigeant qui détient tous les pouvoirs, sans contrôle ni élection libre. À Rome, magistrat aux pleins pouvoirs nommé pour six mois en cas de crise.|
DICTATURE|Régime politique où un homme ou un groupe détient tous les pouvoirs, sans contrôle ni élection libre.|
DIDEROT|Denis Diderot (1713-1784), écrivain et philosophe des Lumières. Il dirigea l'Encyclopédie avec d'Alembert.|
DIFFAMATION|Propos ou écrit qui attaque l'honneur de quelqu'un en lui reprochant publiquement un fait précis. C'est un délit.|
DIFFRACTION|Étalement d'une onde (lumière, son, vagues) lorsqu'elle rencontre un obstacle ou passe par une très petite ouverture.|
DIGESTION|Transformation des aliments dans le tube digestif en substances que le corps peut absorber.|
DIJON|Ville de Bourgogne, célèbre pour sa moutarde, ses vins et son duc de Bourgogne.|
DILEMME|Situation où l'on doit choisir entre deux solutions qui présentent chacune un inconvénient.|
DINDE|Grosse volaille, femelle du dindon, traditionnelle des repas de Noël. Aussi, familièrement : femme peu intelligente.|
DÎNER|Repas du soir. Au Québec et en Belgique, c'est le repas de midi. Aussi : verbe : prendre ce repas.|
DINOSAURE|Grand reptile du passé qui a dominé la Terre pendant plus de 150 millions d'années et a disparu il y a 66 millions d'années. Les oiseaux en descendent.|
DIPHTONGUE|Voyelle dont le son change en cours de syllabe, comme dans le mot anglais « bike ». Elle est rare en français.|
DIPLOMATE|Personne chargée de négocier et de représenter son pays auprès des autres. Au figuré : qui sait ménager les autres.|
DIPLÔME|Document officiel qui atteste qu'on a réussi un examen ou terminé des études : bac, licence.|
DISSIMULER|Cacher ses sentiments ou ses intentions ; ne pas montrer quelque chose.|
DIVIDENDE|Part des bénéfices d'une société versée à ses actionnaires. En mathématiques : nombre qu'on divise.|
DIVISION|Opération qui partage un nombre en parts égales. Aussi : séparation, ou désaccord.|
DOGME|Point de doctrine qu'on tient pour vrai sans le discuter. Au figuré : opinion indiscutable.|
DOIGT|Chacune des cinq parties mobiles qui terminent la main : pouce, index, majeur, annulaire, auriculaire. Aussi, les orteils pour le pied.|
DOLÉANCE|Plainte ou protestation devant une injustice. Les cahiers de doléances de 1789 recueillaient les plaintes du peuple.|
DOLMEN|Monument préhistorique en pierre : une grande dalle posée sur des pierres dressées, souvent un tombeau. On en trouve beaucoup en Bretagne.|
DOLOMIE|Roche formée de carbonate de calcium et de magnésium, voisine du calcaire. Elle a donné son nom aux Dolomites.|
DOMINO|Pièce rectangulaire divisée en deux parties marquées de points, qui sert à un jeu où l'on aligne les pièces. Aussi : costume de bal masqué.|
DONJON|Tour principale d'un château fort, dernier refuge en cas d'attaque. Dans un jeu vidéo : souterrain rempli de monstres.|
DORDOGNE|Rivière et département du Périgord, célèbres pour les châteaux, la préhistoire (Lascaux) et le foie gras.|
DORÉ|Qui a la couleur ou l'éclat de l'or. Aussi : recouvert d'une fine couche d'or.|
DOS|Partie arrière du corps humain, entre la nuque et les reins. Aussi : verso d'un document, partie arrière d'un objet.|
DOSAGE|Détermination de la quantité exacte d'un médicament ou d'un ingrédient à utiliser.|
DOUANE|Administration qui contrôle ce qui passe aux frontières et perçoit des taxes. Aussi : bureau où l'on y passe.|
DOUCHE|Jet d'eau qu'on prend pour se laver, ou installation qui le produit. Au figuré : douche froide : déception.|
DOUVE|Fossé rempli d'eau qui entoure un château fort pour le protéger des attaques.|
DRAGON|Monstre fantastique ailé, qui crache du feu et garde un trésor dans les légendes. En Chine, c'est un symbole de chance.|
DRAMATURGE|Auteur de pièces de théâtre. Molière, Racine et Shakespeare en sont.|
DRAME|Pièce de théâtre ou film au sujet grave et triste. Aussi : événement tragique.|
DREYFUS|Alfred Dreyfus, officier français juif, accusé à tort de trahison en 1894. L'« affaire Dreyfus » divisa la France avant que son innocence soit reconnue en 1906.|
DROIT|Ensemble des règles qui organisent la vie en société. Aussi : adjectif (qui n'est pas courbe), ou prérogative (le droit de vote).|
DROMADAIRE|Camélidé à une seule bosse, très résistant à la chaleur, qui vit dans les déserts d'Afrique et d'Asie.|
DRONE|Petit aéronef sans pilote à bord, commandé à distance. Aussi : mâle de l'abeille, qui ne travaille pas.|
DUBLIN|Capitale de l'Irlande, sur la mer d'Irlande, patrie de la Guinness et de James Joyce.|
DUCHÉ|Territoire dirigé par un duc ou une duchesse. La Bretagne ou la Normandie ont été des duchés.|
DUMAS|Alexandre Dumas (1802-1870), romancier français, auteur des Trois Mousquetaires et du Comte de Monte-Cristo.|
DUNE|Colline de sable formée par le vent dans un désert ou sur une plage. La dune du Pilat est la plus haute d'Europe.|
DUNKERQUE|Port du Nord, au bord de la mer du Nord. En 1940, plus de 330 000 soldats alliés y furent évacués vers l'Angleterre.|
DÜRER|Albrecht Dürer (1471-1528), peintre et graveur allemand de la Renaissance, célèbre pour ses gravures comme Melencolia I.|
DYNAMO|Petit générateur qui transforme le mouvement en électricité, comme celui qui allume la lampe d'un vélo.|
DYNASTIE|Suite de souverains issus d'une même famille : les Capétiens, les Bourbons, les pharaons d'une même lignée.|
EAU DE ROSE|Eau parfumée obtenue par distillation de pétales de rose, utilisée en pâtisserie orientale. « À l'eau de rose » : mièvre et sentimental.|
EAU|Liquide transparent, sans goût, indispensable à la vie, qui compose notre corps à 60 %. Sa formule est H2O.|
ÉBOULIS|Amas de pierres et de blocs détachés d'une paroi, qui s'accumulent au pied d'une montagne.|
ÉBULLITION|Passage d'un liquide à l'état de vapeur, avec des bulles dans toute sa masse. L'eau y arrive à 100 °C au niveau de la mer.|
ÉCHALOTE|Petit bulbe à saveur douce, plus fine que l'oignon, souvent utilisé dans les sauces et les vinaigrettes.|
ÉCHARPE|Longue bande de tissu qui se porte autour du cou pour se protéger du froid.|
ÉCHAUGUETTE|Petite tour de guet en saillie, à l'angle d'un rempart ou d'un château.|
ÉCHÉANCE|Date limite à laquelle une somme doit être payée ou une tâche terminée.|
ÉCHECS|Jeu de société à deux joueurs sur un damier de 64 cases, avec 16 pièces chacun, dont le roi à protéger du « mat ».|
ÉCHELLE|Escalier portatif de barreaux, pour monter plus haut. Aussi : rapport entre une carte et la réalité.|
ÉCHEVIN|Magistrat municipal sous l'Ancien Régime. En Belgique, c'est encore aujourd'hui le titre d'un adjoint au bourgmestre.|
ÉCLAIR|Lumière vive produite par la décharge électrique de la foudre dans un orage. Aussi : gâteau allongé fourré de crème.|
ÉCLAIRCIE|Moment où le ciel se dégage entre deux averses ou deux périodes nuageuses, laissant passer le soleil.|
ÉCLECTIQUE|Qui choisit des éléments variés chez différents auteurs ou styles, sans se limiter à un seul : aux goûts très divers.|
ÉCLIPSE|Moment où un astre en cache un autre. À l'éclipse de Soleil, la Lune passe devant lui ; à l'éclipse de Lune, la Terre la plonge dans son ombre.|
ÉCLUSE|Dispositif sur un canal qui permet à un bateau de passer d'un niveau d'eau à un autre, grâce à des portes et à un bassin qu'on remplit ou vide.|
ÉCOLE|Lieu où les enfants apprennent à lire, à écrire et à compter. Aussi : courant artistique (école impressionniste).|
ÉCOSYSTÈME|Ensemble formé par un milieu (étang, forêt…) et tous les êtres vivants qui y vivent et interagissent.|
ÉCRAN|Surface sur laquelle apparaissent les images : télé, ordinateur, téléphone. Aussi : ce qui protège (écran solaire).|
ÉCRIVAIN|Personne qui écrit des livres, romans, poèmes, essais. Victor Hugo est un grand écrivain.|
ÉCUMOIRE|Grande cuillère plate et percée de trous, qui sert à retirer l'écume d'un bouillon ou à sortir des aliments d'un liquide.|
ÉCUREUIL|Petit rongeur à longue queue touffue, qui grimpe aux arbres et fait des provisions de noisettes et de glands pour l'hiver.|
ÉCUYER|Autrefois, jeune noble au service d'un chevalier. Aujourd'hui : personne qui monte à cheval ou l'enseigne.|
EDELWEISS|Petite fleur des hautes montagnes, blanche et couverte d'un duvet laineux. Symbole des Alpes.|
EDIMBOURG|Capitale de l'Écosse, dominée par son château sur un rocher. On écrit aussi « Édimbourg ».|
ÉDIT|Décision ou règle publiée par un roi ou un empereur, à l'époque ancienne. L'édit de Nantes (1598) accorda la liberté de culte aux protestants.|
ÉDITEUR|Personne ou société qui publie et diffuse les livres, après les avoir sélectionnés et fabriqués.|
ÉGIDE|Protection ou patronage. À l'origine, bouclier de Zeus et d'Athéna.|Une campagne organisée sous l'égide de l'ONU.
ÉGLANTINE|Fleur de l'églantier, un rosier sauvage rose pâle. La Fête de l'Églantine est liée à un prix littéraire.|
ÉGLISE|Édifice où les chrétiens se réunissent pour prier et célébrer le culte. Aussi : l'ensemble des chrétiens.|
ÉGOÏSME|Attitude de celui qui pense d'abord à lui-même et ne se soucie guère des autres.|
ÉGYPTE|Pays du nord-est de l'Afrique, traversé par le Nil, avec ses pyramides. Capitale : Le Caire.|
ÉLAN|Grand cervidé du nord de l'Europe, de l'Asie et de l'Amérique, à larges bois aplatis. Aussi : mouvement pour sauter, ou élan du cœur.|
ELBE|Fleuve d'Europe centrale, qui naît en Tchéquie et traverse l'Allemagne jusqu'à Hambourg, avant la mer du Nord.|
ÉLECTION|Choix de représentants par le vote des citoyens : présidentielle, municipale, législatives.|
ÉLECTRICIEN|Artisan qui installe, entretient et répare les circuits et appareils électriques.|
ÉLECTRICITÉ|Énergie produite par le déplacement de charges électriques (des électrons). Elle alimente nos lampes et nos appareils.|
ÉLECTRODE|Pièce conductrice qui amène ou recueille du courant dans un liquide, un gaz ou une pile.|
ÉLECTRON|Particule minuscule, de charge négative, qui tourne autour du noyau d'un atome. Le courant électrique est un déplacement d'électrons.|
ÉLÉGIE|Poème lyrique de plainte et de tristesse, à l'origine pour pleurer un mort.|
ÉLÉMENT|Substance simple qui ne peut pas être décomposée chimiquement, comme l'or ou l'oxygène. Le tableau périodique de Mendeleïev les classe.|
ÉLÉPHANT|Plus gros animal terrestre, à grandes oreilles, longues défenses et trompe, qui vit en troupeau.|
ÉLÈVE|Personne qui reçoit un enseignement à l'école.|
ELFE|Être imaginaire des légendes nordiques et de la fantasy, souvent élancé, immortel, vivant dans les forêts, et doué de magie.|
ELLIPSE|Courbe fermée en forme d'ovale allongé, comme l'orbite d'une planète. En grammaire : omission d'un mot qu'on peut sous-entendre.|
ÉLOQUENCE|Art de bien parler et de persuader, avec force et aisance. Cicéron est un célèbre orateur.|
ÉMANCIPER|Rendre libre, affranchir de la dépendance ou d'une autorité.|
ÉMERAUDE|Pierre précieuse d'un vert intense, variété de béryl. Aussi : couleur verte.|
ÉMIGRATION|Fait de quitter son pays pour aller vivre dans un autre. Vu du pays d'arrivée, on parle d'immigration.|
ÉMIR|Titre de chef, prince ou gouverneur dans le monde arabe. Le Qatar est dirigé par un émir.|
EMPEREUR|Chef suprême d'un empire, comme Napoléon ou Charlemagne.|
EMPIRE|Vaste territoire de plusieurs peuples, gouverné par un empereur : l'Empire romain, l'Empire de Napoléon.|
ÉMULATEUR|Logiciel qui imite le fonctionnement d'une autre machine, pour faire tourner ses jeux ou programmes sur un ordinateur différent.|
ÉMULATION|Sentiment qui pousse à égaler ou dépasser les autres sans les envier, de façon stimulante.|
ÉMULSION|Mélange de deux liquides qui ne se mélangent pas naturellement, comme l'huile et le vinaigre, avec de fines gouttelettes de l'un dans l'autre. La mayonnaise en est une.|
ENCHÈRE|Offre de prix plus élevée faite lors d'une vente publique. Celui qui offre le plus remporte l'objet.|
ENCRE|Liquide coloré qui sert à écrire ou à imprimer. La seiche et la pieuvre en rejettent une noire.|
ÉNÉIDE|Poème épique de Virgile qui raconte les aventures d'Énée, héros troyen, après la chute de Troie, jusqu'à la fondation de Rome.|
ÉNERGIE|Capacité à produire un travail ou de la chaleur, ou entrain d'une personne. Elle existe sous plusieurs formes : chaleur, lumière, mouvement, électricité.|
ENFANT|Jeune être humain entre la naissance et l'adolescence. Aussi : fils ou fille de quelqu'un, à tout âge.|
ENGRENAGE|Ensemble de roues dentées qui s'entraînent l'une l'autre pour transmettre un mouvement. Au figuré : enchaînement difficile à arrêter.|
ÉNIGME|Question à résoudre, difficile à deviner. Le Sphinx de la légende grecque en posait aux voyageurs.|
ENQUÊTE|Recherche d'informations pour établir les faits : celle de la police sur un crime, ou d'un journaliste sur un sujet.|
ENTABLEMENT|Partie horizontale qui repose sur les colonnes d'un temple grec : architrave, frise et corniche.|
ENTIER|Nombre sans virgule, positif ou négatif : 0, 1, 2, −3. Aussi : complet, sans rien en moins.|
ENTRAÎNEUR|Personne chargée de préparer des sportifs à la compétition et de diriger l'équipe.|
ENTRE-DEUX|Espace ou position intermédiaire entre deux choses.|
ENTRE-TEMPS|Pendant l'intervalle de temps entre deux événements.|
ENTROPIE|Mesure du désordre d'un système. Dans un système isolé, elle ne peut qu'augmenter : c'est pour cela qu'une tasse brisée ne se recolle pas toute seule.|
ENZYME|Protéine qui accélère une réaction chimique dans un être vivant. Par exemple, la lactase digère le lactose du lait.|
ÉOLIENNE|Machine qui transforme la force du vent en électricité, avec de grandes pales tournantes. Elle fournit une énergie renouvelable.|
ÉPARGNE|Argent qu'on met de côté au lieu de le dépenser, sur un livret ou un compte.|
ÉPÉE|Arme blanche à longue lame droite et pointue. Celle de d'Artagnan et des mousquetaires est célèbre.|
ÉPERLAN|Petit poisson argenté de mer et d'estuaire, qu'on mange frit.|
ÉPERON|Pointe de métal fixée au talon du cavalier, pour piquer les flancs du cheval. Aussi : avancée rocheuse ou d'une proue.|
ÉPERVIER|Petit rapace diurne, rapide, qui chasse les petits oiseaux dans les bois et les jardins.|
ÉPHÉMÈRE|Qui ne dure qu'un instant, passager. L'éphémère est aussi un insecte adulte qui ne vit qu'un jour.|
ÉPICÉA|Conifère aux aiguilles piquantes, souvent choisi comme sapin de Noël.|
ÉPICURIEN|Qui aime profiter des plaisirs simples de la vie. Le mot vient du philosophe grec Épicure.|
ÉPIDÉMIE|Maladie contagieuse qui se propage rapidement dans une région. Si elle touche le monde entier, c'est une pandémie.|
ÉPIDERME|Couche superficielle de la peau, celle qu'on voit et qui se renouvelle sans cesse.|
ÉPIGRAPHE|Citation placée en tête d'un livre ou d'un chapitre pour en donner le ton. Aussi : inscription gravée sur un monument.|
ÉPILOGUE|Conclusion d'une œuvre, qui raconte ce qui arrive après l'histoire principale. Au figuré : suite et fin d'une affaire.|
ÉPINARD|Légume vert à feuilles tendres, cuit en purée ou en salade. Popeye en mange pour devenir fort.|
ÉPIQUE|Relatif à l'épopée : qui raconte des exploits héroïques. Par extension : spectaculaire, extraordinaire.|
ÉPITAPHE|Texte gravé sur une tombe pour rendre hommage au défunt (nom, dates, parfois quelques mots).|
ÉPONGE|Matière souple qui absorbe l'eau et sert à nettoyer. L'éponge naturelle est un animal marin. Aussi : tissu bouclé.|
ÉPOPÉE|Long poème qui raconte les exploits d'un héros ou d'un peuple.|L'Iliade et l'Odyssée sont des épopées.
ÉQUATEUR|Cercle imaginaire à égale distance des deux pôles, qui sépare l'hémisphère nord de l'hémisphère sud. Aussi : pays d'Amérique du Sud.|
ÉQUATION|Égalité mathématique contenant une inconnue qu'on cherche à trouver.|Dans 2x = 10, l'inconnue x vaut 5.
ÉQUERRE|Instrument en forme d'angle droit, pour tracer ou vérifier des angles de 90°. « À l'équerre » : bien d'équerre, à angle droit.|
ÉQUINOXE|Moment de l'année où le jour et la nuit ont la même durée, au printemps (vers le 20 mars) et à l'automne (vers le 22 septembre).|
ÉQUIPAGE|Ensemble des personnes qui assurent la marche d'un navire, d'un avion ou d'un engin spatial.|
ÉQUIPE|Groupe de personnes qui travaillent ou jouent ensemble : une équipe de football, une équipe de secours.|
ÉQUITATION|Art et sport de monter à cheval. Elle comprend le saut d'obstacles, le dressage et le concours complet.|
ÉQUITÉ|Justice fondée sur l'impartialité et le sentiment de ce qui est juste pour chacun, au-delà de la lettre de la loi.|
ÉQUIVOQUE|Qui peut se comprendre de plusieurs manières, ou qui laisse planer un doute.|
ÉRABLE|Arbre dont la feuille à lobes ornent le drapeau canadien. Sa sève sert à fabriquer le sirop d'érable.|
ÉROSION|Usure lente du relief par l'eau, le vent ou la glace, qui emporte la terre et la roche.|
ÉRUDIT|Personne qui possède des connaissances vastes et approfondies, surtout dans le domaine des lettres et de l'histoire.|
ESCALE|Arrêt d'un navire ou d'un avion dans un port ou un aéroport, durant un voyage.|
ESCALIER|Suite de marches qui permet de monter ou descendre d'un niveau à un autre.|
ESCALOPE|Fine tranche de viande (veau, poulet, dinde) qu'on cuit à la poêle, souvent panée.|
ESCARGOT|Mollusque terrestre qui porte une coquille en spirale et avance en rampant sur un pied visqueux. On le mange en Bourgogne avec du beurre persillé.|
ESCARPIN|Chaussure légère, très échancrée, à talon, souvent pour femme. À l'origine, chaussure de danse.|
ESCHYLE|Premier grand poète tragique grec, au Ve siècle av. J.-C. : Les Perses, l'Orestie.|
ESCIENT|Mot qu'on ne rencontre presque que dans « à bon escient » : en sachant ce que l'on fait, avec discernement.|
ESCLAVAGE|Système dans lequel des êtres humains sont possédés comme des biens et forcés à travailler. Aboli en France en 1848.|
ESCRIME|Sport de combat où deux adversaires se touchent avec une arme à lame : épée, fleuret ou sabre.|
ESPAGNE|Pays du sud-ouest de l'Europe, sur la péninsule Ibérique. Capitale : Madrid.|
ESPRESSO|Café italien court et corsé, préparé en faisant passer de l'eau chaude sous pression à travers du café moulu.|
ESPRIT|Siège de la pensée et de l'intelligence. Aussi : être surnaturel, fantôme. « Avoir de l'esprit » : faire preuve d'humour.|
ESQUISSE|Premier dessin rapide qui prépare une œuvre. Au figuré : début, ébauche.|
ESSAI|Ouvrage de réflexion personnelle sur un sujet (Montaigne). Aussi : tentative, au rugby points marqués.|
ESSUIE-GLACE|Dispositif à balai articulé qui essuie le pare-brise d'une voiture quand il pleut.|
ESTAMPE|Image imprimée à partir d'une planche gravée, comme une gravure sur bois ou sur cuivre. Les estampes japonaises sont célèbres.|
ESTUAIRE|Large embouchure d'un fleuve, ouverte sur la mer et soumise aux marées, où l'eau douce se mêle à l'eau salée.|L'estuaire de la Seine se jette dans la Manche.
ESTURGEON|Gros poisson de mer qui remonte les rivières pondre. Ses œufs sont le caviar.|
ÉTAGÈRE|Planche fixée au mur ou meuble à plusieurs planches, pour poser des objets ou des livres.|
ÉTANG|Petite étendue d'eau calme et peu profonde, naturelle ou artificielle, où vivent poissons et grenouilles.|
ÉTAT|Territoire organisé avec un gouvernement, des lois et une population. Aussi : situation d'une chose (en bon état), ou unité d'une fédération (les États-Unis).|
ÉTÉ|Saison la plus chaude, de juin à septembre : jours longs et vacances.|
ÉTENDARD|Drapeau de guerre, ou drapeau qui sert de signe de ralliement. Au figuré : symbole d'une cause.|
ÉTHIOPIE|Pays de la Corne de l'Afrique, jamais colonisé. Sa capitale est Addis-Abeba.|
ÉTHIQUE|Réflexion sur la morale : ce qui est bien et mal. Aussi : ensemble de règles de conduite d'un groupe ou d'un métier.|
ÉTINCELLE|Petite particule incandescente ou décharge électrique brève et lumineuse. Au figuré : ce qui déclenche une explosion.|
ETNA|Plus grand volcan actif d'Europe (environ 3 300 m), en Sicile, très surveillé.|
ÉTOILE DE MER|Animal marin en forme d'étoile à cinq branches, qui vit sur les fonds et se déplace lentement.|
ÉTOILE|Astre qui brille de sa propre lumière, comme le Soleil. Aussi : figure à cinq branches, ou célébrité.|
ÉTOURNEAU|Oiseau noir tacheté, très sociable, qui forme en automne d'immenses nuées aux figures mouvantes.|
ÉTUDE|Pièce de musique conçue pour travailler une difficulté technique. Aussi : travail d'apprentissage, ou analyse approfondie.|
ÉTUDIANT|Personne qui suit des études supérieures à l'université ou en école.|
ÉTYMOLOGIE|Origine d'un mot et évolution de son sens au fil du temps.|L'étymologie de « salaire » vient du latin « sal », le sel.
EUCALYPTUS|Grand arbre australien aux feuilles parfumées, dont les koalas sont friands. Son huile soulage le nez bouché.|
EUPHÉMISME|Façon d'adoucir une idée dure ou choquante en la disant autrement.|Dire « il nous a quittés » pour « il est mort » est un euphémisme.
EUPHORIE|Sentiment de grand bien-être et de joie intense, parfois excessive.|
EUPHRATE|Fleuve de Mésopotamie, avec le Tigre : il a nourri les premières grandes civilisations.|
EURIPIDE|Poète tragique grec du Ve siècle av. J.-C., connu pour ses héroïnes : Médée, Les Troyennes, Les Bacchantes.|
EUROPE|Continent à l'ouest de l'Asie, qu'on appelle parfois le « vieux continent ». Aussi : l'Union européenne.|
ÉVAPORATION|Passage lent d'un liquide à l'état de gaz, à sa surface, sans ébullition. C'est ainsi que sèche le linge.|
EVEREST|Plus haut sommet du monde, à 8 849 m, dans l'Himalaya, entre le Népal et la Chine.|
ÉVIER|Grand bac de cuisine avec un robinet, pour faire la vaisselle.|
ÉVOLUTION|Transformation lente des espèces vivantes au fil des générations, expliquée par Darwin avec la sélection naturelle.|
EXALTATION|Grande excitation de l'esprit, enthousiasme intense. Aussi : fait de glorifier.|
EXAMEN|Épreuve qui sert à mesurer des connaissances. Aussi : inspection attentive, comme un examen médical.|
EXHORTER|Encourager quelqu'un avec insistance à faire quelque chose.|Le coach exhorte l'équipe à ne pas abandonner.
EXIGU|Très petit, trop étroit : qui manque d'espace.|Un studio exigu.
EXIL|Obligation de quitter sa patrie, ou fait de vivre loin d'elle. Victor Hugo a vécu dix-neuf ans en exil.|
EXPÉRIENCE|Connaissance acquise en pratiquant. Aussi : essai scientifique pour vérifier une idée, ou points qui font progresser un personnage de jeu.|
EXPOSITION|Présentation d'œuvres d'art ou d'objets au public. Aussi : orientation d'une maison par rapport au soleil.|
EXTRA-MUROS|Expression latine qui signifie « hors des murs » : à l'extérieur de la ville.|
FABLE|Court récit en vers ou en prose, mettant en scène des animaux, qui se termine par une morale. Celles de La Fontaine sont célèbres.|
FAÇADE|Face avant ou principale d'un bâtiment. Au figuré : apparence trompeuse.|
FACTEUR|Personne qui distribue le courrier et les colis. Aussi : élément qui contribue à un résultat, ou nombre qu'on multiplie.|
FAILLITE|Situation d'une entreprise qui ne peut plus payer ses dettes et doit cesser son activité. Au figuré : échec complet.|
FAISAN|Oiseau de chasse au long plumage coloré, surtout chez le mâle, qui vit dans les bois et les plaines.|
FAIT-DIVERS|Événement de la vie courante (accident, vol) rapporté dans un journal, sans portée politique ou économique.|
FALAISE|Paroi rocheuse verticale en bord de mer, comme à Étretat.|
FALAISES|Parois de craie ou de roche qui bordent la mer. Celles d'Étretat, en Normandie, sont célèbres.|
FALLACIEUX|Qui trompe en ayant l'apparence de la vérité.|Un argument fallacieux.
FAMILLE|Ensemble des parents et des enfants, et de leurs proches. Aussi : groupe d'espèces proches en biologie.|
FANFARE|Orchestre de cuivres et de percussions qui joue dans les défilés. Aussi : bruit éclatant.|
FANTÔME|Esprit d'un mort qui, selon les croyances, revient hanter les vivants, souvent représenté sous un drap blanc.|
FAON|Petit du cerf, du daim ou du chevreuil, au pelage tacheté de blanc.|
FARINE|Poudre fine obtenue en moulant des céréales, surtout le blé, pour faire du pain, des gâteaux et des pâtes.|
FASTE|Grand luxe, grande pompe dans une cérémonie ou une fête. Au pluriel, annales officielles.|
FATALISME|Attitude de celui qui pense que tout est écrit à l'avance et qu'on ne peut rien changer au destin.|
FATIGUE|État de lassitude du corps ou de l'esprit après un effort ou un manque de sommeil.|
FAUCON|Rapace rapide aux ailes pointues, qu'on dresse pour la chasse (fauconnerie). Le faucon pèlerin est l'animal le plus rapide en piqué.|
FAUCONNIER|Personne qui dresse des oiseaux de proie, comme le faucon, pour chasser.|
FAUNE|Ensemble des espèces animales d'une région. Dans la mythologie romaine, dieu des forêts.|
FAUTEUIL|Siège confortable à dossier et accoudoirs. Aussi : place de théâtre, ou poste de député.|
FAUVETTE|Petit oiseau insectivore au chant mélodieux, comme la fauvette à tête noire.|
FAUVISME|Mouvement de peinture né en 1905 : couleurs pures, vives et audacieuses. Matisse et Derain en sont les figures. Un critique avait parlé de « cage aux fauves ».|
FAUX PAS|Maladresse dans la conduite sociale, parole ou geste déplacé. Au sens propre : mauvais pas, trébuchement.|
FÉE|Être féminin imaginaire doté de pouvoirs magiques, dans les contes, comme la marraine de Cendrillon.|
FELDSPATH|Famille de minéraux très répandus dans la croûte terrestre, présents dans le granite. On les utilise en céramique et verrerie.|
FÉLICITÉ|Grand bonheur calme et profond.|
FÉMININ|Genre grammatical de mots comme « table » ou « fleur », par opposition au masculin. Aussi : relatif aux femmes.|
FÉMUR|Os de la cuisse, le plus long et le plus solide du corps humain.|
FENÊTRE|Ouverture dans un mur, fermée par un vitrage, qui laisse passer la lumière et l'air. Aussi : zone d'un écran d'ordinateur.|
FENIL|Lieu où l'on entasse le foin, grange à foin.|
FENOUIL|Légume au bulbe blanc et à saveur d'anis, qu'on mange cru ou cuit. Ses graines parfument les plats.|
FÉODALITÉ|Organisation sociale du Moyen Âge : un seigneur donne une terre (fief) à un vassal en échange de sa fidélité et de son aide militaire.|
FER|Métal gris très courant, de symbole Fe, qui rouille à l'humidité. Allié au carbone, il donne l'acier.|
FERMENT|Micro-organisme (levure, bactérie) ou substance qui provoque une fermentation, comme celle du vin ou du pain.|
FÊTE|Jour de réjouissance ou de célébration, religieuse ou civile, comme Noël ou le 14 juillet. Aussi : réception entre amis.|
FEU ROUGE|Signal lumineux qui impose l'arrêt aux véhicules, à un carrefour. S'il est vert, on passe ; s'il est orange, on ralentit.|
FEUILLE|Partie verte d'une plante, qui capte la lumière pour fabriquer sa nourriture (photosynthèse). Aussi : feuille de papier.|
FEUILLETON|Récit publié par épisodes dans un journal ou à la télévision. Au figuré : affaire qui dure et dont les rebondissements se succèdent.|
FIBRE|Fin filament : fibre textile (coton), fibre de verre, ou fibre alimentaire des légumes. Aussi : sensibilité, comme « avoir la fibre artistique ».|
FIBULE|Broche de l'Antiquité, sorte d'épingle de sûreté qui servait à fermer un manteau.|
FICHIER|Ensemble d'informations enregistré sous un nom dans un ordinateur : texte, image, musique. Aussi : boîte de fiches de classement.|
FIDÉLITÉ|Qualité de celui qui reste attaché à quelqu'un ou à ses engagements. Aussi : exactitude (fidélité d'une copie).|
FIEF|Terre qu'un seigneur donnait à son vassal, au Moyen Âge, en échange de sa fidélité. Au figuré : domaine réservé.|
FIÈVRE|Température du corps supérieure à 38 °C, souvent signe d'une infection : le corps se défend.|
FIGURANT|Acteur qui joue un rôle muet ou sans importance, au second plan, dans un film ou une pièce.|
FILET|Réseau de mailles, de ficelle ou de fil, qui sert à attraper (pêche), à séparer (tennis, volley) ou à retenir (filet à provisions). Aussi : morceau de viande ou de poisson.|
FILM|Œuvre de cinéma : histoire en images animées avec du son. Aussi : mince pellicule (film plastique).|
FILTRE|Dispositif qui retient les impuretés d'un liquide, d'un gaz ou d'une lumière (filtre à café, filtre photo).|
FINLANDE|Pays du nord de l'Europe, aux milliers de lacs et de forêts, où l'on prétend que vit le Père Noël. Capitale : Helsinki.|
FISCALITÉ|Ensemble des règles qui organisent les impôts et les taxes d'un pays.|
FJORD|Vallée creusée par un glacier, puis envahie par la mer : longue entaille aux parois abruptes. Typique de la Norvège.|
FLAMANT|Grand oiseau échassier rose, au long cou courbe, qui vit en groupes dans les lagunes. Il est rose à cause de sa nourriture.|
FLAN|Entremets cuit fait d'œufs, de lait et de sucre ; ou tarte à la crème. Aussi : disque de métal avant d'être une pièce.|
FLAUBERT|Gustave Flaubert (1821-1880), romancier français, auteur de Madame Bovary et de L'Éducation sentimentale. Il est célèbre pour sa recherche du mot juste.|
FLÈCHE|Projectile long et mince, à pointe, lancé avec un arc. Aussi : signe qui indique une direction.|
FLÉCHETTES|Jeu où l'on lance de petites flèches sur une cible ronde divisée en secteurs numérotés.|
FLEGME|Calme imperturbable devant les événements, sans montrer ses émotions. On dit que les Anglais ont du flegme.|
FLEUR|Partie colorée d'une plante, qui devient fruit après la fécondation. On en offre en bouquet.|
FLEUVE|Grand cours d'eau qui se jette dans la mer ou l'océan, contrairement à une rivière qui se jette dans un autre cours d'eau.|
FLORE|Ensemble des espèces de plantes d'une région. Aussi : déesse romaine des fleurs.|
FLORENCE|Ville de Toscane, en Italie, berceau de la Renaissance, dirigée par les Médicis. Elle abrite le Dôme et les Offices.|
FLOTTILLE|Groupe de petits bateaux qui naviguent ensemble.|
FLUOR|Gaz très réactif (numéro 9) utilisé dans les dentifrices pour renforcer l'émail des dents.|
FLUORINE|Minéral formé de fluorure de calcium, souvent coloré, qui peut être fluorescent. On l'appelle aussi fluorite.|
FLÛTE|Instrument à vent à embouchure, en forme de tube, dans lequel on souffle. Aussi : pain long et fin, ou verre à champagne.|
FOIE|Gros organe sous les côtes, à droite, qui filtre le sang et fabrique la bile. Le foie gras est celui d'une oie ou d'un canard.|
FONCTION|En mathématiques, relation qui à chaque nombre x associe un seul nombre y. Aussi : rôle d'une personne ou d'un objet.|La fonction f(x) = 2x double chaque nombre.
FONDUE|Plat de fromage fondu (fondue savoyarde) dans lequel on trempe du pain. Il existe aussi la fondue bourguignonne (viande trempée dans l'huile).|
FOOTBALL|Sport où deux équipes de onze joueurs s'affrontent avec un ballon rond qu'on frappe du pied, pour marquer des buts. Sport le plus populaire du monde.|
FORCE|Capacité à agir, à pousser ou à résister, physique ou morale. En physique, ce qui peut modifier le mouvement d'un corps.|
FORÊT|Grande étendue couverte d'arbres. C'est un écosystème qui abrite beaucoup d'animaux et de plantes.|
FORGE|Atelier où l'on chauffe le métal pour le battre et le façonner, avec un feu et une enclume. Le forgeron y travaille.|
FORME|Aspect extérieur d'un objet ou d'une figure. Aussi : bonne condition physique (« être en forme »).|
FORMULE|Écriture qui résume une règle mathématique ou la composition d'une molécule (H2O). Aussi : expression toute faite, ou type d'abonnement.|
FORUM|Espace de discussion sur internet, où chacun peut poster des messages. Dans la Rome antique, place publique centrale.|
FOSSILE|Reste ou trace d'un être vivant ancien conservé dans la roche : os, coquille, empreinte.|
FOUDRE|Décharge électrique entre un nuage et le sol. Elle peut tomber sur les arbres ou les bâtiments.|
FOUGÈRE|Plante sans fleurs, aux grandes feuilles découpées (frondes), qui pousse dans les sous-bois humides.|
FOULARD|Carré de tissu léger, souvent en soie, qu'on noue autour du cou ou sur la tête.|
FOULQUE|Oiseau d'eau noir, au bec et au front blancs, qui nage sur les étangs. On l'appelle aussi macroule.|
FOUR|Appareil de cuisine fermé, qui chauffe pour cuire les aliments. Aussi : échec d'un spectacle (faire un four).|
FOURCHETTE|Couvert à dents (en général quatre) pour piquer les aliments et les porter à la bouche.|
FOURMI|Petit insecte social qui vit en colonies dans une fourmilière et travaille sans relâche, comme dans la fable.|
FOURMILIER|Mammifère d'Amérique du Sud, au long museau sans dents et à la langue collante, qui se nourrit de fourmis et de termites.|
FRACTION|Écriture d'un nombre sous forme de quotient de deux nombres : 1/2, 3/4. Aussi : petite partie.|
FRACTURE|Cassure d'un os, causée par un choc ou une chute. On la soigne avec un plâtre ou une opération.|
FRAG|Dans un jeu de tir, élimination d'un adversaire. Le mot vient de « fragmentation ».|
FRAISE|Petit fruit rouge et sucré, parfumé, dont les graines sont à l'extérieur. Pousse au printemps.|
FRAMBOISE|Petite baie rouge, fragile, composée de petits grains juteux, qui pousse sur un framboisier.|
FRAMERATE|Nombre d'images affichées chaque seconde, exprimé en FPS (images par seconde). Autour de 60, l'animation paraît fluide ; sous 30, elle saccade.|Mon framerate chute à 20 FPS dès qu'il y a trop d'ennemis.
FRANCE|Pays d'Europe de l'Ouest dont la capitale est Paris, et dont l'hymne est la Marseillaise.|
FRANCFORT|Grande ville de l'Allemagne, centre financier, siège de la Banque centrale européenne.|
FRANCHISE|Sincérité de celui qui dit ce qu'il pense. Aussi : part des frais qui reste à la charge de l'assuré, ou droit d'exploiter une marque.|
FRÉGATE|Navire de guerre rapide à voiles, autrefois ; aujourd'hui, navire d'escorte. Aussi grand oiseau de mer tropical.|
FREIN|Dispositif qui permet de ralentir ou d'arrêter un véhicule. Au figuré : ce qui retient.|
FRELON|Grosse guêpe aux couleurs jaune et brun, dont la piqûre est douloureuse. Le frelon asiatique est un envahisseur.|
FRÊNE|Grand arbre aux feuilles composées de nombreuses folioles, au bois souple et résistant, utilisé pour les manches d'outils.|
FRÉQUENCE|Nombre de fois qu'un phénomène se répète en une seconde (mesurée en hertz) ; ou nombre de fois qu'il se produit en général.|
FRÈRE|Garçon qui a les mêmes parents qu'un autre enfant. Aussi : moine, ou ami proche.|
FRESQUE|Peinture réalisée sur un mur dont l'enduit est encore frais, pour que la couleur s'y fixe. La Chapelle Sixtine en est un exemple.|
FRICTION|Frottement de deux surfaces l'une contre l'autre. Au figuré : tension entre des personnes.|
FRIGO|Abréviation familière de « réfrigérateur » : appareil qui conserve les aliments au frais.|
FROID|Faible température, contraire de chaud. Aussi : sentiment de distance (accueil froid).|
FROMAGE|Aliment fait de lait caillé, comme le camembert, le brie ou l'emmental. La France en compte plus de mille.|
FRONDE|Révolte de parlementaires et de grands seigneurs contre le ministre Mazarin et la régente Anne d'Autriche, de 1648 à 1653, pendant l'enfance de Louis XIV.|
FRONT|Partie du visage entre les sourcils et les cheveux. Aussi : ligne de combat d'une armée.|
FRONTIÈRE|Ligne qui sépare deux pays ou deux régions, parfois marquée par une barrière ou un fleuve.|
FRONTON|Partie triangulaire au-dessus de l'entrée d'un temple ou d'un bâtiment. Aussi : mur du jeu de pelote basque.|
FRUGAL|Qui se contente de peu, surtout en nourriture : simple et peu abondant.|
FRUIT|Partie de la plante qui contient les graines, souvent sucrée et comestible : pomme, orange, cerise.|
FUGUE|Composition musicale où plusieurs voix reprennent tour à tour le même thème. Bach en est le maître. Autre sens : départ brusque de chez soi.|
FUJI|Plus haut volcan du Japon (3 776 m), sacré, de forme parfaitement conique, souvent enneigé. Le mont Fuji.|
FUSAIN|Bâtonnet de charbon de bois dont on se sert pour dessiner. Aussi : arbuste.|
FUSÉE|Engin propulsé par un moteur à réaction, qui s'élève dans l'espace. Aussi : pièce d'artifice qui monte en l'air.|
FUSIBLE|Petit fil qui fond en cas de surintensité pour couper le courant et protéger l'installation. On dit que « les plombs sautent ».|
FUSION|Passage d'un corps de l'état solide à l'état liquide. En physique nucléaire : union de deux noyaux légers qui libère de l'énergie, comme dans le Soleil.|
FUTILE|Sans importance ou sans intérêt : qui n'a pas de valeur ni d'utilité.|
GALAXIE|Immense ensemble d'étoiles, de gaz et de poussières. La nôtre s'appelle la Voie lactée.|
GALÈNE|Minerai de plomb, d'un gris métallique brillant (sulfure de plomb).|
GALÈRE|Navire de guerre à rames et à voiles, où ramaient des esclaves ou des forçats. Au figuré : situation pénible.|
GALERIE|Lieu où l'on expose et vend des œuvres d'art. Aussi : couloir long, passage souterrain.|
GAMBIT|Aux échecs, ouverture où l'on sacrifie volontairement un pion (ou une pièce) pour obtenir ensuite un avantage de position.|Le gambit de la Dame est une ouverture célèbre.
GANGE|Fleuve sacré de l'Inde, qui naît dans l'Himalaya et se jette dans le golfe du Bengale. Les hindous s'y baignent pour se purifier.|
GANT|Vêtement qui couvre la main, avec un compartiment pour chaque doigt, contre le froid ou pour protéger.|
GARAGE|Local où l'on abrite une voiture. Aussi : atelier de réparation automobile.|
GARDE-FOU|Barrière ou rambarde qui empêche de tomber dans le vide. Au figuré : ce qui protège contre les excès.|
GARDE-MANGER|Placard ou petite armoire aérée où l'on conserve les aliments, à l'abri des insectes.|
GARDE-ROBE|Ensemble des vêtements d'une personne. À l'origine, pièce où l'on rangeait les robes et les habits.|
GARDIEN|Joueur qui défend le but et peut utiliser les mains. Aussi : personne qui surveille un lieu ou protège.|
GARE|Lieu d'arrêt des trains où montent et descendent les voyageurs.|
GARGOUILLE|Gouttière de pierre qui rejette l'eau de pluie loin du mur, souvent sculptée en monstre sur les cathédrales.|
GARONNE|Fleuve du sud-ouest de la France, qui naît dans les Pyrénées, traverse Toulouse et Bordeaux, et forme l'estuaire de la Gironde.|
GASTON|Gaston Lagaffe, personnage de bande dessinée de Franquin, employé de bureau paresseux et gaffeur, qui invente des machines absurdes.|
GÂTEAU|Pâtisserie sucrée, cuite au four, qu'on mange en dessert ou pour un anniversaire.|
GAUFRE|Pâtisserie cuite dans un moule quadrillé, croustillante, qu'on mange sucrée, souvent avec du sucre glace ou de la chantilly.|
GAUGUIN|Paul Gauguin (1848-1903), peintre français qui s'installa à Tahiti et peignit des scènes aux couleurs vives.|
GAULE|Ancien pays des Gaulois, correspondant surtout à la France actuelle et à la Belgique. Vercingétorix l'a défendue contre Jules César.|
GAULOIS|Habitant de la Gaule, ancien peuple celte qui vivait en France avant la conquête romaine. Astérix est un Gaulois.|
GAZ|État de la matière sans forme ni volume propres, qui occupe tout l'espace disponible, comme l'air. Aussi : combustible domestique.|
GAZELLE|Petite antilope gracieuse et rapide, aux grands yeux, qui vit dans les savanes et les déserts.|
GÉANT|Être de taille démesurée, dans les contes et les légendes. Au figuré : très grande entreprise, ou personne exceptionnelle.|
GÉLÉE|Gel léger du petit matin, qui dépose une fine couche de givre blanc sur l'herbe. Aussi : préparation à base de jus de fruit.|
GÉLINOTTE|Oiseau forestier proche du tétras, au plumage tacheté, qu'on chasse comme gibier.|
GENDARME|Policier de la gendarmerie, qui dépend de l'armée et patrouille surtout hors des grandes villes. Aussi : dit d'un agent de police en général.|
GÈNE|Portion d'ADN qui contient une consigne pour fabriquer une protéine : c'est ainsi que se transmettent certains caractères, comme la couleur des yeux.|
GÉNÉRATEUR|Appareil qui produit de l'électricité ou toute autre forme d'énergie. Aussi : ce qui engendre.|
GÉNÉRIQUE|Liste des noms des participants à un film ou une émission, au début ou à la fin. Aussi : médicament copie d'un autre.|
GÉNÉROSITÉ|Qualité de celui qui donne sans compter, de son argent, de son temps ou de son cœur. Aussi : grandeur d'âme.|
GÊNES|Grand port italien de Ligurie, ville natale de Christophe Colomb.|
GÉNÉTIQUE|Science de l'hérédité : elle étudie les gènes et la façon dont ils transmettent les caractères d'une génération à l'autre.|
GENETTE|Petit animal carnivore, élancé, tacheté, à longue queue annelée. Il vit surtout en Afrique et dans le sud de l'Europe, et chasse la nuit.|
GENÈVE|Ville suisse au bord du lac Léman, siège de l'ONU européenne et de la Croix-Rouge. Elle est aussi la capitale de l'horlogerie.|
GÉNIE|Dans les contes, esprit surnaturel qui exauce les vœux, comme celui de la lampe d'Aladin. Aussi : grande intelligence créatrice, ou discipline technique (génie civil).|
GÉNOME|Ensemble complet des gènes (de l'ADN) d'un être vivant. Le génome humain a été séquencé en 2003.|
GENOU|Articulation entre la cuisse et la jambe, qui permet de plier la jambe.|
GENTIANE|Plante de montagne à fleurs bleues ou jaunes, dont la racine amère sert à faire une liqueur.|
GÉOLOGIE|Science qui étudie la Terre : ses roches, son histoire, ses volcans, ses séismes.|
GÉOMÉTRIE|Branche des mathématiques qui étudie les figures (points, droites, cercles, solides), leurs formes, leurs mesures.|
GÉRANIUM|Plante à fleurs rouges, roses ou blanches, très courante sur les balcons et les rebords de fenêtre.|
GEYSER|Source d'eau chaude qui jaillit par intermittence en un puissant jet de vapeur. Le mot vient d'un geyser islandais, Geysir.|
GHANA|Pays d'Afrique de l'Ouest, sur le golfe de Guinée. Sa capitale est Accra.|
GIDE|André Gide (1869-1951), écrivain français, auteur de L'Immoraliste et des Faux-monnayeurs. Prix Nobel de littérature en 1947.|
GIGOT|Cuisse d'agneau ou de mouton, rôtie au four, plat traditionnel de Pâques.|
GILET|Vêtement sans manches qu'on boutonne ou ferme sur le devant, qu'on porte sous une veste. Gilet de sauvetage, gilet jaune.|
GINGEMBRE|Racine épaisse, au goût piquant et citronné, utilisée en cuisine, en infusion et dans les pains d'épices.|
GIONO|Jean Giono (1895-1970), écrivain provençal, auteur de Regain, de Colline et du Hussard sur le toit.|
GIOTTO|Peintre et architecte florentin (vers 1267-1337), considéré comme un précurseur de la Renaissance : ses personnages ont du volume et des émotions.|
GIRAFE|Animal d'Afrique au cou très long, le plus grand animal terrestre, qui mange les feuilles des acacias.|
GLACE|Eau à l'état solide, qui se forme à 0 °C. Aussi : crème glacée, ou miroir.|
GLACIER|Grande masse de glace qui s'écoule lentement le long d'une vallée de montagne. Aussi : marchand de glaces.|
GLANDE|Organe qui fabrique et libère une substance : la thyroïde, les glandes sudoripares (sueur), les glandes salivaires.|
GLASGOW|Plus grande ville d'Écosse, ancien grand port industriel sur la Clyde.|
GLORIOLE|Petite vanité, orgueil tiré de choses sans importance.|
GLOSSAIRE|Liste alphabétique de mots difficiles, avec leur définition, souvent placée à la fin d'un livre.|
GLUCOSE|Sucre simple, principale source d'énergie des cellules. Il circule dans le sang : c'est le taux dont parle la glycémie.|
GLYCÉMIE|Taux de sucre (glucose) dans le sang. Elle est mesurée notamment chez les personnes diabétiques.|
GLYCINE|Plante grimpante aux grappes parfumées de fleurs mauves, qui orne souvent les façades.|
GOBELET|Petit récipient sans anse, en métal, plastique ou carton, pour boire. Aussi : cornet à dés.|
GOBI|Grand désert d'Asie, entre la Mongolie et la Chine, aux hivers très froids.|
GOÉLAND|Gros oiseau marin aux ailes puissantes et au cri strident, qui niche sur les côtes et suit les bateaux.|
GOLF|Sport où l'on frappe une petite balle avec des clubs, afin de la faire entrer dans des trous, le moins de coups possible.|
GOMME|Petit objet en caoutchouc qui sert à effacer les traces de crayon. Aussi : matière gluante extraite des arbres.|
GONFALON|Bannière médiévale, surtout en Italie, portée en procession ou à la guerre.|
GORGE|Vallée étroite et profonde, aux parois très rapprochées. Aussi : partie du cou, ou la gorge d'une personne.|
GORILLE|Plus grand des primates, vivant en forêt africaine, en groupes dirigés par un mâle au dos argenté. Aussi : garde du corps.|
GOTHIQUE|Style d'architecture du Moyen Âge, aux voûtes sur croisées d'ogives et aux hauts vitraux, comme Notre-Dame de Paris.|
GOUACHE|Peinture à l'eau, épaisse et opaque, qui donne des couleurs vives et mates. Aussi : le tableau fait avec.|
GOUDRON|Substance noire et collante issue du pétrole ou du charbon, utilisée pour recouvrir les routes. Aussi : résidu du tabac.|
GOUFFRE|Trou naturel très profond dans le sol ou dans la mer, aux parois abruptes. Au figuré : gros dépense, abîme.|
GOUJON|Petit poisson d'eau douce, aussi appelé « poisson blanc », qu'on mange frit. Aussi : petite tige de bois ou de métal.|
GOUTTIÈRE|Conduit au bord d'un toit, qui recueille l'eau de pluie et la dirige vers un tuyau.|
GOUVERNAIL|Plaque articulée à l'arrière d'un bateau, actionnée par la barre, qui sert à le diriger. Au figuré : la direction d'une affaire.|
GOYA|Francisco de Goya (1746-1828), peintre espagnol, auteur des Désastres de la guerre et du Tres de Mayo.|
GRAMMAIRE|Ensemble des règles qui expliquent comment les mots se combinent pour former des phrases correctes dans une langue.|
GRANIT|Roche très dure, grise ou rose, formée de cristaux de quartz, mica et feldspath. On la trouve en Bretagne et dans les Vosges.|
GRAPHIQUE|Représentation visuelle de données par des points, des courbes ou des barres. Aussi : relatif au dessin ou à l'écriture.|
GRAPHITE|Forme du carbone, noire et douce, qui laisse une trace : c'est la « mine » des crayons à papier.|
GRATIN|Plat recouvert d'une croûte dorée au four, de fromage ou de chapelure. « Le gratin » : l'élite.|
GRATTE-CIEL|Immeuble très haut, de nombreux étages, qui semble « gratter le ciel ». Les premiers sont apparus à Chicago et à New York.|
GRAVITÉ|Force qui attire les corps les uns vers les autres. Sur Terre, elle nous maintient au sol et fait tomber les objets.|
GRAVURE|Art de tracer des motifs sur une plaque de bois ou de métal, qui, encrée, sert à imprimer. Aussi : l'image obtenue.|
GRÈCE|Pays du sud-est de l'Europe, berceau de la démocratie et des Jeux olympiques. Capitale : Athènes.|
GREFFE|Transplantation d'un organe, d'un tissu ou d'une partie de plante sur un autre. On greffe un rein, de la peau, ou un arbre fruitier.|
GRÊLE|Pluie de grains de glace durs, les grêlons, formés dans les nuages d'orage. Elle abîme les récoltes.|
GRENIER|Pièce sous le toit d'une maison, pour entreposer. Autrefois, endroit où l'on stockait le grain.|
GRENOBLE|Ville au pied des Alpes, dans l'Isère, entourée de montagnes, grand centre universitaire et scientifique.|
GRENOUILLE|Petit amphibien à peau lisse, aux pattes arrière puissantes, qui coasse et sait sauter. Son petit est le têtard.|
GRÈVE|Arrêt collectif du travail pour obtenir quelque chose de l'employeur. Aussi : plage de galets ou de sable.|
GRIFFON|Animal imaginaire, mi-lion mi-aigle. Aussi : race de chien à poil dur.|
GRILLADE|Viande ou poisson cuit sur la braise ou sur un gril.|
GRILLE-PAIN|Appareil électrique qui grille des tranches de pain de mie. On dit aussi « toaster ».|
GRIND|Dans un jeu vidéo, répétition d'actions longues et peu amusantes pour gagner de l'expérience ou des objets.|
GRIS|Couleur entre le blanc et le noir, comme la cendre ou les nuages d'orage.|
GRIVE|Petit oiseau chanteur qui se nourrit de baies, notamment de raisin. « Soûl comme une grive » : ivre.|
GROENLAND|Plus grande île du monde, couverte de glace, au nord-est du Canada. Territoire autonome danois. Capitale : Nuuk.|
GROTTE|Cavité naturelle creusée dans la roche, en montagne ou sur la côte.|
GRUE|Grande machine de chantier qui soulève et déplace de lourdes charges. Aussi : grand oiseau migrateur à longues pattes.|
GUADELOUPE|Archipel des Antilles françaises en forme de papillon, département d'outre-mer. Sa préfecture est Basse-Terre.|
GUÉPARD|Félin tacheté très élancé, l'animal terrestre le plus rapide du monde (plus de 100 km/h sur de courtes distances).|
GUÊPE|Insecte rayé jaune et noir, à aiguillon, qui pique et construit un nid en papier mâché. Taille de guêpe : très fine.|
GUÉRITE|Petite cabine où s'abrite une sentinelle qui surveille une entrée.|
GUERRE|Conflit armé entre pays, groupes ou peuples. Aussi : lutte (guerre des prix). Les deux guerres mondiales ont eu lieu en 1914-18 et 1939-45.|
GUILDE|Association de marchands ou d'artisans au Moyen Âge, qui défendait ses intérêts et ses règles de métier. Aussi : équipe de joueurs dans un jeu en ligne.|
GUILLOTINE|Machine à trancher la tête, adoptée en France en 1792 comme un moyen d'exécution jugé plus humain. Utilisée jusqu'en 1977, supprimée en 1981.|
GUIMAUVE|Confiserie molle, blanche ou rose, à base de sucre et de blanc d'œuf. À l'origine, plante dont la racine servait à la fabriquer.|
GUITARE|Instrument à cordes pincées ou grattées, avec une caisse en forme de huit et un long manche, à six cordes en général.|
GUTENBERG|Johannes Gutenberg (vers 1400-1468), inventeur allemand de l'imprimerie à caractères mobiles en Europe, vers 1450. Il imprima la Bible.|
GYPSE|Roche tendre blanche, qui, chauffée, donne le plâtre.|
GYROSCOPE|Appareil formé d'une roue qui tourne très vite et garde son orientation. Il sert à stabiliser les bateaux, avions et se trouve dans les téléphones.|
HAIKU|Très court poème japonais de trois vers (traditionnellement 5, 7 et 5 syllabes), qui évoque un instant de nature.|
HAINE|Sentiment d'aversion violente envers quelqu'un, avec le désir de lui nuire. Contraire de l'amour.|
HAÏTI|Pays des Caraïbes occupant l'ouest de l'île d'Hispaniola, première république noire indépendante (1804). Sa capitale est Port-au-Prince.|
HALLEBARDE|Arme d'hast : un long bâton terminé par un fer en forme de hache et de pointe. Les gardes suisses en portent encore.|
HAMAC|Lit de toile ou de filet suspendu entre deux points d'attache, qui se balance. Inventé par les peuples d'Amérique du Sud.|
HAMBURGER|Sandwich composé d'un pain rond et d'un steak haché, avec salade, fromage et sauce.|
HAMSTER|Petit rongeur trapu aux joues extensibles, élevé comme animal de compagnie. Il court dans sa roue la nuit.|
HANDBALL|Sport d'équipe où l'on marque en lançant la balle à la main dans un but, sur un terrain avec zone de gardien. Se joue à sept.|
HANNIBAL|Général carthaginois (247-183 av. J.-C.) qui a franchi les Alpes avec ses éléphants pour attaquer Rome pendant la deuxième guerre punique.|
HANOÏ|Capitale du Vietnam, dans le nord du pays.|
HARANGUE|Discours solennel et vigoureux qu'on adresse à une foule ou à des soldats pour les convaincre ou les motiver.|
HARENG|Poisson de mer argenté qui vit en bancs. On le mange frais, fumé (saur) ou mariné.|
HARICOT|Plante légumineuse dont on mange les graines (haricot blanc, rouge) ou les gousses (haricot vert).|
HARMONICA|Petit instrument à anches métalliques qu'on tient à la bouche et dans lequel on souffle ou aspire. Typique du blues et de la country.|
HARPE|Grand instrument à cordes verticales qu'on pince avec les doigts. Dans les images, les anges en jouent.|
HASARD|Ce qui arrive sans cause connue ni volonté : tirer un dé, par exemple.|
HAUBERT|Longue cotte de mailles qui protégeait le corps du chevalier.|
HAUT-DE-FORME|Chapeau d'homme rigide, haut et cylindrique, en soie, porté dans les cérémonies. Le magicien en tire un lapin.|
HAUT-PARLEUR|Appareil qui transforme un signal électrique en son, et le diffuse : l'enceinte d'une chaîne hi-fi, d'un téléphone.|
HAUTBOIS|Instrument à vent en bois, à anche double, au son clair et aigu. C'est lui qui donne le la à l'orchestre.|
HAVANE|Capitale de Cuba, avec ses vieilles voitures américaines et son quartier colonial.|
HAWAÏ|Archipel américain du Pacifique, au milieu de l'océan, avec des volcans, des plages de surf et la capitale Honolulu.|
HÉDONISME|Doctrine ou attitude qui fait du plaisir le but de la vie.|
HÉGÉMONIE|Domination d'un pays, d'un groupe ou d'une idée sur les autres.|
HÉLICE|Ensemble de pales qui tournent autour d'un axe pour propulser un bateau ou un avion. Aussi : forme de spirale, comme l'ADN.|
HÉLIUM|Gaz plus léger que l'air, qui ne brûle pas, de symbole He. Il fait voler les ballons et rend la voix aiguë.|
HELSINKI|Capitale de la Finlande, port sur la mer Baltique.|
HÉMATITE|Minerai de fer rouge (oxyde de fer), l'une des principales sources de fer.|
HEMINGWAY|Ernest Hemingway (1899-1961), écrivain américain, auteur du Vieil Homme et la Mer. Prix Nobel en 1954.|
HÉMISPHÈRE|Moitié de la Terre : Nord et Sud, ou Est et Ouest. Aussi : moitié du cerveau.|
HÉMISTICHE|Moitié d'un vers, séparée de l'autre par une pause (la césure). L'alexandrin en compte deux de six syllabes.|
HÉMOGLOBINE|Protéine rouge des globules rouges qui transporte l'oxygène dans le sang.|
HÉPATITE|Inflammation du foie, causée par un virus (A, B, C), l'alcool ou des médicaments.|
HÉRALDIQUE|Qui concerne les blasons et les armoiries, ou science qui les étudie : leurs couleurs, figures et règles de description.|
HÉRAUT|Officier du Moyen Âge qui portait les messages et annonçait les cérémonies, et connaissait les blasons. Au figuré : annonciateur.|
HERBE|Plante basse et verte qui couvre le sol des prés et des pelouses. Aussi : plante aromatique ou médicinale.|
HERCULE|Héros de la mythologie romaine (Héraclès chez les Grecs), célèbre pour sa force et ses douze travaux.|
HÉRÉSIE|Doctrine qui s'écarte de la doctrine officielle d'une religion. Au figuré : opinion qui heurte les idées reçues.|
HÉRISSON|Petit mammifère nocturne au dos couvert de piquants. Menacé, il se met en boule. Il mange des insectes et des limaces.|
HÉRITIER|Personne qui reçoit un héritage ou la succession de quelqu'un. Au figuré : continuateur.|
HERMINE|Petit animal au pelage brun l'été et blanc l'hiver. Sa fourrure blanche ornait les manteaux des rois. Symbole de la Bretagne.|
HERMITAGE|Immense musée de Saint-Pétersbourg, installé dans l'ancien palais d'Hiver des tsars, avec des millions d'œuvres.|
HÉROÏNE|Personnage principal féminin d'une histoire. Aussi : drogue dangereuse (attention à l'orthographe).|
HÉRON|Grand oiseau échassier à long cou et long bec, qui pêche, immobile, au bord de l'eau.|
HÉROS|Personnage principal d'une histoire. Aussi : personne qui fait preuve d'un grand courage. Au féminin : héroïne.|
HÊTRE|Grand arbre de forêt à écorce lisse et grise, qui donne les faines, ses petits fruits.|
HEURE|Durée de 60 minutes, vingt-quatrième partie d'un jour. Aussi : moment précis de la journée.|
HEXAGONE|Figure plane à six côtés. Par extension, surnom de la France métropolitaine, dont la forme rappelle cette figure.|
HIBISCUS|Fleur tropicale à grands pétales colorés. Certaines variétés donnent une infusion rouge, la bissap.|
HIBOU|Oiseau de proie nocturne, avec de grands yeux ronds et des aigrettes sur la tête (les « oreilles »). Il vole sans bruit.|
HIÉROGLYPHE|Signe de l'écriture égyptienne ancienne : un dessin qui représente un son, une idée ou un objet. Champollion les a déchiffrés en 1822.|
HIMALAYA|Plus haute chaîne de montagnes du monde, en Asie, avec l'Everest (8 849 m). Son nom signifie « demeure des neiges ».|
HIPPOCAMPE|Petit poisson dont la tête évoque celle d'un cheval et dont la queue s'enroule. C'est le mâle qui porte les œufs.|
HIPPOPOTAME|Gros mammifère d'Afrique qui passe la journée dans l'eau des fleuves. Le mot signifie « cheval de rivière ».|
HIRONDELLE|Petit oiseau migrateur à queue en fourche, qui revient au printemps. Elle construit son nid en boue sous les toits. « Une hirondelle ne fait pas le printemps ».|
HITBOX|Zone invisible attachée à un personnage de jeu vidéo : c'est elle, et non le dessin à l'écran, qui décide si un coup ou un projectile vous touche.|Sa hitbox est plus petite que son sprite : le coup a l'air de toucher mais passe à côté.
HIVER|Saison la plus froide de l'année, de décembre à mars dans l'hémisphère nord : neige, jours courts.|
HOMARD|Grand crustacé marin à grosses pinces, bleu foncé vivant, qui devient rouge à la cuisson.|
HOMÉLIE|Sermon simple fait par le prêtre à la messe, pour commenter les lectures.|
HOMÈRE|Poète grec de l'Antiquité, à qui l'on attribue l'Iliade (guerre de Troie) et l'Odyssée (retour d'Ulysse). On ne sait presque rien de lui, et son existence même est discutée.|
HOMONYME|Mot qui s'écrit ou se prononce comme un autre, mais ne veut pas dire la même chose.|« Vert », « verre » et « ver » sont homonymes.
HONGRIE|Pays d'Europe centrale traversé par le Danube. Sa capitale est Budapest.|
HONNEUR|Sentiment de sa propre dignité et respect de ses engagements. « Parole d'honneur » : promesse sacrée.|
HÔPITAL|Établissement où l'on soigne les malades et les blessés, avec des médecins, infirmiers et lits.|
HOPLITE|Soldat grec de l'Antiquité, lourdement armé (casque, bouclier rond, lance), qui combattait en rangs serrés, la phalange.|
HORACE|Poète latin du Ier siècle av. J.-C., auteur des Odes et de l'Art poétique. Aussi un héros d'une pièce de Corneille.|
HORIZON|Ligne lointaine où le ciel semble toucher la terre ou la mer. Au figuré : perspectives d'avenir.|
HORLOGE|Grand appareil qui indique l'heure, fixe ou posé : à pendule, à cadran. « Horloge biologique » : rythme naturel du corps.|
HORMONE|Substance fabriquée par une glande et transportée par le sang, qui règle certaines fonctions du corps : croissance, sommeil, stress.|
HORTENSIA|Arbuste aux grosses boules de fleurs bleues, roses ou blanches, selon l'acidité du sol.|
HUBLOT|Petite fenêtre ronde et épaisse d'un navire ou d'un avion. Aussi : vitre d'un lave-linge.|
HUDSON|Fleuve de l'État de New York, qui se jette dans l'Atlantique à New York.|
HUGO|Victor Hugo (1802-1885), écrivain français : Les Misérables, Notre-Dame de Paris, des poèmes aussi.|
HUISSIER|Officier de justice qui remet les convocations, constate des faits et fait exécuter les décisions de justice.|
HUÎTRE|Coquillage qui vit fixé sur les rochers, qu'on mange cru. Certaines fabriquent des perles.|
HUMÉRUS|Os du bras, entre l'épaule et le coude.|
HUMIDITÉ|Quantité de vapeur d'eau contenue dans l'air ou dans un matériau. Aussi : humidité sur les murs d'une maison.|
HUMILITÉ|Modestie sincère, fait de ne pas se croire supérieur aux autres et de reconnaître ses limites.|
HUMUS|Couche de terre sombre et riche, formée par la décomposition des feuilles et des plantes mortes. Il nourrit les plantes.|
HUPPE|Oiseau roux et noir et blanc, reconnaissable à sa crête de plumes qu'il dresse. Le mot désigne aussi cette crête.|
HYDRAULIQUE|Qui fonctionne grâce à la pression d'un liquide, comme un frein de voiture ou un vérin. Aussi : science qui étudie l'écoulement de l'eau.|
HYDROGÈNE|Plus léger de tous les éléments, de symbole H. Avec l'oxygène, il forme l'eau. C'est le combustible des étoiles.|
HYÈNE|Mammifère carnivore charognard d'Afrique, dont le cri ressemble à un rire.|
HYGROMÈTRE|Instrument qui mesure l'humidité de l'air. Les plus simples utilisent un cheveu, qui s'allonge quand l'air est humide.|
HYPERBOLE|Exagération volontaire pour frapper l'esprit.|« Je meurs de faim » est une hyperbole.
HYPOCAUSTE|Système de chauffage des Romains : de l'air chaud circulait sous le sol et dans les murs.|
HYPOCRISIE|Fait de feindre des sentiments, des qualités ou des vertus qu'on n'a pas.|
HYPOTÉNUSE|Plus grand côté d'un triangle rectangle, situé en face de l'angle droit. Le théorème de Pythagore la relie aux deux autres côtés.|
HYPOTHÉNUSE|Plus grand côté d'un triangle rectangle, celui qui est en face de l'angle droit. La graphie moderne est « hypoténuse ». Le théorème de Pythagore la relie aux deux autres côtés.|
HYPOTHÈQUE|Garantie qu'une banque prend sur un bien immobilier en cas de prêt. Si l'emprunteur ne rembourse pas, la banque peut le faire vendre.|
HYPOTHÈSE|Supposition qu'on fait pour expliquer quelque chose, et qu'on devra vérifier. Démarche de la science.|
IBIS|Grand oiseau échassier au bec long et courbé vers le bas. Il était sacré dans l'Égypte antique.|
IBIZA|Île des Baléares, en Espagne, célèbre pour ses plages et ses soirées en discothèque.|
IDÉAL|Modèle de perfection que l'on souhaite atteindre. Aussi : parfait, qui convient très bien.|
IDÉE|Pensée, représentation dans l'esprit, projet ou plan imaginé. « Avoir une idée » : trouver une solution.|
IDÉFIX|Petit chien blanc d'Obélix dans la bande dessinée Astérix. Il pleure quand on abat un arbre.|
IDÉOLOGIE|Ensemble d'idées et de croyances propres à un groupe ou à un parti, qui guide son action.|
IGUANE|Grand lézard d'Amérique, souvent vert, à crête dorsale en dents de scie.|
ÎLE|Terre entourée d'eau de tous les côtés, en mer, en lac ou en fleuve.|
ILIADE|Poème d'Homère qui raconte un épisode de la guerre de Troie, notamment la colère d'Achille.|
ILLUSION|Perception trompeuse de la réalité, comme un mirage, une illusion d'optique. Aussi : espoir sans fondement.|
IMAGE|Représentation d'un objet par le dessin, la photo, le cinéma ou le miroir. Aussi : idée qu'on se fait de quelqu'un.|
IMMUNITÉ|Capacité de l'organisme à résister aux microbes et aux virus, grâce à ses défenses. Un vaccin la renforce.|
IMPASSE|Rue sans issue. Au figuré, situation bloquée, sans solution possible.|
IMPAVIDE|Qui ne tremble pas devant le danger, sans peur. Mot littéraire.|
IMPERMÉABLE|Qui ne laisse pas passer l'eau. Désigne un manteau contre la pluie.|
IMPERTINENT|Qui manque de respect, notamment avec impudence, ou qui parle avec insolence et sans gêne.|
IMPLUVIUM|Bassin au centre de l'atrium d'une maison romaine, qui recevait l'eau de pluie du toit.|
IMPÔT|Somme que les citoyens versent à l'État pour financer les services publics : écoles, hôpitaux, routes.|
IMPRIMANTE|Machine reliée à un ordinateur qui imprime texte ou images sur papier.|
INDE|Pays d'Asie du Sud, très peuplé, avec le Taj Mahal et le Gange. Capitale : New Delhi.|
INDICE|Signe qui aide à découvrir quelque chose, comme dans une enquête ou des mots croisés. Aussi : chiffre servant de repère (indice des prix).|
INDOLENT|Qui manque d'énergie, qui agit mollement et paresseusement.|
INDUS|Grand fleuve d'Asie qui traverse le Pakistan. Il a donné son nom à l'Inde.|
INÉLUCTABLE|Dont on ne peut pas échapper : qui arrivera forcément.|
INERTIE|Tendance d'un corps à garder son mouvement ou son repos. Au figuré : manque de réaction.|
INEXORABLE|Que rien ne peut fléchir ni arrêter, implacable.|
INFAILLIBLE|Qui ne peut pas se tromper ni échouer. Pour les catholiques, le pape l'est sur certaines questions de foi.|
INFARCTUS|Mort d'une partie d'un organe, faute d'arrivée de sang. L'infarctus du myocarde touche le cœur.|
INFINITIF|Forme du verbe qui n'est pas conjuguée, celle du dictionnaire : manger, finir, prendre.|
INFIRMIÈRE|Professionnelle de santé qui soigne les malades sous les ordres d'un médecin : piqûres, pansements, surveillance. Au masculin : infirmier.|
INFLATION|Hausse générale et durable des prix, qui fait baisser la valeur de l'argent.|
INGÉNIERIE|Ensemble des activités de conception et de réalisation de systèmes techniques : ponts, machines, logiciels.|
INGÉNIEUR|Spécialiste formé pour concevoir et diriger des projets techniques : ponts, machines, logiciels.|
INGÉNU|Naïf et sincère, qui dit les choses avec une candeur simple, comme un enfant.|
INIQUE|Profondément injuste, contraire à l'équité.|
INQUISITION|Tribunal de l'Église catholique qui, au Moyen Âge puis à l'époque moderne, traquait les hérétiques. Il recourait à la torture.|
INSOLENCE|Attitude ou parole irrespectueuse et provocante, qui offense.|
INSULINE|Hormone fabriquée par le pancréas, qui fait baisser le taux de sucre dans le sang. Les diabétiques en manquent ou y résistent.|
INTÉGRALE|En mathématiques, outil de calcul qui mesure l'aire sous une courbe. Au sens courant, ensemble complet d'une œuvre.|
INTÉGRITÉ|Honnêteté absolue, qualité de celui qui ne se laisse pas corrompre. Aussi : état de ce qui est resté entier.|
INTERNET|Réseau mondial d'ordinateurs connectés entre eux, qui permet d'échanger des informations. Le web en est une partie.|
INTESTIN|Long tube enroulé dans le ventre, entre l'estomac et l'anus, où se finit la digestion. Il se divise en intestin grêle et gros intestin.|
INTRIGUE|Enchaînement des événements d'un récit, d'une pièce ou d'un film. Aussi : machination secrète pour obtenir un avantage.|
INTUITION|Connaissance immédiate de quelque chose, sans raisonner ; pressentiment. « Une bonne intuition ».|
IODE|Élément chimique de numéro 53, indispensable à la thyroïde. Sa teinture sert d'antiseptique.|
IONISATION|Transformation d'atomes ou de molécules en ions, en leur retirant ou en leur ajoutant des électrons.|
IRAK|Pays du Moyen-Orient, berceau de la Mésopotamie entre le Tigre et l'Euphrate. Sa capitale est Bagdad.|
IRAN|Pays du Moyen-Orient, ancienne Perse, entre la mer Caspienne et le golfe Persique. Sa capitale est Téhéran.|
IRIS|Fleur aux trois pétales dressés et trois retombants, souvent bleu-violet. Aussi : partie colorée de l'œil, et messagère des dieux.|
IRLANDE|Île à l'ouest de la Grande-Bretagne, et pays dont la capitale est Dublin. Surnommée « l'île d'Émeraude ».|
IRONIE|Manière de se moquer en disant le contraire de ce qu'on pense, ou situation absurde qui contredit ce qu'on attendait.|Dire « Quel beau temps ! » sous la pluie.
ISARD|Nom donné au chamois dans les Pyrénées : une sorte de chèvre de montagne aux cornes recourbées en crochet.|
ISLANDE|Île volcanique du nord de l'Atlantique, pays des geysers et des glaciers. Sa capitale est Reykjavik.|
ISOCÈLE|Se dit d'un triangle qui a deux côtés de même longueur. Il a aussi deux angles égaux, à la base.|
ISOLANT|Matériau qui laisse mal passer le courant électrique, la chaleur ou le son, comme le plastique, la laine de verre.|
ISOTOPE|Variante d'un même élément chimique : même nombre de protons mais pas le même nombre de neutrons. Le carbone 14, par exemple, sert à dater les objets anciens.|
ISRAËL|État du Proche-Orient créé en 1948, sur la Méditerranée. Sa capitale est Jérusalem ; Tel-Aviv en est la plus grande ville économique.|
ISTANBUL|Plus grande ville de Turquie, à cheval sur l'Europe et l'Asie, sur le Bosphore. Ancienne Byzance puis Constantinople.|
ISTHME|Bande de terre étroite qui relie deux terres plus grandes et sépare deux mers.|L'isthme de Panama relie l'Amérique du Nord à l'Amérique du Sud.
ITALIE|Pays d'Europe du Sud en forme de botte, avec Rome pour capitale, berceau de l'Empire romain et de la Renaissance.|
JACINTHE|Fleur de printemps, en grappe, très parfumée, qui pousse à partir d'un bulbe.|
JACOBIN|Membre d'un club politique de la Révolution française, partisan d'un État centralisé et fort. Aujourd'hui : partisan de la centralisation.|
JACTANCE|Attitude de quelqu'un qui se vante, avec arrogance.|
JADE|Pierre fine, d'un vert profond, très prisée en Chine et chez les peuples précolombiens, taillée en bijoux ou en statuettes.|
JAGUAR|Grand félin tacheté d'Amérique du Sud, plus trapu que le léopard et excellent nageur.|
JAKARTA|Capitale de l'Indonésie, sur l'île de Java, l'une des plus grandes villes du monde.|
JAMAÏQUE|Île des Caraïbes, patrie du reggae et de Bob Marley, et du sprinteur Usain Bolt.|
JAMBE|Membre du corps qui porte le poids du corps et sert à marcher, de la hanche au pied.|
JAMBON|Cuisse de porc salée, séchée ou cuite. Le jambon blanc est cuit, le cru est séché.|
JAMBONNEAU|Petite pièce de porc faite d'un morceau de jarret ou d'épaule, salée ou cuite, qu'on mange à l'os.|
JAPON|Archipel d'Asie de l'Est, au large de la Chine. Capitale : Tokyo. On l'appelle « pays du Soleil-Levant ».|
JARDIN|Terrain où l'on cultive des fleurs, des légumes ou des arbres, pour le plaisir ou pour manger.|
JARGON|Langage technique propre à un métier ou à un groupe, difficile à comprendre pour les autres.|
JASMIN|Arbuste aux petites fleurs blanches très odorantes, utilisé en parfumerie et pour aromatiser le thé.|
JASPE|Roche siliceuse opaque, colorée en rouge, jaune ou vert, utilisée en bijouterie et en ornement.|
JAUNE|Couleur du citron, du soleil et des tournesols. Entre l'orangé et le vert.|
JAVA|Île d'Indonésie, la plus peuplée du monde, où se trouve Jakarta. Aussi : langage de programmation, et danse populaire.|
JEANNE D'ARC|Jeune paysanne lorraine (1412-1431) qui a aidé Charles VII à repousser les Anglais. Brûlée à Rouen, canonisée en 1920.|
JEANNE|Jeanne d'Arc (1412-1431), jeune paysanne lorraine qui a aidé Charles VII à repousser les Anglais pendant la guerre de Cent Ans. Brûlée à Rouen, elle est sainte.|
JÉRUSALEM|Ville sainte du judaïsme, du christianisme et de l'islam, au Proche-Orient.|
JEU|Activité qu'on pratique pour s'amuser, seul ou à plusieurs : jeu de société, jeu vidéo. Aussi : ensemble de cartes à jouer.|
JOIE|Sentiment vif de bonheur et de plaisir, qu'on exprime par le sourire ou le rire.|
JONQUILLE|Fleur de printemps jaune, à longue corolle en trompette, proche du narcisse.|
JORDANIE|Pays du Proche-Orient, célèbre pour la cité antique de Pétra, creusée dans la roche. Sa capitale est Amman.|
JOUE|Partie charnue et arrondie de chaque côté du visage, sous les yeux. « Tendre l'autre joue » : pardonner.|
JOUEUR|Personne qui participe à un jeu ou à un sport. Aussi : personne qui aime jouer de l'argent.|
JOULE|Unité d'énergie, de symbole J, du nom du physicien anglais James Joule.|
JOUR|Durée de 24 heures, temps que met la Terre pour tourner sur elle-même. Aussi : période de lumière (le jour se lève).|
JOURDAIN|Petit fleuve du Proche-Orient, qui se jette dans la mer Morte. Selon la tradition, Jésus y fut baptisé.|
JOURNAL|Publication quotidienne d'informations, ou cahier où l'on note ses pensées chaque jour. Aussi : actualités télévisées.|
JOUTE|Combat à cheval entre deux chevaliers munis de lances, lors d'un tournoi médiéval. Au figuré : débat, concours entre rivaux.|
JOYSTICK|Manette à levier qu'on incline pour diriger un personnage ou un avion dans un jeu vidéo.|
JUBILATION|Grande joie qu'on exprime ouvertement.|
JUDO|Art martial japonais fondé sur des projections et des immobilisations, qui signifie « voie de la souplesse ».|
JUGE|Magistrat qui rend la justice, tranche un litige ou juge un accusé. Aussi : arbitre dans un concours.|
JUMENT|Femelle du cheval.|
JUPE|Vêtement féminin qui couvre le corps de la taille aux jambes, sans les séparer.|
JUPITER|Plus grande planète du système solaire, une géante gazeuse à grande tache rouge. Roi des dieux romains.|
JURA|Massif de montagnes entre la France et la Suisse. Aussi : département et période géologique (le Jurassique) où vivaient les dinosaures.|
JURÉ|Citoyen tiré au sort pour participer au jugement des crimes à la cour d'assises, avec les magistrats.|
JURIDICTION|Pouvoir de rendre la justice, ou tribunal qui l'exerce. Elle délimite aussi le territoire d'un tribunal.|
JUS|Liquide extrait d'un fruit ou d'un légume en le pressant. Aussi : sauce de la viande cuite.|
JUSTICE|Principe qui donne à chacun ce qui lui est dû. Aussi : institution qui juge les litiges (les tribunaux).|
KABOUL|Capitale de l'Afghanistan, dans une vallée de montagnes.|
KAFKA|Franz Kafka (1883-1924), écrivain de langue allemande né à Prague, auteur du Procès et de La Métamorphose. « Kafkaïen » : absurde et angoissant.|
KALAHARI|Grand désert semi-aride d'Afrique australe, qui couvre une partie du Botswana et de la Namibie.|
KANGOUROU|Marsupial d'Australie qui se déplace par bonds sur ses puissantes pattes arrière. La femelle porte son petit dans une poche.|
KARATÉ|Art martial japonais fondé sur des coups de poing, de pied et de coude. Signifie « main vide ».|
KEBAB|Viande grillée à la broche verticale, coupée en fines tranches et servie dans un pain avec des crudités et une sauce.|
KELVIN|Unité de température du système international. 0 kelvin est le zéro absolu, soit −273,15 °C.|
KENYA|Pays d'Afrique de l'Est, traversé par l'équateur, célèbre pour ses safaris. Capitale : Nairobi.|
KETCHUP|Sauce rouge à base de tomate et de vinaigre, qu'on met sur les frites et les hamburgers.|
KIEV|Capitale de l'Ukraine, sur le Dniepr, ville millénaire aux églises à coupoles dorées.|
KIWI|Fruit à peau brune et velue, à chair verte pleine de petites graines noires, riche en vitamine C. Aussi : oiseau de Nouvelle-Zélande.|
KLIMT|Gustav Klimt (1862-1918), peintre autrichien du symbolisme et de l'Art nouveau, connu pour Le Baiser et ses ors.|
KOALA|Petit marsupial d'Australie à fourrure grise, qui vit dans les eucalyptus et dort presque toute la journée.|
KRAKEN|Monstre marin géant des légendes scandinaves, qui entraînait les navires dans les profondeurs. Il ressemble à une pieuvre colossale.|
LABYRINTHE|Réseau de chemins où l'on se perd facilement. Le plus célèbre, dans la légende grecque, abritait le Minotaure.|
LAC|Étendue d'eau douce entourée de terre, plus grande qu'un étang : le lac Léman, le lac d'Annecy.|
LACET|Cordon fin qui sert à serrer et fermer une chaussure. Aussi : virage serré d'une route de montagne.|
LAFONTAINE|Jean de La Fontaine (1621-1695), poète français célèbre pour ses Fables : Le Corbeau et le Renard, La Cigale et la Fourmi…|
LAG|Retard entre une action du joueur et sa réponse dans un jeu en ligne, causé par une connexion lente. Le mot anglais veut dire « décalage ».|
LAGON|Étendue d'eau calme et peu profonde, abritée de la mer par un récif de corail ou un atoll.|
LAGOS|Plus grande ville du Nigeria, sur la côte atlantique, et l'une des plus peuplées d'Afrique.|
LAGUNE|Étendue d'eau salée peu profonde, séparée de la mer par une bande de sable. Venise est bâtie sur une lagune.|
LAIT|Liquide blanc produit par les mammifères pour nourrir leurs petits. On boit surtout celui de la vache.|
LAMA|Mammifère des Andes proche du chameau, utilisé comme animal de bât, qui crache. Aussi : moine tibétain.|
LAMANTIN|Gros mammifère marin herbivore, au corps rond et à la queue en forme de palette. On l'appelle aussi « vache marine ».|
LAMARTINE|Alphonse de Lamartine (1790-1869), poète romantique français, auteur des Méditations poétiques (« Le Lac »), et homme politique.|
LAMPE|Appareil qui éclaire, à ampoule, électrique ou à pétrole.|
LANGOUSTE|Grand crustacé marin sans pinces, aux longues antennes, à la chair très recherchée. Ne pas confondre avec le homard.|
LANGUE|Organe mobile de la bouche, qui sert à goûter, avaler et parler. Aussi : système de mots d'un peuple (français, anglais).|
LANTERNON|Petite tour vitrée au sommet d'un toit ou d'une coupole, qui laisse entrer la lumière.|
LAPIN|Petit mammifère à longues oreilles et à courte queue, qui creuse des terriers. Il aime les carottes.|
LAPIS-LAZULI|Pierre d'un beau bleu profond. Broyée, elle donnait le pigment outremer, très précieux.|
LAPONIE|Région du nord de l'Europe, au-delà du cercle polaire, répartie entre la Norvège, la Suède, la Finlande et la Russie. Selon la tradition, c'est là qu'habite le Père Noël.|
LARYNX|Organe situé dans la gorge, entre le pharynx et la trachée, qui contient les cordes vocales et produit la voix.|
LASAGNE|Plat italien de pâte en larges feuilles superposées avec de la viande, de la sauce tomate et de la béchamel, gratiné au four.|
LASER|Faisceau de lumière très concentrée, d'une seule couleur, utilisé en chirurgie, en lecture de disques ou en découpe. Sigle anglais.|
LASSITUDE|Fatigue du corps ou de l'esprit, accompagnée d'un manque d'envie.|
LATENCE|Délai entre une action et sa réponse, en particulier la durée de transmission sur un réseau. En jeu en ligne, on parle de « lag ».|
LATENT|Qui existe sans se montrer, de façon cachée mais prêt à se révéler.|Un conflit latent.
LATITUDE|Position d'un lieu au nord ou au sud de l'équateur, mesurée en degrés. Les parallèles la repèrent.|
LAUDATIF|Qui contient des louanges, élogieux.|Il a écrit un article laudatif sur ce film.
LAURIER|Arbuste dont les feuilles parfument les plats et entrent dans le bouquet garni. Les Romains en couronnaient les vainqueurs.|
LAVABO|Cuvette fixe avec robinet, dans une salle de bains, où l'on se lave les mains et le visage.|
LAVANDE|Plante aromatique aux fleurs violettes, très parfumée. Ses champs colorent la Provence en été.|
LAVE-GLACE|Dispositif d'une voiture qui projette un liquide sur le pare-brise pour le nettoyer. Aussi : le liquide lui-même.|
LAVE-LINGE|Machine à laver le linge, avec un tambour qui tourne. On dit aussi « machine à laver ».|
LAVE|Roche en fusion qui sort d'un volcan en éruption et se solidifie en refroidissant.|
LAVIS|Technique de dessin ou de peinture avec de l'encre ou de la couleur très diluée dans l'eau, qui donne des teintes transparentes et des dégradés.|
LAVOIR|Bassin public où l'on lavait le linge à la main, dans un village.|
LÉGENDE|Récit populaire, mêlant faits réels et imaginaire, transmis de génération en génération. Aussi : texte qui explique les signes d'une carte.|
LÉGION|Grande unité de l'armée romaine (jusqu'à environ 5 000 soldats). Aujourd'hui : « Légion étrangère », corps de l'armée française. Aussi : grand nombre.|
LÉGISLATEUR|Celui ou ceux qui font les lois : en France, le Parlement (Assemblée nationale et Sénat).|
LEGO|Jeu de petites briques en plastique qu'on emboîte pour construire toutes sortes d'objets. Marque danoise née en 1932.|
LÉGUME|Plante potagère dont on mange les feuilles, tiges, racines, fleurs ou fruits : carotte, épinard, courgette.|
LÉGUMINEUSE|Plante dont les graines poussent dans une gousse : haricot, lentille, pois, fève. Riche en protéines.|
LÉMURIEN|Petit primate, comme le lémur à queue annelée, qui vit à Madagascar.|
LENTILLE|Petite graine plate, brune ou verte, légumineuse riche en protéines. Les lentilles vertes du Puy sont réputées. Aussi : verre optique.|
LENTILLES|Petites graines plates cuisinées en plat salé, notamment avec du petit salé (porc). Riches en fer et en protéines.|
LÉONARD|Léonard de Vinci (1452-1519), peintre, inventeur et savant italien de la Renaissance, auteur de La Joconde et de La Cène.|
LÉOPARD|Grand félin tacheté d'Afrique et d'Asie, qui grimpe aux arbres et y traîne ses proies. La panthère noire en est une variante.|
LESSIVE|Produit pour laver le linge. Aussi : action de laver (faire la lessive).|
LÉTHARGIE|Sommeil profond et prolongé, ou état d'engourdissement et d'inactivité complète.|
LETTRE|Signe de l'alphabet (A, B, C…). Aussi : message écrit qu'on envoie par la poste.|
LEVIER|Barre rigide qui pivote autour d'un point, pour soulever une charge avec moins d'effort. Au figuré : moyen d'action.|
LEVRAUT|Jeune lièvre, avant l'âge adulte.|
LEXIQUE|Petit dictionnaire d'une langue ou d'un domaine précis. Aussi : ensemble des mots d'une langue.|
LÉZARD|Petit reptile à quatre pattes et à longue queue, qui se chauffe au soleil. Sa queue repousse si elle est coupée.|
LIBAN|Pays du Proche-Orient, sur la Méditerranée, dont le drapeau porte un cèdre. Sa capitale est Beyrouth.|
LIBELLULE|Insecte aux quatre grandes ailes transparentes, qui vole près de l'eau et chasse les moustiques.|
LIBERTÉ|Pouvoir d'agir et de choisir sans contrainte, dans le respect des autres. « Liberté, égalité, fraternité » est la devise de la France.|
LIBRAIRE|Commerçant qui vend des livres dans une librairie.|
LIBYE|Pays d'Afrique du Nord, sur la Méditerranée, en grande partie désertique. Sa capitale est Tripoli.|
LICORNE|Animal légendaire en forme de cheval blanc portant une corne torsadée sur le front. Symbole de pureté dans les légendes.|
LIEN|Élément cliquable d'une page web qui mène vers une autre page. Aussi : relation entre deux personnes ou choses.|
LIERRE|Plante grimpante toujours verte, qui s'accroche aux murs et aux arbres.|
LIEU-DIT|Endroit de campagne qui porte un nom particulier, souvent ancien, sans former un village.|
LIEU|Poisson de mer proche de la morue, comme le lieu noir ou le lieu jaune, très courant dans nos assiettes.|
LIÈVRE|Mammifère semblable à un grand lapin, aux longues oreilles et aux pattes arrière puissantes, très rapide. Il perd contre la tortue dans la fable.|
LIGAMENT|Bande de tissu solide qui relie deux os et maintient une articulation. Une entorse en étire ou en déchire un.|
LIGNE|Trait continu, droit ou courbe. Aussi : rangée de personnes ou de mots, ou ligne de transport.|
LIGUE|Union de personnes, de villes ou de pays pour défendre un but commun. Aussi : championnat sportif.|
LILAS|Arbuste dont les grappes de petites fleurs mauves ou blanches, très parfumées, s'ouvrent au printemps.|
LILLE|Capitale des Flandres françaises et du Nord, grande ville du nord de la France, connue pour sa braderie.|
LIMA|Capitale du Pérou, sur la côte Pacifique.|
LIMOGES|Ville du Limousin, célèbre dans le monde entier pour sa porcelaine.|
LIMON|Pièce latérale d'un escalier qui porte les marches. Autre sens : boue fine déposée par un fleuve.|
LINTEAU|Pièce horizontale posée au-dessus d'une porte ou d'une fenêtre pour soutenir le mur.|
LION|Grand félin d'Afrique au pelage fauve dont le mâle porte une crinière. Il est appelé « roi des animaux ».|
LIQUIDE|État de la matière qui coule et prend la forme du récipient, comme l'eau. Aussi : argent en espèces.|
LISBONNE|Capitale du Portugal, bâtie sur sept collines au bord du Tage, célèbre pour ses tramways jaunes.|
LIT|Meuble où l'on dort, composé d'un sommier, d'un matelas et de draps. Aussi : fond d'un cours d'eau.|
LITERIE|Tout ce qui compose un lit : sommier, matelas, draps, couettes, oreillers.|
LITHIUM|Métal le plus léger, très réactif, utilisé dans les batteries des téléphones et des voitures électriques.|
LITIGE|Désaccord entre deux parties, que la justice peut avoir à trancher.|
LITTÉRAIRE|Relatif à la littérature, aux lettres. Une personne littéraire aime les lettres. Au pluriel : filière littéraire (L).|
LIVERPOOL|Port d'Angleterre, ville natale des Beatles, célèbre aussi pour son club de football.|
LIVRE|Ensemble de feuilles imprimées et reliées, qu'on lit. Aussi : ancienne monnaie (livre sterling).|
LOBBY|Dans un jeu en ligne, salle d'attente où les joueurs se rassemblent avant la partie. Hors jeu : groupe de pression.|
LOCATAIRE|Personne qui loue un logement et paie un loyer au propriétaire.|
LOGARITHME|Fonction qui répond à la question : « à quelle puissance faut-il élever la base pour obtenir ce nombre ? » Elle transforme les multiplications en additions.|En base 10, le logarithme de 1 000 est 3, car 10 × 10 × 10 = 1 000.
LOGICIEL|Ensemble de programmes qui permet à un ordinateur de faire une tâche précise : traitement de texte, jeu, navigateur.|
LOGIQUE|Art de raisonner correctement : enchaîner des idées de façon cohérente, sans contradiction.|Si tous les chats sont des animaux et que Félix est un chat, Félix est un animal.
LOI|Règle obligatoire établie par le pouvoir politique et que tous doivent respecter. En France, elle est votée par le Parlement.|
LOIR|Petit rongeur à longue queue touffue, qui passe l'hiver endormi dans un trou, d'où l'expression « dormir comme un loir ».|
LOIRE|Plus long fleuve de France (1 006 km), bordé des châteaux de la Renaissance : Chambord, Chenonceau…|
LONDRES|Capitale du Royaume-Uni, sur la Tamise, avec Big Ben, Tower Bridge et le palais de Buckingham.|
LONGITUDE|Position d'un lieu à l'est ou à l'ouest du méridien de Greenwich, mesurée en degrés.|
LONGUE-VUE|Instrument d'optique en forme de tube pour regarder au loin, comme celui des marins.|
LOOT|Dans un jeu vidéo, butin laissé par un ennemi vaincu ou trouvé dans un coffre : armes, argent, équipements.|
LOQUACE|Qui aime beaucoup parler, bavard.|
LORIENT|Port breton du Morbihan, où se tient chaque été le Festival interceltique. Son nom vient de « l'Orient », la compagnie des Indes.|
LOSANGE|Quadrilatère dont les quatre côtés sont égaux, qui ressemble à un carré penché.|
LOT|Rivière du sud-ouest de la France, affluent de la Garonne, qui traverse Cahors. Aussi : part d'un ensemble, comme dans une loterie.|
LOTTE|Poisson de mer ou d'eau douce à grosse tête et à queue fine, à la chair ferme, qu'on appelle aussi baudroie.|
LOTUS|Fleur aquatique sacrée en Inde et en Égypte, qui s'élève au-dessus de l'eau. Symbole de pureté.|
LOUCHE|Grande cuillère profonde à long manche, pour servir la soupe ou la sauce. Aussi : qui est suspect ou douteux.|
LOUIS XIV|Roi de France de 1643 à 1715, surnommé le Roi-Soleil. Il fit construire Versailles et régna 72 ans, le plus long règne d'Europe.|
LOUIS|Prénom de seize rois de France, de Louis Ier à Louis XVIII. Aussi : ancienne pièce d'or (louis d'or).|
LOUP|Animal sauvage proche du chien, qui vit en meute dans les forêts et hurle à la lune.|
LOUTRE|Mammifère aquatique à fourrure dense, excellent nageur, qui se nourrit de poissons. Autrefois chassée.|
LOUVETEAU|Petit du loup. Aussi : jeune scout de 8 à 11 ans.|
LOUVRE|Plus grand musée d'art du monde, à Paris, ancien palais des rois de France, où l'on voit la Joconde. Sa pyramide de verre date de 1989.|
LOYER|Somme qu'on paie régulièrement pour louer un logement ou un local.|
LUCARNE|Petite fenêtre aménagée dans un toit pour éclairer les combles.|
LUCIDITÉ|Capacité de voir les choses telles qu'elles sont, avec clarté, sans se faire d'illusions.|
LUCKY LUKE|Cow-boy de bande dessinée qui « tire plus vite que son ombre », créé par Morris, héros du Far West.|
LUMIÈRE|Rayonnement qui rend les choses visibles. Elle va à environ 300 000 km par seconde, ce qui fait d'elle la chose la plus rapide connue.|
LUNE DE MIEL|Voyage ou période de bonheur qui suit le mariage. Au figuré : début heureux d'une relation.|
LUNE|Seul satellite naturel de la Terre. Elle met environ un mois à tourner autour de nous et change d'aspect selon les phases.|
LUNETTES|Paire de verres montés sur une armature, qu'on porte pour corriger sa vue ou protéger ses yeux du soleil.|
LUTH|Ancien instrument à cordes pincées, à caisse arrondie en forme de demi-poire et à manche coudé. Ancêtre de la guitare.|
LUXEMBOURG|Petit pays d'Europe de l'Ouest (grand-duché) entre France, Belgique et Allemagne, et sa capitale. Aussi : palais et jardin à Paris.|
LYNX|Félin sauvage au pelage tacheté et aux oreilles terminées par des pinceaux de poils, discret et rare en Europe.|
LYON|Grande ville du Rhône, entre le Rhône et la Saône. Célèbre pour sa gastronomie, la fête des Lumières, et ses traboules, passages couverts entre deux rues.|
LYRIQUE|Se dit d'une poésie ou d'une œuvre qui exprime des sentiments personnels intenses. L'art lyrique désigne aussi l'opéra.|
MACARON|Petit biscuit rond, croquant dehors, moelleux dedans, à base d'amandes, fourré de crème, de ganache ou de confiture.|
MACHICOULIS|Galerie en saillie au sommet d'une muraille, percée d'ouvertures pour jeter pierres et projectiles sur les assaillants.|
MÂCHOIRE|Chacun des deux os de la bouche qui portent les dents, un en haut, un en bas, permettant de mâcher.|
MAÇON|Ouvrier qui construit des murs et des bâtiments avec des briques, des pierres et du mortier.|
MADAGASCAR|Grande île de l'océan Indien, à l'est de l'Afrique, célèbre pour ses lémuriens et ses baobabs.|
MADELEINE|Petit gâteau moelleux en forme de coquille. Chez Proust, elle fait revenir tout un monde de souvenirs d'enfance.|
MADRID|Capitale de l'Espagne, au centre du pays, célèbre pour le musée du Prado et son club de football, le Real.|
MAFALDA|Petite fille argentine héroïne d'une bande dessinée de Quino, qui s'intéresse à la politique et déteste la soupe.|
MAGASIN|Lieu où l'on vend des produits aux clients. Synonyme de boutique.|
MAGIE|Art de produire des effets surprenants, surnaturels ou apparemment impossibles : sorts, tours de passe-passe. Aussi : charme.|
MAGISTRAT|Personne qui rend la justice (juge) ou requiert au nom de la société (procureur).|
MAGMA|Roche en fusion, à l'intérieur de la Terre. Quand il sort d'un volcan, on l'appelle lave.|
MAGNANIME|Généreux et noble, notamment quand il pardonne à un adversaire vaincu.|
MAGNÉTISME|Propriété de certains corps d'attirer ou de repousser le fer, comme un aimant. La Terre elle-même agit comme un aimant géant.|
MAGNÉTITE|Minerai de fer naturellement magnétique : c'est la « pierre d'aimant ».|
MAGNOLIA|Arbre ou arbuste aux grandes fleurs blanches ou roses, au printemps.|
MAILLOT|Vêtement de sport qui couvre le haut du corps, aux couleurs d'une équipe. Aussi : maillot de bain, maillot jaune du Tour de France.|
MAIN|Extrémité du bras, avec cinq doigts, qui sert à toucher, tenir, saisir.|
MAIRE|Élu qui dirige une commune, avec son conseil municipal, pour six ans.|
MAÏS|Céréale à gros épis jaunes, qui donne des grains pour l'alimentation (pop-corn, polenta) et pour le bétail. Originaire d'Amérique.|
MAISON|Bâtiment où l'on habite. Aussi : foyer, famille, ou entreprise (maison d'édition).|
MAJORQUE|Plus grande des îles Baléares (Espagne), dans la Méditerranée, très touristique. Sa capitale est Palma.|
MAL DE MER|Nausée et vertiges ressentis par certains passagers à cause du mouvement d'un bateau.|
MAL-AIMÉ|Qui n'est pas apprécié à sa juste valeur ou n'est pas aimé comme il devrait.|
MAL-ÊTRE|Sentiment de malaise, de tristesse ou d'inconfort moral ou physique, sans cause précise.|
MALACHITE|Minéral vert vif, rubané, formé de cuivre. On l'utilise pour des objets d'ornement et comme pigment.|
MALI|Pays d'Afrique de l'Ouest, sans accès à la mer, avec la ville historique de Tombouctou et le fleuve Niger. Capitale : Bamako.|
MALICE|Tendance à taquiner, espièglerie légère. Aussi : intention de nuire. « Sans malice » : sans mauvaise intention.|
MALLARMÉ|Stéphane Mallarmé (1842-1898), poète français symboliste, auteur de L'Après-midi d'un faune et d'Un coup de dés jamais n'abolira le hasard.|
MALTE|Petit pays insulaire de la Méditerranée, au sud de la Sicile. Sa capitale est La Valette. Les chevaliers de Malte y résidaient.|
MAMMOUTH|Éléphant préhistorique couvert de longs poils, avec de grandes défenses recourbées, disparu il y a environ 4 000 ans. Aussi orthographié « mammouth ».|
MANDARINE|Petit agrume proche de l'orange, à peau fine facile à éplucher, au goût sucré.|
MANDAT|Durée pendant laquelle un élu exerce sa fonction (cinq ans pour le président). Aussi : document de paiement, ou pouvoir confié.|
MANDOLINE|Petit instrument à cordes pincées, né à Naples, au son vif et tremblé. Aussi : ustensile de cuisine pour trancher en fines lamelles.|
MANDRAGORE|Plante dont la racine ressemble à un petit corps humain. Dans les légendes, elle poussait un cri mortel quand on l'arrachait.|
MANET|Édouard Manet (1832-1883), peintre français qui a ouvert la voie à l'impressionnisme, auteur du Déjeuner sur l'herbe et d'Olympia.|
MANETTE|Petit boîtier à boutons qu'on tient pour contrôler un jeu vidéo ou une console. Aussi : levier à actionner à la main.|
MANGROVE|Forêt d'arbres les pieds dans l'eau, le long des côtes tropicales, protégeant le littoral.|
MANIFESTE|Texte public par lequel un groupe expose ses principes ou son programme : le Manifeste du parti communiste. Aussi : qui est évident.|
MANILLE|Capitale des Philippines.|
MANTEAU|Vêtement chaud et long qu'on met par-dessus les autres pour se protéger du froid.|
MANUSCRIT|Texte écrit à la main. Aussi : texte d'un livre avant son impression, que l'auteur envoie à un éditeur.|
MAQUEREAU|Poisson de mer bleu rayé, à chair grasse, qu'on mange grillé ou en conserve.|
MARAIS|Terrain recouvert d'eau stagnante peu profonde, envahi de roseaux. Aussi : quartier de Paris.|
MARATHON|Course à pied de 42,195 km, en souvenir de la course d'un soldat grec de Marathon à Athènes. Au figuré : épreuve d'endurance.|
MARBRE|Roche calcaire dure, qui se polit et sert pour les statues, les sols et les monuments. Le marbre de Carrare est célèbre.|
MARCHÉ|Lieu public où des commerçants vendent leurs produits, souvent en plein air. Aussi : ensemble des échanges économiques.|
MARÉCAGE|Terrain humide et bourbeux, couvert d'eau stagnante et de végétation. Synonyme : marais.|
MARÉCHAL|Plus haut grade de l'armée française, titre honorifique. Au Moyen Âge, il s'occupait des chevaux. Maréchal-ferrant : celui qui ferre les chevaux.|
MARÉE|Montée et descente régulières du niveau de la mer, causées par l'attraction de la Lune. Deux marées hautes par jour environ.|
MARGUERITE|Fleur blanche à cœur jaune des prés. On l'effeuille en disant « il m'aime, un peu, beaucoup… ».|
MARIN|Personne qui travaille sur un bateau. Aussi : relatif à la mer (brise marine).|
MARMELADE|Confiture d'agrumes, comme l'orange, avec des morceaux de fruits ou d'écorce. Ou compote de fruits très cuite.|
MARMITE|Grand récipient de cuisson à deux anses, avec un couvercle, où l'on prépare soupes et ragoûts.|
MARMOTTE|Gros rongeur de montagne qui vit en famille dans un terrier et hiberne l'hiver. Elle siffle pour donner l'alerte.|
MARNE|Affluent de la Seine, qui traverse la Champagne. La bataille de la Marne a arrêté l'armée allemande en 1914.|
MAROC|Pays d'Afrique du Nord, à l'ouest de l'Algérie, connu pour Marrakech et Casablanca. Capitale : Rabat.|
MARRON|Couleur brune, comme celle de la châtaigne ou du chocolat. Aussi : fruit du marronnier.|
MARRONNIER|Grand arbre d'ornement des villes, à grandes feuilles et fleurs en cônes. Ses marrons, ou fruits, ne se mangent pas.|
MARSEILLE|Plus ancienne ville de France, grand port de la Méditerranée, fondée par les Phocéens vers 600 av. J.-C. On l'appelle la « cité phocéenne ».|
MARTEAU|Outil composé d'une tête de métal fixée à un manche, pour frapper, planter des clous. Aussi : un des osselets de l'oreille.|
MARTINIQUE|Île des Antilles françaises, volcanique (montagne Pelée), département français d'outre-mer. Sa capitale est Fort-de-France.|
MARTYR|Personne qui subit la mort ou des souffrances plutôt que de renier sa foi ou ses idées. Mot grec qui signifie « témoin ».|
MASSE|Quantité de matière d'un corps, mesurée en kilogrammes. Ne pas confondre avec le poids, qui dépend de la gravité. Aussi : foule, ou gros marteau.|
MAT|Aux échecs, situation où le roi est attaqué sans pouvoir échapper : la partie est gagnée. Aussi : qui n'est pas brillant, sans reflet.|
MATELAS|Grande pièce rembourrée sur laquelle on dort, posée sur le sommier.|
MATHS|Abréviation de « mathématiques » : science des nombres, des figures et des raisonnements logiques.|
MATIÈRE|Ce dont les corps sont faits : solide, liquide ou gaz. Aussi : sujet d'un cours, ou substance (matière grasse).|
MATIN|Début de la journée, de l'aube jusqu'à midi.|
MATISSE|Henri Matisse (1869-1954), peintre français, chef de file du fauvisme, connu pour ses couleurs pures et pour La Danse.|
MATRICE|Tableau de nombres rangés en lignes et en colonnes, utilisé pour calculer en mathématiques et en informatique. Aussi : moule d'où l'on tire des copies.|
MATTERHORN|Nom allemand du Cervin, montagne pyramidale de 4 478 m, à la frontière entre la Suisse et l'Italie.|
MAUPASSANT|Guy de Maupassant (1850-1893), écrivain français, maître de la nouvelle et auteur du roman Bel-Ami.|
MAURICE|Île de l'océan Indien, à l'est de Madagascar, où vivait le dodo, un oiseau aujourd'hui disparu. Sa capitale est Port-Louis.|
MAYONNAISE|Sauce froide à base d'œuf et d'huile montés, relevée de moutarde et de vinaigre. Elle accompagne œufs durs et frites.|
MAZARIN|Cardinal d'origine italienne, ministre de Louis XIII puis principal conseiller de la régente Anne d'Autriche. Il forma le jeune Louis XIV et fit face à la Fronde.|
MÉANDRE|Large courbe en forme de S que dessine une rivière dans une plaine. Le mot vient d'un fleuve de Turquie très sinueux.|
MÉCANIQUE|Science des mouvements et des forces. Aussi : ensemble des pièces d'une machine.|
MÉCRÉANT|Qui ne croit pas en Dieu ou à la religion dominante. Mot vieilli.|
MÉDAILLE|Pièce de métal frappée, offerte en récompense (or, argent, bronze), ou en souvenir d'un événement ou d'un saint.|
MÉDECIN|Professionnel de santé qui soigne les malades et prescrit des traitements après de longues études.|
MÉDIANE|Valeur qui partage une série de nombres en deux moitiés égales. En géométrie : droite qui joint un sommet au milieu du côté opposé.|
MÉDIÉVAL|Relatif au Moyen Âge, période entre 476 et 1492 environ. Il évoque châteaux forts et chevaliers.|
MÉDIOCRE|Qui ne dépasse pas la moyenne, de qualité plutôt faible : un travail médiocre.|
MÉDUSE|Animal marin transparent en forme d'ombrelle, aux tentacules urticants. Dans la mythologie, monstre aux cheveux de serpents.|
MÉKONG|Grand fleuve d'Asie du Sud-Est, qui traverse la Chine, le Laos, la Thaïlande, le Cambodge et le Vietnam.|
MÉLANCOLIE|Tristesse vague et douce, souvent sans cause précise, mêlée de rêverie. Les romantiques l'ont beaucoup célébrée.|
MELBA|Dessert à base de pêche, de glace à la vanille et de coulis de framboise. Il a été créé en l'honneur de la cantatrice Nellie Melba.|
MÉLÈZE|Conifère qui perd ses aiguilles en hiver, des montagnes. Son bois est résistant.|
MÉLODIE|Suite de notes qui forme un air qu'on peut chanter ou fredonner.|
MELON|Gros fruit rond à chair sucrée et parfumée, de la famille des courges. Aussi : chapeau rond.|
MEMBRANE|Fine paroi souple qui entoure une cellule ou en sépare des parties, et ne laisse passer que certaines substances.|
MÉMOIRE|Capacité du cerveau à enregistrer, garder et retrouver des informations. En informatique : composant qui stocke des données.|
MÉMOIRES|Récit que fait une personne de sa propre vie et des événements dont elle a été témoin. Ceux du général de Gaulle sont célèbres.|
MÉNESTREL|Au Moyen Âge, musicien et chanteur attaché à un seigneur ou voyageant de château en château.|
MENHIR|Longue pierre dressée verticalement, érigée à l'époque préhistorique, souvent en Bretagne, comme à Carnac.|
MÉNISQUE|Petit cartilage en forme de croissant, dans le genou, qui amortit les chocs entre le fémur et le tibia. Sa déchirure est fréquente chez les sportifs.|
MENSONGE|Affirmation fausse faite pour tromper. Contraire de la vérité.|
MENTHE|Plante aromatique à feuilles fraîches et parfumées, utilisée en infusion, en sirop ou dans le thé à la menthe.|
MENUISIER|Artisan qui travaille le bois pour fabriquer des portes, fenêtres, meubles ou escaliers.|
MÉPRIS|Sentiment de celui qui juge quelqu'un ou quelque chose indigne de respect ou d'attention.|
MER|Grande étendue d'eau salée, plus petite qu'un océan : la Méditerranée, la mer du Nord.|
MERCENAIRE|Soldat professionnel qui se bat pour de l'argent, et non pour défendre un pays ou une cause.|
MERCURE|Métal liquide à température ambiante, toxique, de symbole Hg. Aussi : planète la plus proche du Soleil, et dieu messager romain.|
MÉRIDIEN|Demi-cercle imaginaire qui relie les deux pôles. Le méridien de Greenwich, d'origine, passe à Londres.|
MERLE|Oiseau au plumage noir et au bec jaune-orangé chez le mâle, qui chante et siffle de belles mélodies.|
MÉSANGE|Petit oiseau vif au plumage coloré (la mésange bleue, la charbonnière), qui mange des insectes et visite les mangeoires l'hiver.|
MESSAGE|Information écrite ou orale transmise à quelqu'un. Aussi : idée principale d'une œuvre.|
MÉTABOLISME|Ensemble des transformations chimiques qui se déroulent dans un être vivant : fabriquer, transformer et dépenser de l'énergie.|Son métabolisme de base brûle de l'énergie même au repos.
MÉTALLURGIE|Science et industrie qui extraient les métaux de leurs minerais et les travaillent.|
MÉTAPHORE|Figure de style qui compare deux choses sans employer « comme ».|« Cet homme est un lion » veut dire qu'il est courageux.
MÉTÉORITE|Morceau de roche ou de métal venu de l'espace et tombé sur Terre. En traversant l'atmosphère, il brille : c'est une étoile filante.|
MÉTRO|Train souterrain qui circule dans les grandes villes. Abréviation de « chemin de fer métropolitain ». Le métro parisien date de 1900.|
MÉTRONOME|Appareil qui bat une pulsation régulière et réglable, pour jouer un morceau au bon tempo.|
METZ|Ville de Lorraine, préfecture de la Moselle, avec une grande cathédrale aux immenses vitraux et un centre Pompidou.|
MEURTRIÈRE|Petite ouverture étroite dans un mur de château, pour tirer avec un arc ou une arme sans être touché. Au féminin, femme qui a tué.|
MEUSE|Fleuve du nord-est de la France, qui traverse la Belgique et les Pays-Bas. Il baigne Verdun.|
MEXIQUE|Pays d'Amérique du Nord, ancien territoire des Aztèques et des Mayas. Sa capitale est Mexico.|
MI-FIGUE|Expression « mi-figue, mi-raisin » : ni bon ni mauvais, moitié amusé et moitié contrarié.|Il m'a accueilli d'un sourire mi-figue, mi-raisin.
MI-TEMPS|Pause qui sépare les deux moitiés d'un match. Aussi : travail à temps partiel (à mi-temps).|
MICA|Minéral qui se débite en fines feuilles brillantes et transparentes. Il est présent dans le granite.|
MICHEL-ANGE|Michel-Ange (1475-1564), sculpteur, peintre et architecte italien de la Renaissance : le David, le plafond de la chapelle Sixtine.|
MICRO-ONDES|Four qui chauffe vite les aliments grâce aux ondes électromagnétiques. Idéal pour réchauffer.|
MICRO|Appareil qui capte la voix ou les sons et les transforme en signal électrique pour les amplifier ou les enregistrer. Abréviation de microphone.|
MICROBE|Être vivant minuscule, visible seulement au microscope, comme une bactérie. Certains causent des maladies, beaucoup sont utiles.|
MICRON|Millième de millimètre, noté µm. Un cheveu mesure environ 70 microns d'épaisseur.|
MICROSCOPE|Instrument qui grossit les objets trop petits pour être vus à l'œil nu, comme les cellules ou les microbes.|
MIEL|Substance sucrée fabriquée par les abeilles à partir du nectar des fleurs.|
MIGRAINE|Violent mal de tête, souvent d'un seul côté, qui s'accompagne de nausées et d'une gêne à la lumière.|
MIGRATION|Déplacement d'une population ou d'animaux d'un lieu à un autre. Les hirondelles migrent chaque automne.|
MILAN|Grande ville du nord de l'Italie, capitale de la mode et du football (Inter, Milan AC), avec sa cathédrale gothique et la Scala. Aussi : oiseau rapace.|
MILICE|Troupe armée formée de citoyens et qui n'appartient pas à l'armée régulière. Sous l'Occupation, organisation collaborant avec les nazis.|
MIMOSA|Arbuste aux petites boules jaunes duveteuses, qui fleurit en hiver dans le Midi. Aussi : cocktail au champagne et jus d'orange.|
MINERAI|Roche contenant un métal en quantité exploitable, qu'on extrait dans une mine et qu'on traite pour obtenir le métal.|
MINISTRE|Membre du gouvernement, chargé d'un domaine (santé, éducation). Le Premier ministre dirige le gouvernement.|
MINOTAURE|Monstre de la mythologie, mi-homme mi-taureau, enfermé dans le Labyrinthe de Crète. Thésée le tua.|
MINUTE|Durée de 60 secondes, soixantième partie d'une heure.|
MIRABELLE|Petite prune jaune et sucrée de Lorraine, qui donne de la confiture et une eau-de-vie.|
MIRADOR|Tour de guet d'où l'on surveille les alentours, comme dans un camp ou une prison.|
MIRAGE|Illusion d'optique des déserts, où l'on croit voir de l'eau au loin. Au figuré : illusion trompeuse.|
MIROIR|Surface polie qui réfléchit les images. Au figuré : ce qui reflète fidèlement quelque chose.|
MISSISSIPPI|Grand fleuve des États-Unis, qui traverse le pays du nord au sud jusqu'au golfe du Mexique. Il baigne la Nouvelle-Orléans.|
MISTRAL|Vent violent, froid et sec, qui souffle dans la vallée du Rhône et en Provence, du nord vers le sud.|
MITAINE|Gant qui laisse les doigts à découvert, ou qui n'a qu'un compartiment pour les quatre doigts.|
MITOSE|Division d'une cellule en deux cellules filles identiques, avec le même nombre de chromosomes. C'est ainsi que le corps grandit et se répare.|
MODÉRATEUR|Sur un forum, personne qui veille au respect des règles et supprime les messages interdits. Au sens général : celui qui tempère.|
MODÉRATION|Fait de rester dans la juste mesure, d'éviter les excès, dans ses actes, ses paroles ou ses opinions.|
MOELLE|Tissu mou au centre des os qui fabrique les cellules du sang. La moelle épinière, elle, est dans la colonne vertébrale et transmet les messages du cerveau.|
MOELLON|Pierre de construction brute ou à peine taillée, utilisée pour monter des murs.|
MOINEAU|Petit oiseau brun et gris très commun dans les villes, qui vit près des maisons et se nourrit de graines et de miettes.|
MOIS|Période d'un douzième d'année : janvier, février… Il dure 28 à 31 jours.|
MÔLE|Grande digue qui protège un port. Aussi : unité de quantité de matière en chimie.|
MOLÉCULE|Groupe d'atomes liés entre eux. L'eau est une molécule : deux atomes d'hydrogène et un d'oxygène (H2O).|
MOLIÈRE|Grand auteur de théâtre du XVIIe siècle (1622-1673), auteur de comédies comme Le Misanthrope, L'Avare et Tartuffe.|
MOMIE|Corps humain ou animal conservé après la mort grâce à l'embaumement, comme chez les anciens Égyptiens.|
MONARCHIE|Régime politique dirigé par un roi ou une reine, dont le pouvoir se transmet en général dans la famille.|
MONASTÈRE|Bâtiment où vivent des moines ou des moniales, à l'écart du monde. L'abbaye du Mont-Saint-Michel en est un.|
MONET|Claude Monet (1840-1926), peintre français impressionniste, auteur de Impression, soleil levant, des Nymphéas et de la cathédrale de Rouen.|
MONGOLIE|Pays d'Asie centrale, entre la Russie et la Chine, aux immenses steppes, patrie de Gengis Khan. Sa capitale est Oulan-Bator.|
MONNAIE|Argent sous forme de pièces ou de billets, qui sert à payer. Aussi : ce qu'on rend après paiement.|
MONOLOGUE|Discours qu'un personnage prononce seul, ou à voix haute, sans interlocuteur. Dans les pièces, il exprime ses pensées.|
MONT-BLANC|Plus haut sommet des Alpes et d'Europe occidentale (4 805 m), entre la France et l'Italie. Le toit de l'Europe occidentale.|
MONTAGNE|Grande élévation naturelle du terrain, plus haute qu'une colline.|
MONTAIGNE|Michel de Montaigne (1533-1592), écrivain français de la Renaissance, auteur des Essais, où il se décrit lui-même avec sincérité.|
MONTPELLIER|Grande ville de l'Hérault, dans le Languedoc, dynamique et étudiante, au bord de la Méditerranée.|
MONTRE|Petite horloge qu'on porte au poignet. Aussi : verbe « montrer » conjugué (il montre).|
MONTRÉAL|Plus grande ville francophone d'Amérique, au Québec, sur une île du Saint-Laurent.|
MOQUETTE|Revêtement de sol en tissu épais fixé sur toute la surface d'une pièce.|
MORALE|Ensemble des règles de conduite qui distinguent le bien du mal. Aussi : leçon d'une histoire (la morale de la fable).|
MORSE|Grand mammifère marin des mers arctiques, à longues défenses et à moustaches. Le code Morse, lui, vient d'un inventeur.|
MORUE|Poisson de l'Atlantique Nord, qu'on mange frais ou salé et séché. La brandade est faite de morue.|
MOSAÏQUE|Décor fait de petits morceaux de pierre, de verre ou de céramique, assemblés pour former une image. Typique de l'Antiquité romaine.|
MOSCOU|Capitale de la Russie, avec le Kremlin et la place Rouge.|
MOSELLE|Rivière du nord-est de la France, qui arrose Metz, affluent du Rhin. Elle donne aussi son nom à un département.|
MOT DE PASSE|Suite secrète de caractères qui permet d'accéder à un compte ou à un appareil. Il vaut mieux qu'il soit long et unique.|
MOT|Ensemble de lettres ou de sons qui forme une unité de sens dans une langue, comme ce mot-ci.|
MOTEUR|Machine qui transforme une énergie (essence, électricité) en mouvement, pour faire avancer un véhicule. Au figuré : ce qui pousse à agir.|
MOTO|Véhicule à deux roues et à moteur, qu'on enfourche, plus gros qu'un scooter. Abréviation de « motocyclette ».|
MOUCHE|Petit insecte volant qui bourdonne et se nourrit de matières sucrées ou en décomposition. Aussi : petite barbe sous la lèvre.|
MOUETTE|Oiseau de mer blanc et gris, au cri strident, qui suit les bateaux de pêche. Proche du goéland.|
MOUFLE|Gant épais dont les quatre doigts sont réunis dans un seul compartiment, le pouce étant séparé.|
MOUFLON|Mouton sauvage des montagnes ; le mâle porte de grandes cornes enroulées. Il vit notamment en Corse et en Sardaigne.|
MOULE|Petit coquillage noir allongé, qui vit en grappes sur les rochers. Moules-frites : plat typique du Nord et de Belgique. Aussi : récipient pour mouler.|
MOULIN|Machine qui broie des grains en farine, actionnée par le vent ou l'eau. Aussi : petit appareil de cuisine (moulin à poivre) ou cabaret (Moulin Rouge).|
MOUSSAILLON|Jeune marin, apprenti sur un navire. On l'emploie en appelant affectueusement un enfant.|
MOUSSE|Petite plante verte douce qui forme un tapis sur les pierres, les troncs et le sol humide. Aussi : écume légère (de savon, de chocolat).|
MOUSSON|Vent saisonnier d'Asie du Sud et d'Asie du Sud-Est, qui change de direction : il apporte des pluies diluviennes en été.|
MOUSTIQUE|Petit insecte volant dont la femelle pique pour se nourrir de sang et peut transmettre des maladies (paludisme, dengue).|
MOUTARDE|Condiment piquant fait de graines de moutarde broyées, avec du vinaigre. Dijon en est la capitale.|
MOUTON|Animal de ferme à toison épaisse, élevé pour sa laine, sa viande et son lait. La femelle est la brebis, le petit l'agneau.|
MOYENNE|Valeur obtenue en additionnant plusieurs nombres puis en divisant par leur quantité. Aussi : note à avoir « pour passer » (10/20).|
MOZAMBIQUE|Pays d'Afrique orientale, au bord de l'océan Indien. Sa capitale est Maputo.|
MOZZARELLA|Fromage italien blanc et filant, à pâte molle, fait de lait de bufflonne ou de vache, qui garnit les pizzas.|
MUESLI|Mélange de flocons de céréales, de fruits secs et de graines, qu'on mange au petit déjeuner avec du lait ou du yaourt. D'origine suisse.|
MUGUET|Petite fleur blanche en clochettes, au parfum délicat, qu'on offre le 1er mai comme porte-bonheur. Toute la plante est toxique.|
MULET|Poisson de mer ou d'estuaire au corps allongé. Autre sens : hybride de l'âne et de la jument.|
MULHOUSE|Ville d'Alsace, grand centre industriel, avec la Cité de l'automobile, le plus grand musée automobile du monde.|
MULOT|Petit rongeur des champs et des bois, plus gros qu'une souris, qui se nourrit de graines.|
MULTIPLE|Résultat de la multiplication d'un nombre par un entier : 12 est un multiple de 3. Aussi : qui est composé de plusieurs parties.|
MUNCH|Edvard Munch (1863-1944), peintre norvégien, auteur du Cri.|
MUNICH|Capitale de la Bavière, en Allemagne, connue pour sa fête de la bière, l'Oktoberfest, et son club de football.|
MUQUEUSE|Fine membrane humide qui tapisse l'intérieur du nez, de la bouche ou de l'intestin et sécrète du mucus pour les protéger.|
MUR|Paroi verticale en pierre, briques ou béton, qui forme ou sépare des pièces ou entoure un terrain.|
MUSCLE|Organe fait de fibres qui se contractent pour produire du mouvement. Il y a environ 600 muscles dans le corps humain.|
MUSÉE|Lieu où l'on conserve et expose des œuvres d'art, des objets historiques ou scientifiques, pour le public. Le Louvre en est un.|
MUSIQUE|Art de combiner les sons (mélodie, rythme, harmonie). Aussi : œuvre musicale.|
MUSSET|Alfred de Musset (1810-1857), poète et dramaturge romantique français, auteur de On ne badine pas avec l'amour et de Lorenzaccio.|
MUTATION|Modification accidentelle de l'ADN d'un être vivant, qui peut changer un caractère. Aussi : changement d'un poste.|
MUTINERIE|Révolte collective de soldats ou de marins contre leurs chefs.|
MYRTILLE|Petite baie bleu foncé des sous-bois de montagne, savoureuse en tarte et en confiture.|
MYSTÈRE|Chose difficile à expliquer ou secrète, qui suscite la curiosité.|
MYTHE|Récit fabuleux des temps anciens qui met en scène dieux et héros, et explique le monde. Au figuré : croyance fausse mais répandue.|
NAIN|Petit être des légendes, mineur et forgeron. Aussi : personne de très petite taille, ou un astre (nain blanc).|
NAIROBI|Capitale du Kenya, à la porte de parcs nationaux comme celui de Nairobi.|
NAÏVETÉ|Simplicité excessive de celui qui croit tout ce qu'on lui dit, qui ne soupçonne pas le mal.|
NAMIB|Désert côtier de Namibie, le long de l'océan Atlantique, parmi les plus anciens du monde, célèbre pour ses dunes rouges géantes.|
NAMIBIE|Pays d'Afrique australe, sur l'Atlantique, très peu peuplé, célèbre pour ses déserts. Sa capitale est Windhoek.|
NANCY|Ville de Lorraine, célèbre pour la place Stanislas, ses grilles dorées, et l'école d'art de Nancy (Art nouveau).|
NANTES|Ville de la Loire-Atlantique, ancienne capitale des ducs de Bretagne. Jules Verne y est né.|
NAPLES|Grande ville du sud de l'Italie, au pied du Vésuve, berceau de la pizza.|
NAPOLÉON|Napoléon Ier (1769-1821), général corse devenu empereur des Français en 1804. Vaincu à Waterloo en 1815, il meurt en exil à Sainte-Hélène.|
NAPPE|Tissu qu'on étend sur une table pour manger. Aussi : grande étendue d'un liquide ou d'un gaz (nappe de pétrole, nappe phréatique).|
NARCISSE|Fleur jaune ou blanche du printemps, en forme de trompette. Dans la mythologie, jeune homme amoureux de son reflet.|
NARRATEUR|Celui qui raconte l'histoire dans un récit. Il peut être un personnage ou une voix extérieure.|
NARTHEX|Vestibule couvert à l'entrée d'une église ancienne, d'abord réservé à ceux qui n'avaient pas encore reçu le baptême.|
NARVAL|Baleine de l'Arctique dont le mâle porte une longue défense torsadée sur le front. Elle a inspiré la légende de la licorne de mer.|
NATATION|Sport ou activité de nager dans l'eau. Les nages sont : crawl, brasse, dos crawlé, papillon.|
NAUFRAGE|Perte d'un navire qui coule ou s'échoue. Au figuré : échec complet. Le Titanic a fait naufrage en 1912.|
NAVET|Racine blanche à collet violet, qu'on met dans le pot-au-feu. Au figuré : mauvais film ou œuvre.|
NAVETTE|Véhicule qui fait des allers-retours réguliers entre deux lieux. Aussi : engin spatial réutilisable, ou instrument du tisserand.|
NAVIGATEUR|Logiciel qui permet de parcourir les pages web : Firefox, Chrome, Edge. Aussi : personne qui dirige un bateau ou un avion.|
NÉBULEUSE|Immense nuage de gaz et de poussières dans l'espace, où naissent souvent des étoiles.|
NÉCROPOLE|Grand cimetière antique, « ville des morts ».|
NEF|Grande salle centrale d'une église, où se tiennent les fidèles. Ancien mot pour un grand navire.|
NÉFASTE|Qui apporte le malheur ou le mal, qui nuit.|
NÉGLIGENCE|Manque de soin ou d'attention dans ce qu'on fait ; oubli coupable.|
NEIGE|Eau gelée qui tombe en flocons blancs quand il fait très froid.|
NÉNUPHAR|Plante aquatique aux larges feuilles rondes qui flottent et aux belles fleurs. Monet l'a peint dans ses « Nymphéas ».|
NÉOLITHIQUE|Période de la préhistoire, dite « de la pierre polie » : les humains deviennent agriculteurs, éleveurs et sédentaires, fabriquent des poteries.|
NÉON|Gaz rare qui produit une lumière rouge-orangé quand on le soumet à un courant. Il éclaire les enseignes lumineuses.|
NÉPAL|Pays de l'Himalaya, entre l'Inde et la Chine, qui abrite huit des dix plus hauts sommets du monde, dont l'Everest. Capitale : Katmandou.|
NEPTUNE|Huitième planète du système solaire, très lointaine, bleue. Dieu romain de la mer.|
NERF|Dans un jeu vidéo, diminution de la puissance d'un personnage ou d'une arme par les développeurs. Le contraire est le buff.|
NÉRON|Empereur romain de 54 à 68, resté célèbre pour sa cruauté. Selon la légende, il aurait joué de la lyre pendant l'incendie de Rome.|
NERVAL|Gérard de Nerval (1808-1855), poète et conteur romantique français, auteur de Sylvie et des Chimères.|
NEURONE|Cellule du système nerveux qui transmet des signaux électriques. Le cerveau humain en possède environ 86 milliards.|
NEUTRON|Particule du noyau de l'atome, sans charge électrique. Elle joue un rôle clé dans la fission nucléaire.|
NEZ|Organe de l'odorat, au milieu du visage, aussi utilisé pour respirer.|
NICE|Ville de la Côte d'Azur, célèbre pour sa promenade des Anglais, son carnaval et sa salade niçoise.|
NICKEL|Métal blanc argenté, dur et résistant à la rouille, utilisé pour les pièces de monnaie et l'acier inoxydable. Au figuré : très propre.|
NICOSIE|Capitale de Chypre, restée la seule capitale d'Europe coupée en deux par une ligne de démarcation.|
NID DE POULE|Trou creusé dans la chaussée par l'usure ou le gel, où une voiture peut abîmer sa roue.|
NIETZSCHE|Philosophe allemand du XIXe siècle. Il critique la morale traditionnelle, annonce que « Dieu est mort » et rêve d'un « surhomme » qui crée ses propres valeurs.|
NIGER|Grand fleuve d'Afrique de l'Ouest, qui traverse notamment le Mali et le Niger avant d'atteindre l'Atlantique au Nigeria.|
NIGERIA|Pays le plus peuplé d'Afrique, à l'ouest du continent, sur le golfe de Guinée. Capitale : Abuja.|
NIL|Fleuve d'Afrique, le plus long du monde (environ 6 650 km), qui traverse l'Égypte avant la Méditerranée. Il a permis l'essor de la civilisation égyptienne.|
NÎMES|Ville du Gard, célèbre pour ses Arènes romaines très bien conservées et la Maison carrée. Près du pont du Gard. Le mot « denim » vient de « de Nîmes ».|
NIVEAU|Hauteur ou étage. Dans un jeu vidéo, étape à franchir. Aussi : instrument qui mesure l'horizontalité, ou degré de compétence.|
NOBLESSE|Classe sociale privilégiée de naissance, avec des titres : duc, comte, baron. Aussi : grandeur d'âme.|
NOCTURNE|Pièce de musique rêveuse, évoquant la nuit, notamment pour piano. Chopin en a composé beaucoup. Aussi : qui a lieu la nuit.|
NOËL|Fête chrétienne célébrée le 25 décembre, qui commémore la naissance de Jésus. On y offre des cadeaux et on décore le sapin.|
NOIR|Couleur de la nuit ou de l'encre, absence de lumière.|
NOISETTE|Petit fruit sec rond et brun, à coque dure, du noisetier (coudrier). Aussi : petite quantité (une noisette de beurre).|
NOIX|Fruit du noyer, à coque dure qui se casse en deux. L'amande de la noix se mange fraîche ou sèche. « À la noix » : sans valeur.|
NOMBRE|Quantité que l'on compte ou mesure : 1, 2, 3… Aussi : catégorie grammaticale (singulier ou pluriel).|
NOOB|Dans le jargon du jeu en ligne, débutant maladroit. Peut être une moquerie ou un simple constat. Vient de l'anglais « newbie ».|
NORMANDIE|Région du nord-ouest de la France, célèbre pour son camembert, ses falaises et les plages du Débarquement du 6 juin 1944.|
NORVÈGE|Pays de Scandinavie aux fjords célèbres. Sa capitale est Oslo.|
NOSTALGIE|Regret mêlé de tendresse pour un temps passé ou un lieu lointain. Du grec « nostos » (retour) et « algos » (douleur).|
NOTAIRE|Officier public qui rédige et authentifie les actes importants : vente d'une maison, testament, contrat de mariage.|
NOTE|Évaluation chiffrée d'un travail scolaire. Aussi : son de musique, ou petit texte écrit pour se souvenir.|
NOUGAT|Confiserie de miel, d'amandes ou de pistaches, de blanc d'œuf et de sucre. Spécialité de Montélimar.|
NOUILLE|Pâte alimentaire en rubans ou en fils, très courante en Asie. Familier : personne molle ou peu dégourdie.|
NOUVEAU-NÉ|Bébé qui vient de naître (jusqu'à quatre semaines environ).|
NOUVELLE|Récit en prose court, moins long qu'un roman. Aussi : information récente.|
NOYAU|Centre d'une cellule qui contient l'ADN, ou centre d'un atome. Aussi : graine dure d'un fruit comme la cerise.|
NOYER|Grand arbre qui donne les noix. Son bois sert aussi à fabriquer des meubles.|
NU-PIEDS|Sans chaussures, pieds nus. Parfois aussi un type de sandale légère.|
NUAGE|Masse de minuscules gouttelettes d'eau ou de cristaux de glace en suspension dans le ciel. Il donne la pluie.|
NUCLÉAIRE|Relatif au noyau de l'atome. L'énergie nucléaire vient de la fission de noyaux d'uranium. Aussi : famille nucléaire (parents et enfants).|
NUIT|Période d'obscurité entre le coucher et le lever du soleil.|
OASIS|Zone de végétation et d'eau au milieu d'un désert, avec des palmiers. Au figuré : lieu de calme.|
OBÉLISQUE|Haute pierre à quatre faces terminée en pointe, élevée en Égypte. Celui de la place de la Concorde, à Paris, vient de Louxor.|
OBÉLIX|Gaulois très fort, ami d'Astérix, tailleur et livreur de menhirs, qui est tombé dans la marmite de potion quand il était petit.|
OBLIGATION|Devoir imposé par la loi ou la morale. En finance : titre d'emprunt émis par une entreprise ou un État.|
OBSÉQUIEUX|Excessivement poli et servile, pour plaire à quelqu'un de puissant.|
OBSIDIENNE|Verre naturel noir formé par une lave qui refroidit très vite. Utilisée pour fabriquer des lames à la préhistoire.|
OBSTINATION|Fait de s'entêter dans une idée ou une action malgré les obstacles ou les conseils.|
OCCUPATION|Présence d'une armée étrangère sur un territoire. En France, la période 1940-1944. Aussi : activité, métier.|
OCÉAN|Immense étendue d'eau salée qui recouvre plus de 70 % de la Terre. Les cinq océans : Atlantique, Pacifique, Indien, Arctique, Austral.|
OCTAVE|Intervalle de huit notes entre deux notes de même nom, par exemple entre un do et le do suivant. Le deuxième son a une fréquence double.|
OCTET|Groupe de 8 bits, l'unité de base de la taille des données. Un caractère de texte occupe en général un octet.|
OCTOGONE|Figure plane à huit côtés. Le panneau stop est un octogone.|
OCTOSYLLABE|Vers de huit syllabes, souvent utilisé dans les chansons et les poèmes simples.|
ODE|Poème lyrique qui célèbre quelqu'un ou quelque chose, comme l'« Ode à la joie ».|
ODYSSÉE|Poème d'Homère qui raconte le long retour d'Ulysse chez lui après la guerre de Troie. Par extension : voyage plein d'épreuves.|
OEIL|Organe de la vue. Au pluriel, « yeux ». On a deux yeux, chacun avec une pupille, un iris et une rétine.|
OEUF|Ovale protégé par une coquille, pondu par les oiseaux. Celui de la poule se mange : au plat, à la coque, en omelette.|
OGIVE|Arc formé de deux courbes qui se croisent en pointe : l'élément typique de l'architecture gothique. Aussi : tête d'un missile.|
OHM|Unité de résistance électrique, de symbole Ω, du nom du physicien allemand Georg Ohm.|
OIE|Grand oiseau de basse-cour au long cou, à plumes blanches ou grises. Son foie gras est apprécié.|
OIGNON|Bulbe à tuniques superposées, au goût fort. Il fait pleurer quand on le coupe, à cause d'un gaz irritant.|
OISE|Rivière du nord de la France, affluent de la Seine.|
OISON|Petit de l'oie.|
OLÉODUC|Long tuyau enterré ou posé au sol, qui transporte du pétrole brut sur de grandes distances.|
OLIGARCHIE|Régime politique où le pouvoir appartient à un petit nombre de personnes (richesse, famille, parti).|
OLIVE|Petit fruit vert ou noir de l'olivier, dont on tire l'huile. On la mange à l'apéritif.|
OLIVIER|Arbre du bassin méditerranéen au feuillage argenté, qui porte les olives dont on tire l'huile. Le rameau d'olivier symbolise la paix.|
OLYMPE|Montagne de Grèce où, selon la mythologie, vivaient les dieux, dont Zeus.|
OMELETTE|Plat d'œufs battus et cuits à la poêle, nature ou garnie de fromage, de jambon, de champignons.|
OMOPLATE|Grand os plat et triangulaire dans le haut du dos, à l'arrière de l'épaule.|
ONDE|Propagation d'une perturbation sans déplacement de matière : vague, son, lumière, signal radio.|
ONGLE|Lame dure et cornée à l'extrémité des doigts. Elle pousse tout au long de la vie.|
ONOMATOPÉE|Mot qui imite un bruit ou un cri, comme « boum », « miaou » ou « glouglou ».|
ONYX|Pierre fine rayée de blanc et de noir ou de couleur, variété d'agate.|
OPALE|Pierre fine blanc laiteux aux reflets irisés et changeants, très prisée en joaillerie.|
OPÉRA|Spectacle de théâtre entièrement chanté avec orchestre. Aussi : lieu où il se joue (l'Opéra Garnier).|
OPPORTUN|Qui vient au bon moment, qui convient à la situation du moment. Contraire : inopportun.|
OPTIQUE|Science de la lumière et de la vision. Aussi : ensemble des lentilles d'un appareil, ou point de vue.|
OPULENCE|Grande richesse, abondance de biens. Aussi : ampleur des formes.|
OR|Métal jaune précieux et brillant, très résistant à la rouille, de symbole Au. On en fait des bijoux et des lingots. Aussi : conjonction (« or… »).|
ORAGE|Perturbation violente de l'atmosphère, avec éclairs, tonnerre, pluie forte et parfois grêle.|
ORANG-OUTAN|Grand singe roux d'Asie du Sud-Est, vivant dans les arbres de Bornéo et Sumatra. Son nom malais signifie « homme de la forêt ».|
ORANGE|Agrume rond à peau orangée, sucré et juteux, dont on fait du jus. Aussi : la couleur entre le rouge et le jaune.|
ORATORIO|Grande œuvre musicale pour chœur, solistes et orchestre, souvent sur un sujet religieux, jouée sans décor ni costumes. Le Messie de Haendel en est un.|
ORBITE|Trajectoire d'un astre autour d'un autre : la Lune est en orbite autour de la Terre. Aussi : cavité osseuse de l'œil.|
ORC|Créature monstrueuse et guerrière des univers de fantasy comme Le Seigneur des anneaux, souvent verte et brutale.|
ORCHESTRE|Grand ensemble d'instrumentistes qui jouent ensemble sous la direction d'un chef. Aussi : partie de la salle de spectacle.|
ORCHIDÉE|Plante à fleur très variée, souvent délicate et spectaculaire. La vanille est une orchidée.|
ORDINATEUR|Machine électronique qui traite des informations selon des programmes. Il sert à écrire, calculer, jouer, naviguer.|
ORDONNANCE|Papier signé par le médecin qui indique les médicaments à prendre. Aussi : texte de loi pris par le gouvernement, ou ordre, arrangement.|
ORDONNÉE|Coordonnée verticale d'un point, lue sur l'axe des y.|
OREILLE|Organe de l'ouïe, de chaque côté de la tête. La partie externe, le pavillon, capte les sons.|
OREILLER|Coussin sur lequel on repose la tête dans le lit.|
ORGANISME|Être vivant, ou l'ensemble de ses organes. Aussi : institution ou association.|
ORGUE|Grand instrument à clavier et à tuyaux, qui joue par la soufflerie. On le trouve dans les églises. Au pluriel et féminin : « les grandes orgues ».|
ORGUEIL|Opinion exagérée qu'on a de soi-même, fierté excessive. C'est l'un des sept péchés capitaux.|
ORIFLAMME|Bannière de guerre des rois de France, rouge et à pointes. Au figuré : drapeau, étendard.|
ORION|Constellation facile à reconnaître avec ses trois étoiles alignées, la « ceinture ». Aussi un chasseur géant de la mythologie.|
ORLÉANS|Ville sur la Loire, délivrée des Anglais par Jeanne d'Arc en 1429, ce qui lui vaut son surnom de « Pucelle d'Orléans ».|
ORME|Grand arbre à feuilles dentelées, dont l'espèce a presque disparu à cause d'une maladie, la graphiose.|
ORQUE|Grand dauphin noir et blanc, redoutable chasseur marin, parfois appelé « baleine tueuse ».|
ORSAY|Musée parisien installé dans une ancienne gare, qui conserve surtout l'art de la seconde moitié du XIXe siècle, avec les impressionnistes.|
ORTHOGRAPHE|Façon correcte d'écrire les mots, avec les accents et les lettres justes.|
ORTIE|Plante sauvage dont les feuilles couvertes de poils provoquent une sensation de brûlure au toucher. Elle se mange en soupe.|
ORWELL|George Orwell (1903-1950), écrivain britannique, auteur de 1984 et de La Ferme des animaux, deux romans sur le totalitarisme.|
OS|Pièce dure et solide du squelette, faite surtout de calcium. Le corps humain adulte en compte 206.|
OSLO|Capitale de la Norvège, port au fond d'un fjord, où est remis le prix Nobel de la paix.|
OSMOSE|Passage de l'eau à travers une membrane très fine, du côté le moins concentré vers le plus concentré en substances dissoutes. Au figuré : influence mutuelle.|
OSTENTATION|Fait d'étaler ses biens ou ses qualités pour se faire remarquer. On dit « faire quelque chose avec ostentation ».|
OTARIE|Mammifère marin à oreilles externes, proche du phoque, qui sait faire des tours dans un cirque, comme jongler avec un ballon.|
OTTAWA|Capitale du Canada, sur la rivière des Outaouais, à la frontière du Québec et de l'Ontario.|
OUGANDA|Pays d'Afrique de l'Est, traversé par l'équateur et bordé par le lac Victoria. Sa capitale est Kampala.|
OURAGAN|Tempête tropicale très violente, avec des vents de plus de 118 km/h, qui se forme au-dessus de l'océan.|
OURAL|Chaîne de montagnes de Russie, qui marque la frontière entre l'Europe et l'Asie. Aussi un fleuve.|
OURS|Gros mammifère à fourrure épaisse, qui marche sur toute la plante des pieds (plantigrade) et hiberne l'hiver.|
OVIDE|Poète latin (43 av. J.-C.-17 ap. J.-C.), auteur des Métamorphoses, où il raconte les transformations des dieux et des hommes.|
OXYDATION|Réaction chimique où un corps perd des électrons, souvent en se combinant à l'oxygène. La rouille du fer en est un exemple.|
OXYDE|Composé d'un élément avec l'oxygène. La rouille est un oxyde de fer.|
OXYGÈNE|Gaz de l'air indispensable à la respiration et à la combustion. Il représente environ 21 % de l'atmosphère.|
OXYMORE|Association de deux mots de sens opposés pour créer un effet frappant.|Un « silence assourdissant » ou une « obscure clarté ».
OZONE|Gaz de formule O3. La couche d'ozone, dans l'atmosphère, filtre les rayons ultraviolets du Soleil.|
PAELLA|Plat espagnol de riz cuit avec du safran, des fruits de mer, du poulet et des légumes, dans une grande poêle.|
PAGE|Chaque côté d'une feuille de livre ou de cahier. Aussi : écran d'un site web.|
PAIN|Aliment de base fait de farine, d'eau, de sel et de levure, cuit au four : baguette, pain de campagne.|
PAIX|Absence de guerre, de conflits ; tranquillité de l'âme. Le prix Nobel de la paix récompense des acteurs de paix.|
PALAIS|Grande demeure somptueuse d'un roi, d'un chef d'État ou d'un riche personnage. Aussi : voûte de la bouche, et organe du goût.|
PALANQUIN|Siège ou litière portée par des hommes, utilisée en Orient pour transporter une personne importante.|
PALETTE|Plaque sur laquelle le peintre mélange ses couleurs. Aussi : ensemble des couleurs utilisées, ou plateau de manutention.|
PALIMPSESTE|Parchemin dont on avait effacé le texte pour en écrire un autre, mais dont l'écriture d'origine reste parfois lisible. Au figuré : ce qui garde la trace de couches successives.|
PALINDROME|Mot ou phrase qui se lit de la même façon dans les deux sens.|« Radar » et « Esope reste ici et se repose » sont des palindromes.
PALISSADE|Clôture faite de pieux de bois plantés serrés, pour protéger un lieu.|
PALLIER|Atténuer un mal ou un manque, en général de façon provisoire, sans le supprimer. Le verbe se construit sans « à ».|On pallie un manque de moyens avec de l'imagination.
PALMIER|Arbre des pays chauds au tronc droit, couronné de grandes feuilles en éventail ou en plume. Le dattier est un palmier.|
PAMPHLET|Court texte violent, qui attaque ou critique avec véhémence une personne ou une institution.|
PANCAKE|Crêpe épaisse d'origine américaine, qu'on mange au petit déjeuner avec du sirop d'érable.|
PANCRÉAS|Glande située derrière l'estomac, qui fabrique les sucs digestifs et l'insuline.|
PANDA|Gros ours noir et blanc de Chine, qui mange du bambou. Espèce protégée, emblème du WWF.|
PANÉGYRIQUE|Discours à la louange de quelqu'un, souvent excessif.|
PANIER|Contenant souple, souvent en osier, à anse, pour transporter des provisions. Au basket, filet à travers lequel on marque.|
PANOPLIE|Ensemble d'armes ou d'armures exposé. Aussi : déguisement d'enfant ou ensemble complet d'outils.|
PANTALON|Vêtement qui couvre le bas du corps, des hanches aux chevilles, avec deux jambes.|
PANTHÈRE|Grand félin au pelage tacheté (léopard) ou noir, très agile. Aussi : personne féroce.|
PANTOUFLE|Chaussure souple et confortable qu'on porte chez soi, à l'intérieur. Au figuré : « pantoufler » : quitter la fonction publique pour le privé.|
PAPIER|Matière en feuilles fabriquée à partir de fibres de bois, sur laquelle on écrit, imprime ou emballe.|
PAPILLON|Insecte aux grandes ailes colorées, qui naît d'une chenille après être passé par la chrysalide. Aussi : nage sportive, nœud, ou boîte de nuit.|
PAPYRUS|Plante d'Égypte dont les tiges, collées en feuilles, servaient de papier. Désigne aussi le document écrit dessus.|
PAQUERETTE|Petite fleur sauvage à pétales blancs et au cœur jaune, qui fleurit dans les pelouses au printemps.|
PARABOLE|Courbe en forme d'arche, comme la trajectoire d'un ballon lancé. Aussi : petit récit imagé qui enseigne une leçon, comme celles de l'Évangile.|
PARADIGME|Modèle de pensée dominant, qui fixe à une époque ce qu'on considère comme normal ou vrai dans un domaine.|La révolution copernicienne a changé le paradigme de l'astronomie.
PARADOXE|Affirmation étonnante, qui semble contraire à la logique ou au bon sens, mais qui peut contenir une vérité.|
PARAGUAY|Pays d'Amérique du Sud sans accès à la mer. Sa capitale est Asunción.|
PARALLÈLE|Se dit de deux droites qui ne se croisent jamais. Aussi : cercle imaginaire de la Terre parallèle à l'équateur, qui indique la latitude.|
PARAPLUIE|Toile tendue sur une armature pliante, pour se protéger de la pluie. Au figuré : protection.|
PARASOL|Grand parapluie qui protège du soleil, qu'on plante dans le sable ou le jardin.|
PARCHEMIN|Peau d'animal (mouton, veau) préparée pour y écrire, utilisée avant le papier au Moyen Âge.|
PARE-BRISE|Grande vitre avant d'un véhicule, qui protège le conducteur du vent et des insectes.|
PARE-CHOCS|Pièce à l'avant et à l'arrière d'une voiture, destinée à amortir les chocs.|
PARE-FEU|En informatique, programme ou matériel qui filtre les connexions d'un réseau pour le protéger des intrusions. Aussi : écran qui arrête un incendie.|
PARENT|Père ou mère. Au pluriel, « les parents » : le père et la mère. Aussi : membre de la famille.|
PARFUM|Odeur agréable ; ou produit liquide qu'on applique sur la peau pour sentir bon. Aussi : saveur d'une glace.|
PARIS|Capitale de la France, sur la Seine, avec la tour Eiffel, le Louvre et Notre-Dame. Aussi : prénom d'un héros grec.|
PARLEMENT|Assemblée qui vote les lois. En France, il comprend l'Assemblée nationale et le Sénat.|
PARODIE|Imitation moqueuse d'une œuvre sérieuse pour en faire rire. Aussi : imitation grossière.|
PARTIALITÉ|Fait de favoriser une personne ou un camp contre un autre, sans être équitable. Contraire : impartialité.|
PARTICIPE|Forme du verbe qui peut s'employer comme adjectif ou aider à former un temps composé. Participe présent : « chantant ». Participe passé : « chanté ».|
PARTITION|Texte écrit de la musique, qui indique les notes à jouer. Aussi : division d'un territoire en parts.|
PARVIS|Espace libre devant l'entrée d'une église ou d'un grand bâtiment. Celui de Notre-Dame, à Paris, est célèbre.|
PAS DE LOUP|Marche silencieuse de quelqu'un qui avance sans bruit pour ne pas être entendu. Aussi : tirer un pas de loup pour surprendre.|
PASCAL|Blaise Pascal, savant et écrivain français du XVIIe siècle : machine à calculer (la Pascaline), études sur la pression, et un livre de réflexions, les Pensées. Aussi une unité de pression.|
PASSE-PLAT|Ouverture percée dans un mur, entre la cuisine et la salle à manger, pour passer les plats.|
PASSE-TEMPS|Activité qu'on fait pour se distraire et occuper son temps libre, comme les mots croisés.|
PASSEPORT|Document officiel d'identité qui permet de franchir les frontières et voyager à l'étranger.|
PASSOIRE|Récipient percé de trous, qui retient les aliments solides et laisse passer l'eau, comme pour égoutter des pâtes.|
PASTEL|Bâtonnet de craie colorée tendre qui sert à dessiner. Aussi : couleur douce et pâle.|
PASTÈQUE|Gros fruit d'été à écorce verte et à chair rouge juteuse remplie de pépins noirs. On dit aussi melon d'eau.|
PASTICHE|Œuvre qui imite le style d'un auteur ou d'un artiste, sans moquerie, par jeu ou par hommage.|
PATAGONIE|Vaste région du sud de l'Amérique du Sud, à cheval sur l'Argentine et le Chili, de steppes, de glaciers et de montagnes.|
PATCH|Mise à jour qui corrige des erreurs ou ajuste l'équilibre d'un jeu ou d'un logiciel. Le mot signifie « rustine ».|
PÂTÉ|Préparation de viande hachée cuite en terrine ou en croûte. Aussi : tache d'encre, ou bloc de maisons.|
PÂTES|Aliment fait de farine et d'eau, façonné en tubes, coquilles ou rubans : spaghettis, tagliatelles, macaronis.|
PATHÉTIQUE|Qui émeut fortement, en suscitant la pitié ou la tristesse. Parfois : ridiculement émouvant.|
PATIENCE|Capacité à attendre calmement sans s'énerver. Aussi : jeu de cartes qu'on joue seul.|
PÂTISSERIE|Gâteaux, tartes et sucreries. Aussi : boutique qui en vend, ou art d'en préparer.|
PÂTISSIER|Artisan qui fabrique et vend des gâteaux et des desserts.|
PATRICIEN|Dans la Rome antique, citoyen issu des familles les plus anciennes et privilégiées, par opposition aux plébéiens.|
PATRIMOINE|Ensemble des biens (argent, maisons, objets) qu'une personne possède, ou héritage culturel d'un pays (monuments, traditions).|
PAVOIS|Ensemble des drapeaux hissés sur un navire pour une fête. À l'origine : grand bouclier.|
PAYSAGE|Étendue de campagne ou de nature qu'on voit d'un lieu. Aussi : tableau qui la représente.|
PAYSAN|Personne qui vit à la campagne et cultive la terre ou élève des animaux. Synonyme : agriculteur.|
PÉAGE|Poste où l'on paie pour emprunter une autoroute, un pont ou un tunnel.|
PEAU-ROUGE|Ancien nom, aujourd'hui péjoratif, donné aux Amérindiens. On préfère « Amérindien » ou le nom de chaque peuple.|
PEAU|Enveloppe qui recouvre le corps. C'est le plus grand organe : elle protège, sent le toucher et régule la température.|
PÊCHE|Fruit à peau duveteuse et à gros noyau. Aussi : activité qui consiste à attraper des poissons (avec un « ê »).|
PÊCHEUR|Personne qui pêche des poissons, par métier ou par loisir, en mer ou en rivière.|
PÉDIATRE|Médecin spécialiste des enfants, de la naissance à l'adolescence.|
PÉGASE|Cheval blanc ailé de la mythologie grecque, né du sang de la Gorgone Méduse. Le héros Bellérophon le monta pour vaincre la Chimère.|
PEIGNE|Objet à dents, pour démêler ou coiffer les cheveux. « Passer au peigne fin » : examiner minutieusement.|
PEIGNOIR|Vêtement long et absorbant qu'on enfile en sortant du bain ou de la douche.|
PEINTRE|Artiste qui crée des tableaux avec de la peinture. Aussi : ouvrier qui peint les murs des bâtiments.|
PEINTURE|Art de représenter des images avec de la couleur sur une surface. Aussi : matière colorée qu'on étale sur un mur.|
PÉKIN|Capitale de la Chine, où se trouve la Cité interdite, ancien palais des empereurs.|
PÉLICAN|Grand oiseau d'eau au bec muni d'une poche extensible où il garde ses poissons.|
PELLE|Outil à manche et à plateau, pour creuser et déplacer de la terre, du sable ou de la neige. Aussi : engin de chantier.|
PELUCHE|Jouet souple en tissu à poils, comme un ours en peluche. Aussi : tissu doux et velouté.|
PENCHANT|Inclination naturelle vers quelque chose, une tendance, un goût.|
PENDULE|Masse suspendue à un fil qui oscille régulièrement. Aussi : horloge à balancier (au féminin : une pendule).|
PÉNINSULE|Territoire entouré d'eau sur presque tout son contour, sauf d'un côté. L'Italie et la Bretagne en sont.|
PENSÉE|Petite fleur de jardin aux pétales veloutés bicolores. Aussi : ce qu'on pense, une idée.|
PÉNURIE|Manque important d'un produit ou d'une ressource, qui n'est plus disponible en quantité suffisante.|
PERCEUSE|Outil électrique qui perce des trous dans le bois, le métal ou le mur, avec une mèche.|
PERCHE|Poisson d'eau douce au dos rayé et aux nageoires épineuses. Aussi : longue barre de bois ou de métal, dont on se sert en saut à la perche.|
PERDRIX|Oiseau de plaine, au plumage brun et gris, qui court plus qu'il ne vole. Gibier traditionnel des chasseurs.|
PERFIDE|Qui trahit sournoisement, qui cache sa malveillance sous des dehors aimables. « La perfide Albion » désigne ironiquement l'Angleterre.|
PÉRICLÈS|Homme d'État athénien du Ve siècle av. J.-C. Sous son influence, Athènes vit son âge d'or : démocratie, arts, Parthénon.|
PÉRIDOT|Pierre fine d'un vert olive, variété de l'olivine.|
PÉRIHÉLIE|Point de l'orbite d'une planète où elle est la plus proche du Soleil. L'inverse s'appelle l'aphélie. La Terre y passe début janvier.|La Terre est au périhélie en janvier, en plein hiver dans l'hémisphère nord.
PÉRIMÈTRE|Longueur du contour d'une figure plane. Pour un rectangle : deux fois la longueur plus deux fois la largeur.|
PÉRIPLE|Long voyage, à l'origine en bateau autour d'une mer ou d'un continent. Aujourd'hui, tout grand voyage avec des étapes et des détours.|
PÉRISTYLE|Colonnade qui entoure un édifice ou une cour intérieure.|
PÉRONÉ|Os long et fin de la jambe, situé à l'extérieur, à côté du tibia.|
PÉROU|Pays d'Amérique du Sud des anciens Incas, avec la cité du Machu Picchu. Capitale : Lima.|
PERPIGNAN|Préfecture des Pyrénées-Orientales, ville catalane de France, proche de l'Espagne.|
PERPLEXE|Embarrassé et hésitant devant quelque chose qu'on ne comprend pas ou qui laisse indécis.|
PERROQUET|Oiseau aux couleurs vives et au bec crochu, capable d'imiter la voix humaine.|
PERSIENNE|Volet extérieur composé de lames inclinées, qui laissent passer l'air et un peu de lumière.|
PERSIL|Herbe aromatique à feuilles vertes frisées ou plates, très utilisée en cuisine, qu'on hache sur les plats.|
PERSONNAGE|Être imaginaire qui agit dans une histoire. Aussi : personne importante.|
PERTINENT|Qui convient exactement à ce dont il s'agit, qui est juste et bien choisi : une remarque pertinente.|
PERVENCHE|Petite plante couverte de fleurs bleu-violet. « Pervenche » désigne aussi, familièrement, une contractuelle.|
PETIT POIS|Petite graine verte et ronde, qui pousse dans des cosses, qu'on mange cuite comme légume.|
PETIT-FOUR|Pâtisserie minuscule, qu'on sert en une bouchée avec le café ou lors d'une réception.|
PETIT-LAIT|Liquide jaunâtre qui reste du lait quand on a fait le fromage. « Boire du petit-lait » : être flatté.|
PETIT-SUISSE|Petit fromage frais, doux et crémeux, vendu en petits pots individuels, qui se mange avec du sucre ou des fruits.|
PÉTROLE|Huile minérale noire tirée du sous-sol, qui donne essence, gazole, plastiques. On l'appelle l'« or noir ».|
PÉTUNIA|Plante de balcon aux fleurs en entonnoir, très colorées.|
PEUPLIER|Grand arbre élancé et rapide, qu'on plante souvent en lignes au bord des routes et des rivières.|
PEUR|Émotion ressentie devant un danger, réel ou imaginé. Elle fait battre le cœur plus vite.|
PHARAON|Souverain de l'Égypte ancienne, considéré comme un dieu vivant. Toutankhamon et Ramsès II en sont.|
PHARE|Tour élevée au bord de la mer, équipée d'une puissante lumière pour guider les navires. Aussi : projecteur d'une voiture.|
PHARMACIEN|Professionnel qui prépare et vend des médicaments en pharmacie, et conseille les patients.|
PHÉNIX|Oiseau mythique qui, après avoir brûlé, renaît de ses cendres. Symbole de renaissance.|
PHILOSOPHE|Personne qui réfléchit aux grandes questions : l'existence, le bien, la vérité. Socrate, Descartes, Sartre en sont. Le mot veut dire « ami de la sagesse ».|
PHISHING|Arnaque où un faux message (courriel, SMS) imite votre banque ou un site connu pour vous pousser à donner mots de passe ou numéros de carte. En français : hameçonnage.|Ne cliquez pas sur ce lien : c'est du phishing.
PHOQUE|Mammifère marin à fourrure courte et à nageoires, qui vit dans les eaux froides et se nourrit de poissons.|
PHOSPHORE|Élément chimique de numéro 15, indispensable aux os et à l'ADN. Il entre dans la fabrication des allumettes et des engrais.|
PHOTO|Abréviation de photographie : image obtenue avec un appareil qui capte la lumière.|
PHOTON|Grain de lumière : particule sans masse qui transporte l'énergie du rayonnement lumineux.|
PHRASE|Suite de mots organisés qui exprime une idée complète. Elle commence par une majuscule et finit par un point.|
PHYSIQUE|Science qui étudie la matière, l'énergie, le mouvement, la lumière, les forces. Aussi : apparence du corps.|
PIANO|Grand instrument à clavier dont les cordes sont frappées par des marteaux. Il y a 88 touches.|
PICASSO|Pablo Picasso (1881-1973), peintre espagnol installé en France, cofondateur du cubisme. Auteur de Guernica et des Demoiselles d'Avignon.|
PICCOLO|Très petite flûte traversière, qui joue une octave plus haut que la flûte ordinaire. Le mot signifie « petit » en italien.|
PIE-GRIÈCHE|Petit oiseau chasseur qui empale ses proies (insectes, lézards) sur des épines pour les garder en réserve.|
PIÈCE MONTÉE|Grand gâteau fait de petits choux empilés en pyramide et caramélisés, servi aux mariages et aux baptêmes.|
PIED|Extrémité de la jambe, sur laquelle on marche. Aussi : unité de longueur ancienne, base d'un meuble.|
PIERRE|Matière minérale dure : roche, caillou. Aussi : matériau de construction.|
PIÉTÉ|Dévotion, attachement sincère à la religion et à ses pratiques. « Piété filiale » : respect envers ses parents.|
PIEUVRE|Mollusque marin à huit bras munis de ventouses, intelligent, capable de changer de couleur et de lancer de l'encre.|
PIGEON|Oiseau de ville au plumage gris, qui roucoule et picore. Aussi : personne qui se fait duper.|
PIGMENT|Substance colorée, minérale ou organique, qu'on utilise dans les peintures. Aussi : ce qui colore la peau, la mélanine.|
PILE|Source portative d'électricité qui fait fonctionner une télécommande ou une lampe. Aussi : côté d'une pièce, ou tas.|
PILORI|Poteau ou plateforme où l'on exposait les condamnés aux injures de la foule. Au figuré : « clouer au pilori », c'est dénoncer publiquement.|
PILOTE|Personne qui conduit un avion, un navire ou une voiture de course. En informatique, programme qui commande un périphérique.|
PIN|Conifère à aiguilles groupées par deux ou trois, qui porte des pommes de pin. Le bois du pin sert à la menuiserie.|
PINCEAU|Instrument à poils fixés à un manche, pour étaler de la peinture ou de la colle.|
PING|Temps (en millisecondes) qu'un signal met pour aller à un serveur et revenir. Plus il est bas, plus la connexion est réactive.|
PINGOUIN|Oiseau marin noir et blanc des régions froides de l'Arctique. Attention : le manchot, lui, vit dans l'Antarctique et ne vole pas non plus.|
PINSON|Petit oiseau chanteur très commun, au plumage coloré. « Gai comme un pinson ».|
PIQUE-NIQUE|Repas pris en plein air, sur l'herbe ou à la plage, avec des provisions apportées.|
PIRATE|Bandit qui attaque les navires pour les piller. Aussi : personne qui copie illégalement (pirate informatique).|
PISSENLIT|Plante à fleur jaune, qui devient une boule de duvet blanc dont les graines s'envolent au vent. Ses feuilles se mangent en salade.|
PISTON|Pièce qui coulisse dans un cylindre sous l'effet de la pression, comme dans un moteur. Aussi : appui de quelqu'un (avoir du piston).|
PITOYABLE|Qui inspire la compassion, ou, au contraire, qui est très mauvais : un résultat pitoyable.|
PIVERT|Oiseau au plumage vert qui frappe l'écorce des arbres de son bec pour y trouver des insectes.|
PIVOINE|Grande fleur de jardin, rose, blanche ou rouge, très parfumée, aux pétales nombreux. « Rouge comme une pivoine » : très rouge de gêne.|
PIXEL|Plus petit élément d'une image numérique : un carré de couleur. Une image est faite de millions de pixels.|
PIZZA|Galette ronde de pâte garnie de tomate, de fromage et d'autres ingrédients, cuite au four. Plat italien, né à Naples.|
PIZZICATO|Consigne musicale : jouer en pinçant les cordes avec les doigts plutôt qu'en utilisant l'archet.|
PLACARD|Meuble encastré dans un mur, fermé par une porte, pour ranger des affaires. « Mettre au placard » : écarter quelqu'un.|
PLACE FORTE|Ville ou lieu solidement fortifié et défendu. Au figuré : bastion de défense.|
PLACE|Espace public découvert dans une ville, entouré de bâtiments. Aussi : emplacement, siège ou rang dans un classement.|
PLAFOND|Surface supérieure qui ferme une pièce, au-dessus de la tête. Aussi : limite à ne pas dépasser (plafond de ressources).|
PLAGE|Bande de sable ou de galets au bord de la mer, où l'on se baigne et se détend.|
PLAID|Grande couverture de laine à carreaux, d'origine écossaise, pour se couvrir sur un canapé ou en voyage.|
PLAIDOIRIE|Discours prononcé par un avocat devant le tribunal pour défendre son client.|
PLAINE|Vaste étendue de terrain plat ou peu élevé, souvent cultivée.|
PLANCHER|Sol d'une pièce fait de planches de bois. Aussi : le niveau minimal d'un chiffre.|
PLANCTON|Ensemble de très petits organismes qui flottent dans l'eau et dont se nourrissent de nombreux animaux marins, dont la baleine.|
PLANÈTE|Astre qui tourne autour d'une étoile, sans produire de lumière propre. Le Soleil a huit planètes, dont la Terre.|
PLAQUETTE|Cellule du sang qui permet de boucher une blessure en formant un caillot. Aussi : petite plaque, comme une plaquette de beurre.|
PLASMA|Gaz si chaud ou si chargé que ses atomes sont déchirés en ions : le quatrième état de la matière, après solide, liquide et gaz. Le Soleil, les éclairs et les néons en contiennent. En médecine : la partie liquide du sang.|
PLATANE|Grand arbre d'ombrage aux larges feuilles lobées et à l'écorce qui s'écaille en plaques. Il borde les routes du Midi.|
PLATEAU|Étendue de terrain plat, située en hauteur, bordée de versants. Aussi : support plat pour porter des plats, ou décor d'un tournage.|
PLATEFORME|Surface plane et surélevée. Aussi : site web qui regroupe des services, ou programme politique.|
PLATINE|Métal blanc argenté, plus rare que l'or, utilisé en bijouterie et dans les pots catalytiques. Aussi : tourne-disque, ou couleur blond très clair.|
PLATON|Philosophe grec, disciple de Socrate et maître d'Aristote. Il a écrit des dialogues, dont La République, et imaginé le mythe de la caverne.|
PLÉBÉIEN|Dans la Rome antique, membre de la plèbe, c'est-à-dire du peuple, par opposition aux patriciens. Au figuré : de goût populaire ou commun.|
PLÉBISCITE|Vote où tout le peuple répond par oui ou non à une question, souvent pour approuver un dirigeant. Napoléon III en organisa plusieurs.|
PLÉIADES|Amas de jeunes étoiles bleues, dans la constellation du Taureau, visible à l'œil nu : on l'appelle aussi les Sept Sœurs.|
PLEIN AIR|Extérieur, à l'air libre. « Activités de plein air » : se pratiquent dehors.|
PLÉNITUDE|État d'épanouissement complet, où rien ne manque.|
PLÉONASME|Redondance : on dit deux fois la même chose. C'est parfois une faute, parfois un effet voulu pour insister.|« Monter en haut » ou « au jour d'aujourd'hui » sont des pléonasmes.
PLIE|Poisson plat de la Manche et de l'Atlantique, voisin de la limande, à taches orangées sur le dos.|
PLOMB|Métal gris, mou et très lourd, de symbole Pb. Il est toxique : on ne l'utilise plus dans les peintures ni les canalisations.|
PLOMBIER|Artisan qui installe et répare les tuyaux, les robinets et le chauffage.|
PLUIE|Eau qui tombe du ciel en gouttes quand les nuages sont chargés.|
PLUME|Poil d'oiseau. Autrefois, on écrivait avec une plume d'oie trempée dans l'encre. Aussi : style d'un écrivain.|
PLURIEL|Forme d'un mot qui désigne plusieurs êtres ou choses, en général avec un « s » : des chats.|
PLUS-VALUE|Gain obtenu en revendant un bien plus cher qu'on l'a acheté.|
PLUVIER|Oiseau échassier de taille moyenne qui court sur les plages, les prés et les champs.|
PNEU|Enveloppe de caoutchouc gonflée d'air, montée sur la jante d'une roue. Abréviation de « pneumatique ».|
PNEUMONIE|Infection des poumons, causée par un virus ou une bactérie, qui provoque fièvre, toux et difficultés à respirer.|
POE|Edgar Allan Poe (1809-1849), écrivain américain, maître du récit fantastique et policier : Le Corbeau, La Chute de la maison Usher.|
POÊLE|Ustensile plat à long manche pour faire frire ou griller (la poêle, féminin). Aussi : appareil de chauffage (le poêle, masculin).|
POÈME|Texte en vers ou en prose poétique, souvent rimé, qui joue avec les sons et les images.|
POÈTE|Personne qui écrit des poèmes. Hugo, Verlaine et Baudelaire en sont.|
POIDS LOURD|Camion de grande taille, de plus de 3,5 tonnes. Aussi : catégorie de boxeurs.|
POIGNÉE|Partie d'un objet qu'on saisit avec la main, pour le tenir ou l'ouvrir. Aussi : quantité qu'on peut tenir dans la main, ou petit nombre.|
POINT|Marque minuscule sans dimension, en géométrie. Aussi : signe de ponctuation à la fin d'une phrase, ou score au jeu.|
POIRE|Fruit du poirier, en forme de cloche, à chair fondante et juteuse.|
POIREAU|Légume à longue tige blanche et feuilles vertes plates, au goût doux d'oignon, utilisé pour les soupes et les quiches.|
POISSON|Animal vertébré qui vit dans l'eau, respire par des branchies et nage grâce à ses nageoires. Aussi : signe du zodiaque.|
POITIERS|Ville de la Vienne, où Charles Martel arrêta les armées musulmanes en 732 ; siège du Futuroscope à proximité.|
POIVRE|Épice piquante tirée des baies du poivrier, qu'on moud sur les plats. Il peut faire éternuer.|
POIVRON|Gros légume creux vert, jaune ou rouge, au goût doux ou légèrement piquant, qu'on mange cru ou cuit.|
POKER|Jeu de cartes où l'on mise de l'argent, qui repose sur la chance, la probabilité et le bluff.|
POLAIRE|Qui concerne les pôles de la Terre. L'étoile Polaire indique le nord dans le ciel de l'hémisphère nord.|
POLDER|Terre gagnée sur la mer ou sur un lac, protégée par des digues et asséchée. Typique des Pays-Bas.|
POLICIER|Agent chargé de faire respecter la loi, d'assurer la sécurité et d'arrêter les criminels.|
POLKA|Danse vive à deux temps, née en Bohême (actuelle République tchèque) au XIXe siècle.|
POLOGNE|Pays d'Europe de l'Est, à l'est de l'Allemagne. Sa capitale est Varsovie.|
POLYGONE|En 3D, petite surface plate, souvent un triangle, dont l'assemblage forme un objet. Plus il y en a, plus le modèle est détaillé (et lourd à afficher).|Ce personnage est fait de 30 000 polygones.
POLYMÈRE|Très grande molécule formée par la répétition d'un même petit motif. Les plastiques, le caoutchouc et l'ADN en sont.|
POMMADE|Préparation grasse et épaisse qu'on applique sur la peau pour la soigner. « Passer de la pommade » : flatter.|
POMME|Fruit rond du pommier, vert, jaune ou rouge, croquant et sucré. Aussi : forme de sa tarte.|
POMPIER|Professionnel ou bénévole qui éteint les incendies et porte secours aux personnes. Le mot vient de la pompe à eau.|
PONCTUATION|Ensemble des signes qui organisent un texte : point, virgule, point-virgule, points d'exclamation.|
PONT|Ouvrage qui enjambe un cours d'eau, une route ou une voie ferrée pour permettre le passage. Aussi : jour de congé entre deux fériés.|
PONTIFE|Prêtre de haut rang. Le « souverain pontife » est le pape. Dans la Rome antique, prêtre du collège religieux.|
PONTON|Plateforme flottante ou jetée de bois où accostent les bateaux. Autrefois, vieux navire servant de prison.|
PORT|Endroit de la côte ou d'un fleuve où s'abritent les bateaux. Aussi : fait de porter quelque chose (port du casque), ou prix d'envoi.|
PORTE-AVIONS|Grand navire de guerre dont le pont sert de piste de décollage et d'atterrissage pour les avions de combat.|
PORTE-PAROLE|Personne qui s'exprime au nom d'un groupe, d'un gouvernement ou d'un parti.|
PORTE|Panneau mobile qui ferme une ouverture : de maison, de pièce ou de voiture.|
PORTRAIT|Représentation d'une personne, par la peinture, la photo ou les mots. La Joconde en est un célèbre.|
PORTUGAL|Pays du sud-ouest de l'Europe, à l'ouest de l'Espagne. Capitale : Lisbonne.|
POSTFACE|Texte placé à la fin d'un livre, pour en donner un éclairage. L'inverse de la préface.|
POTAGE|Soupe épaisse de légumes mixés ou non. Léger ou consistant, il se mange chaud.|
POTAGER|Jardin où l'on cultive des légumes, des herbes aromatiques et parfois des petits fruits pour la cuisine.|
POTASSIUM|Métal très réactif de numéro 19, essentiel au fonctionnement du corps. Les bananes en contiennent.|
POTERNE|Petite porte dérobée dans le rempart d'un château, utilisée pour sortir discrètement.|
POTION|Boisson aux pouvoirs magiques ou médicinaux. Dans Astérix, celle de Panoramix donne une force surhumaine.|
POTIRON|Grosse courge orange d'automne, dont on fait des soupes et des veloutés. La citrouille de Halloween en est proche.|
POUBELLE|Récipient où l'on jette les déchets. Du nom d'Eugène Poubelle, préfet de Paris qui l'a imposée en 1884.|
POULAIN|Jeune cheval de moins de trois ans. Au figuré : jeune protégé qu'on soutient.|
POULE|Oiseau de basse-cour, femelle du coq, qui pond des œufs. Son petit est le poussin.|
POULET|Oiseau de basse-cour élevé pour sa chair et ses œufs. Aussi, familièrement, policier.|
POULIE|Roue à gorge sur laquelle passe une corde, pour soulever une charge avec moins d'effort.|
POULPE|Mollusque marin à huit bras, du type de la pieuvre. Il se mange grillé ou en salade.|
POUMON|Organe de la respiration : chacun des deux poumons fait entrer l'oxygène dans le sang et en sort le dioxyde de carbone.|
POUPÉE|Jouet qui représente une petite figure humaine, qu'on habille et dont on s'occupe.|
POURPOINT|Vêtement ajusté d'homme qui couvrait le torse, porté du Moyen Âge au XVIIe siècle.|
POUSSIN|Petit de la poule, qui sort de l'œuf couvert de duvet jaune. Aussi : jeune sportif de 6 à 9 ans.|
PRADO|Grand musée d'art de Madrid, qui expose notamment Velázquez et Goya.|
PRAGUE|Capitale de la Tchéquie, ville aux cent clochers sur la Moldau, avec son pont Charles et son horloge astronomique.|
PRAIRIE|Étendue de terrain couverte d'herbe, où l'on fait pâturer le bétail ou faucher le foin.|
PRALINE|Amande ou noisette enrobée de sucre caramélisé. À Lyon, une praline est rose. Belgique : bonbon au chocolat.|
PRÉCAIRE|Dont la durée ou la solidité n'est pas assurée : un emploi précaire, une situation fragile.|
PRÉCIPICE|Gouffre à pic, très profond. Au figuré : situation dangereuse, à la veille d'une chute.|
PRÉFACE|Texte qui présente un livre, placé au début, écrit par l'auteur ou une autre personne.|
PRÉFET|Représentant de l'État dans un département ou une région. Dans la Rome antique, haut fonctionnaire.|
PRÉFIXE|Élément placé devant un radical pour former un nouveau mot : dans « défaire », « dé- » est un préfixe.|
PRÉJUGÉ|Opinion toute faite adoptée sans examen, souvent négative, sur une personne ou un groupe.|
PRÉLUDE|Pièce musicale d'introduction, ou ce qui annonce autre chose. Bach et Chopin en ont composé de célèbres.|
PREMIER-NÉ|Premier enfant d'un couple, l'aîné.|
PREMIER|Se dit d'un nombre entier divisible seulement par 1 et par lui-même : 2, 3, 5, 7, 11, 13… Aussi : qui vient en tête.|
PRESSION|Force exercée sur une surface (en pascals). La pression atmosphérique est celle de l'air. Aussi : contrainte, stress.|
PRÉVERT|Jacques Prévert (1900-1977), poète et scénariste français, auteur du recueil Paroles et de poèmes simples et populaires, comme « Les Feuilles mortes ».|
PRIMEVÈRE|Fleur qui annonce le printemps, jaune pâle ou colorée. Son nom veut dire « première du printemps ».|
PRINCE|Fils d'un roi ou membre d'une famille royale. Aussi : souverain d'un petit État, comme Monaco.|
PRINTEMPS|Saison de l'année qui suit l'hiver, de mars à juin : les bourgeons éclosent et les jours rallongent.|
PRISE|Dispositif mural où l'on branche la fiche d'un appareil électrique. Aussi : action de saisir, ou de capturer.|
PRISME|Bloc de verre transparent qui décompose la lumière blanche en arc-en-ciel. En géométrie : solide à deux bases identiques.|
PRISON|Lieu où l'on enferme les personnes condamnées par la justice ou en attente de jugement.|
PRISONNIER|Personne qui est enfermée en prison, ou privée de liberté (prisonnier de guerre).|
PRIX|Somme à payer pour acheter quelque chose. Aussi : récompense (prix Nobel).|
PROBABILITÉ|Mesure de la chance qu'un événement se produise, entre 0 (impossible) et 1 (certain).|Au dé, la probabilité d'obtenir un 6 est de 1 sur 6.
PROBITÉ|Honnêteté scrupuleuse, respect rigoureux de la justice et de ses devoirs.|
PROCÈS|Débat devant un tribunal qui oppose deux parties, pour trancher un litige ou juger un accusé. Aussi : accusation (faire le procès de quelqu'un).|
PROCESSEUR|Puce qui exécute les instructions d'un ordinateur : le cerveau de la machine.|
PROCUREUR|Magistrat qui représente l'État et défend l'intérêt de la société dans un procès, en demandant une sanction pour l'accusé.|
PRODIGALITÉ|Fait de dépenser sans compter, avec générosité excessive.|
PROF|Abréviation familière de « professeur » : personne qui enseigne.|
PROFESSEUR|Personne qui enseigne une matière à des élèves ou à des étudiants.|
PROFITEROLE|Petit chou garni de glace à la vanille et nappé de chocolat chaud.|
PROLOGUE|Texte qui ouvre une œuvre (pièce, roman, film) et présente le contexte ou annonce l'histoire. Au figuré : commencement.|
PRONOM|Mot qui remplace un nom ou un groupe nominal : il, elle, celui-ci, le sien.|
PRONOSTIC|Prévision du médecin sur l'évolution et l'issue d'une maladie. Au figuré : prédiction.|
PROPAGANDE|Diffusion organisée d'idées pour influencer l'opinion, souvent par des moyens massifs : affiches, radio, presse.|
PROTÉINE|Molécule essentielle du corps, qui forme les muscles, les cheveux et les enzymes. On en trouve dans la viande, les œufs et les légumineuses.|
PROTHÈSE|Dispositif qui remplace un membre, un organe ou une partie du corps : jambe artificielle, dent, hanche.|
PROTOCOLE|Ensemble de règles qui permettent à deux systèmes de communiquer (par exemple HTTP sur le web). Plus généralement : règles de procédure ou de politesse officielle.|
PROTON|Particule du noyau de l'atome, de charge positive. Le nombre de protons définit l'élément chimique.|
PROTOTYPE|Premier exemplaire d'un objet ou d'une machine, construit pour le tester avant de le fabriquer en série.|
PROTOZOAIRE|Être vivant formé d'une seule cellule, mais avec un vrai noyau : l'amibe ou la paramécie. Certains provoquent des maladies, comme le paludisme.|
PROUE|Partie avant d'un bateau, qui fend les vagues. L'arrière est la poupe.|
PROUST|Marcel Proust (1871-1922), écrivain français, auteur de À la recherche du temps perdu, immense roman sur la mémoire. La madeleine trempée dans le thé y déclenche des souvenirs.|
PROVENCE|Région du sud-est de la France, connue pour ses champs de lavande, ses cigales, son soleil et son accent.|
PRUDENCE|Attitude de celui qui évite les risques et réfléchit avant d'agir.|
PRUNE|Petit fruit rond ou ovale à noyau, violet, jaune ou rouge, qui pousse sur le prunier. Séchée, c'est un pruneau.|
PSEUDO|Nom d'emprunt qu'on choisit sur internet, à la place de son vrai nom. Abrégé de « pseudonyme ».|
PUCE|Insecte minuscule et sauteur qui vit sur les animaux et pique pour se nourrir de leur sang. Aussi : composant électronique (puce électronique).|
PUCERON|Minuscule insecte vert ou noir qui suce la sève des plantes et envahit les rosiers.|
PUDEUR|Retenue qu'on éprouve devant tout ce qui touche à l'intimité du corps ou des sentiments.|
PUISARD|Fosse ou puits creusé pour recevoir et faire s'infiltrer les eaux de pluie ou les eaux usées.|
PULL|Vêtement tricoté chaud à manches, qu'on enfile par la tête. Abrégé de « pull-over ».|
PULSAR|Étoile morte, très dense et qui tourne très vite, dont le faisceau radio balaie l'espace comme un phare : on le reçoit sous forme d'impulsions régulières.|
PUMA|Grand félin d'Amérique au pelage uni, aussi appelé couguar. Marque de sport.|
PUNAISE|Insecte à carapace plate qui répand une odeur nauséabonde. Aussi : petite pointe métallique à large tête pour fixer une affiche.|
PUZZLE|Jeu composé de nombreuses pièces découpées qu'on assemble pour reconstituer une image. Mot anglais.|
PYJAMA|Tenue de nuit composée d'une veste et d'un pantalon. Le mot vient de l'hindi.|
PYRAMIDE|Monument à base carrée et à faces triangulaires, qui servait de tombeau aux pharaons. La plus grande est celle de Khéops, à Gizeh. Aussi : solide géométrique.|
PYRÉNÉES|Chaîne de montagnes entre la France et l'Espagne, qui culmine au pic d'Aneto. Elle abrite l'Andorre.|
PYRITE|Minéral jaune doré brillant, formé de fer et de soufre. On la surnomme « l'or des fous ».|
PYTHAGORE|Mathématicien grec du VIe siècle av. J.-C., à qui l'on attribue le théorème qui relie les côtés d'un triangle rectangle.|
PYTHON|Grand serpent non venimeux qui étouffe ses proies. Aussi : langage de programmation très répandu.|
QUAI|Bord d'un port ou d'un fleuve aménagé pour amarrer les bateaux. Aussi : plateforme où l'on attend le train.|
QUARTZ|Minéral très répandu, dur et transparent ou coloré, composé de silice. Le cristal de roche en est une forme. Dans les montres : cristal qui vibre régulièrement.|
QUASAR|Objet extrêmement lointain et lumineux : le centre d'une jeune galaxie où un trou noir géant avale de la matière en brillant plus que des milliards d'étoiles.|
QUÊTE|Dans un jeu de rôle, mission confiée au joueur par un personnage. Au sens ancien : recherche, comme la quête du Graal.|
QUICHE|Tarte salée lorraine garnie de lardons, d'œufs et de crème fraîche, cuite au four.|
QUIÉTUDE|Tranquillité de l'esprit, calme profond sans souci ni trouble.|
QUITO|Capitale de l'Équateur, à plus de 2 800 m d'altitude dans les Andes, près de l'équateur.|
RABAT|Capitale du Maroc, sur l'Atlantique, à ne pas confondre avec Casablanca ou Marrakech.|
RABELAIS|François Rabelais (vers 1494-1553), écrivain de la Renaissance, auteur de Pantagruel et de Gargantua, histoires de géants pleines d'humour.|
RACINE|Partie d'une plante qui s'enfonce dans le sol pour y puiser l'eau et les sels minéraux. Aussi : origine, ou partie d'un mot.|
RACLETTE|Fromage à pâte demi-ferme qu'on fait fondre et gratiner, et plat où on le mange avec des pommes de terre et de la charcuterie. Spécialité des Alpes.|
RADAR|Appareil qui détecte la position d'objets en envoyant des ondes radio qui reviennent en écho. Aussi : contrôle de vitesse.|
RADE|Grande baie ou bassin ouvert sur la mer, où les navires peuvent mouiller à l'abri. La rade de Brest est célèbre. « Laisser en rade » : abandonner.|
RADIATEUR|Appareil de chauffage qui diffuse la chaleur dans une pièce. Aussi : pièce d'une voiture qui refroidit le moteur.|
RADIATION|Émission d'énergie sous forme d'ondes ou de particules : lumière, rayons X, rayonnement d'un élément radioactif.|
RADIO|Moyen de diffusion de sons par ondes, ou appareil qui les capte. Aussi : abréviation de radiographie (image des os).|
RADIS|Petite racine ronde et rouge, au goût piquant, qu'on mange crue avec du beurre et du sel.|
RADIUM|Métal radioactif de numéro 88, découvert par Pierre et Marie Curie en 1898. Utilisé autrefois en peinture lumineuse et en médecine.|
RAFALE|Brusque coup de vent de courte durée. Aussi : décharge d'armes, ou avion de chasse français.|
RAFFINERIE|Usine qui transforme le pétrole brut en essence, gazole, kérosène et autres produits.|
RAID|Dans un jeu en ligne, mission très difficile faite en grand groupe contre un puissant monstre. Autre sens : attaque militaire éclair.|
RAIE|Poisson plat aux grandes nageoires en forme d'ailes, qui vit sur le fond. Aussi : trait, ligne, ou séparation des cheveux.|
RAISIN|Fruit de la vigne, qui pousse en grappes. On le mange frais ou sec, et on en fait du jus et du vin.|
RAISON|Faculté de penser, de juger et de distinguer le vrai du faux. Aussi : motif d'un acte.|
RANCUNE|Ressentiment durable qu'on garde contre quelqu'un qui nous a offensé, sans pardonner.|
RAPACE|Oiseau de proie aux serres puissantes et au bec crochu : aigle, faucon, hibou. Au figuré : qui cherche à s'enrichir par la force ou la ruse.|
RAPHAËL|Raphaël (1483-1520), peintre et architecte italien de la Renaissance, auteur de L'École d'Athènes.|
RAPPORT|Quotient de deux grandeurs. Aussi : lien entre deux choses, ou compte rendu écrit, ou relation sexuelle.|
RAQUETTE|Instrument fait d'un cadre à cordes tendues et d'un manche pour frapper la balle au tennis, au badminton. Aussi : chaussure pour marcher sur la neige.|
RASOIR|Instrument à lame qui sert à raser les poils, la barbe. Existe en version manuelle ou électrique.|
RAT|Gros rongeur à longue queue nue, qui vit dans les égouts, les greniers et les ports. Les rats d'élevage sont des animaux de compagnie.|
RÂTEAU|Outil de jardin à longues dents pour ramasser feuilles et cailloux ou niveler la terre.|
RAVIOLI|Petit carré de pâte farcie (viande, fromage, légumes), originaire d'Italie, cuit à l'eau ou au four.|
RAYON|Segment du centre d'un cercle à un de ses points, moitié du diamètre. Aussi : trait de lumière, ou étagère d'un magasin.|
RAZ-DE-MARÉE|Vague gigantesque provoquée par un séisme sous la mer. On dit aussi tsunami. Au figuré : bouleversement soudain.|
RÉACTEUR|Moteur à réaction d'un avion, ou cœur d'une centrale nucléaire où se produisent les réactions.|
RÉACTION|Transformation chimique de substances, ou réponse à un événement. Aussi : propulsion d'un avion à réaction.|
RÉALISATEUR|Personne qui dirige la création d'un film : acteurs, caméra, mise en scène. Steven Spielberg et Agnès Varda en sont.|
RÉBELLE|Personne qui se révolte contre l'autorité, ou qui refuse de se soumettre. Aussi : indocile.|
RÉCESSION|Recul de l'activité économique, marqué par une baisse de la production pendant au moins deux trimestres.|
RECETTE|Liste des ingrédients et étapes pour préparer un plat. Aussi : somme d'argent encaissée.|
RÉCIF|Rocher ou barrière de corail situé juste sous la surface de la mer, dangereux pour les bateaux.|
RÉCRÉATION|Pause dans la cour de l'école, entre deux cours. Aussi : divertissement.|
RECTANGLE|Quadrilatère à quatre angles droits et dont les côtés opposés sont égaux. Un carré en est un cas particulier.|
RÉÉDUCATION|Ensemble de soins et d'exercices pour retrouver l'usage d'un membre ou d'une fonction après un accident ou une maladie.|
RÉFORME|Changement profond d'une institution pour l'améliorer. Avec une majuscule : mouvement religieux du XVIe siècle qui a donné le protestantisme.|
RÉFRACTION|Changement de direction d'un rayon de lumière quand il passe d'un milieu à un autre, comme de l'air à l'eau. C'est pourquoi une paille semble brisée dans un verre.|
RÉGENT|Personne qui gouverne un État à la place d'un roi trop jeune ou empêché.|
RÉGIME|Forme de gouvernement d'un pays (monarchie, république). Aussi : alimentation suivie pour maigrir, ou grappe de bananes.|
RÉGIMENT|Unité de l'armée composée de plusieurs bataillons, commandée par un colonel. Au figuré : grand nombre de personnes.|
RÈGLE|Consigne qu'il faut respecter dans un jeu ou en société. Aussi : instrument droit gradué pour tracer des lignes, ou menstruation (au pluriel).|
REIMS|Ville de Champagne, où les rois de France étaient sacrés, dans la cathédrale Notre-Dame. Capitale du champagne.|
REINE|Épouse du roi, ou femme qui gouverne seule un royaume. Aux échecs, pièce la plus puissante.|
RELIQUE|Objet ou reste conservé et vénéré parce qu'il appartient à un saint ou au Christ. Au figuré : souvenir précieux.|
REMBRANDT|Peintre néerlandais du XVIIe siècle (1606-1669), maître de la lumière et des portraits, auteur de La Ronde de nuit.|
REMÈDE|Moyen de guérir ou de soulager un mal : médicament, traitement. Au figuré : solution à un problème.|
REMPART|Mur épais qui entoure une ville ou un château pour la défendre. Au figuré : ce qui protège.|
REMUE-MÉNAGE|Agitation bruyante et désordonnée, grand dérangement.|
RENAISSANCE|Grand mouvement artistique et intellectuel des XVe-XVIe siècles, né en Italie, qui redécouvre l'Antiquité. Léonard de Vinci et Michel-Ange en sont des figures.|
RENARD|Petit canidé sauvage à fourrure rousse et à queue touffue, réputé rusé. Il est le héros du Roman de Renart.|
RENDEZ-VOUS|Rencontre convenue à l'avance entre deux ou plusieurs personnes, à une heure et un lieu précis.|
RENNE|Cervidé du Grand Nord, dont les deux sexes portent des bois. Dans la tradition, il tire le traîneau du Père Noël.|
RENNES|Capitale de la Bretagne, en Ille-et-Vilaine.|
RENOIR|Pierre-Auguste Renoir (1841-1919), peintre impressionniste français, auteur du Bal du moulin de la Galette et des Canotiers.|
RENONCULE|Plante à fleurs jaunes ou colorées, comme le bouton d'or.|
RÉPLIQUE|Ce qu'un personnage dit en réponse à un autre au théâtre. Aussi : reproduction exacte d'une œuvre, ou réponse vive.|
RÉPONSE|Ce qu'on dit ou fait quand on est questionné. Aussi : solution d'un problème.|
REPOS|Arrêt d'activité pour récupérer de la fatigue. Aussi : calme, tranquillité.|
RÉPUBLICAIN|Partisan de la république. Aussi : se dit de ce qui concerne la république, ou d'un parti politique.|
RÉPUBLIQUE|Régime politique où le pouvoir n'est pas héréditaire : les dirigeants sont choisis, souvent par élection. La France en est une.|
REQUIEM|Messe pour les morts, ou œuvre musicale qui l'accompagne. Celui de Mozart est célèbre. Le mot vient du latin « repos ».|
REQUIN|Grand poisson marin à squelette de cartilage, aux dents tranchantes. Peu sont dangereux pour l'homme.|
RÉSEAU|Ensemble de machines, de lignes ou de personnes reliées entre elles : réseau informatique, routier, social.|
RÉSERVOIR|Cuve qui contient un liquide ou un gaz (réservoir d'essence, d'eau). Aussi : réserve naturelle.|
RÉSIGNATION|Acceptation d'une chose pénible sans se révolter, parce qu'on ne peut rien faire.|
RÉSISTANCE|Capacité à tenir bon face à une force. En électricité : opposition d'un matériau au passage du courant (mesurée en ohms). Aussi : mouvement qui s'oppose à un occupant.|
RÉSISTANT|Personne qui a combattu l'occupant allemand en France pendant la Seconde Guerre mondiale, de 1940 à 1944. Aussi : qui résiste.|
RESPAWN|Dans un jeu vidéo, réapparition d'un joueur ou d'un monstre après sa mort.|
RESSORT|Pièce élastique en spirale qui reprend sa forme après avoir été comprimée ou étirée. Au figuré : énergie intérieure.|
RETABLE|Panneau sculpté ou peint dressé derrière l'autel d'une église.|
RÉTICENCE|Hésitation à dire ou à accepter quelque chose, manière de ne pas tout dire.|
RÉTINE|Membrane au fond de l'œil qui capte la lumière et envoie les images au cerveau par le nerf optique.|
RETRAIT|Action de retirer : prendre de l'argent à un distributeur, se retirer d'un lieu, recul d'une mer.|
RÉUNION|Île française de l'océan Indien, à l'est de Madagascar, avec un volcan actif, le Piton de la Fournaise. Département d'outre-mer. Aussi : fait de rassembler.|
RÊVE|Suite d'images et d'impressions qu'on vit pendant le sommeil. Aussi : désir, aspiration.|
RÉVERBÈRE|Lampadaire qui éclaire les rues. Le mot signifie aussi « qui réfléchit la lumière ».|
RÉVOLUTION|Changement brusque et profond, souvent par la force. La Révolution française commence en 1789. Aussi : tour complet d'un astre autour d'un autre.|
REYKJAVIK|Capitale de l'Islande, la capitale la plus septentrionale du monde.|
RHÉTORIQUE|Art de bien parler et de convaincre. Au sens péjoratif : beau discours creux.|
RHIN|Grand fleuve d'Europe, qui naît en Suisse et traverse l'Allemagne, formant la frontière avec la France en Alsace, avant la mer du Nord.|
RHINOCÉROS|Gros mammifère d'Afrique ou d'Asie à peau épaisse, qui porte une ou deux cornes sur le nez. Menacé par le braconnage.|
RHÔNE|Fleuve qui naît en Suisse (Valais), traverse Lyon et se jette dans la Méditerranée.|
RHUBARBE|Plante dont on mange les longues tiges rouges, très acides, cuites en compote ou en tarte.|
RHUME|Infection virale bénigne du nez et de la gorge, avec éternuements, nez qui coule et toux, qui guérit seule en quelques jours.|
RICHELIEU|Cardinal de Richelieu (1585-1642), principal ministre de Louis XIII. Il renforça le pouvoir royal et fonda l'Académie française.|
RIDEAU|Pièce de tissu suspendue devant une fenêtre, pour masquer la vue ou la lumière. Au théâtre, il se lève et se baisse.|
RIDEAUX|Pièces de tissu suspendues devant une fenêtre pour cacher ou filtrer la lumière. Pluriel de rideau.|
RIGA|Capitale de la Lettonie, port de la mer Baltique, célèbre pour ses bâtiments Art nouveau.|
RIMBAUD|Arthur Rimbaud (1854-1891), poète français précoce, auteur du Bateau ivre. Il cesse d'écrire vers 20 ans, puis voyage et commerce en Afrique.|
RIME|Répétition du même son à la fin de deux vers. Au figuré : « sans rime ni raison » : sans sens.|
RIRE|Exprimer sa gaieté par des sons et des mouvements du visage. Aussi : nom, le fait de rire.|
RISQUE|Possibilité qu'un événement dommageable se produise. « Prendre un risque » : s'exposer volontairement à un danger.|
RIVAGE|Bande de terre qui borde la mer, un lac ou un fleuve.|
RIVE|Bord d'une rivière, d'un fleuve ou d'un lac, la terre qui touche l'eau. Rive droite et rive gauche s'entendent dans le sens du courant.|
RIZ|Céréale cultivée en Asie dans les rizières, dont on mange les grains cuits. Base de l'alimentation de la moitié de l'humanité.|
ROBE|Vêtement féminin d'une seule pièce, qui couvre le haut du corps et les jambes. Aussi : pelage d'un animal, ou couleur d'un vin.|
ROBESPIERRE|Maximilien de Robespierre (1758-1794), avocat et chef jacobin de la Révolution française. Il dirigea la Terreur avant d'être guillotiné.|
ROBINET|Dispositif qui ouvre ou ferme l'arrivée d'un liquide dans un tuyau : eau, gaz.|
ROBOT|Machine programmée pour effectuer des tâches automatiquement. Le mot vient du tchèque « robota » (travail forcé).|
RODIN|Auguste Rodin (1840-1917), sculpteur français, auteur du Penseur et du Baiser.|
ROGUELIKE|Jeu vidéo où le donjon est recréé au hasard à chaque partie et où mourir oblige à tout recommencer. Le nom vient de Rogue, un jeu de 1980.|Chaque run de ce roguelike est différent, et on perd tout en cas de mort.
ROI|Homme qui dirige un royaume à vie, par héritage. Aux échecs, pièce principale qu'il faut protéger. Aussi : carte (le roi de cœur).|
ROITELET|Plus petit oiseau d'Europe : il ne pèse que quelques grammes et porte une petite crête jaune.|
ROMAN|Long récit en prose qui raconte une histoire inventée. Aussi : style architectural du Moyen Âge, aux voûtes en demi-cercle (l'art roman).|
ROMANCIER|Auteur de romans, de longs récits en prose.|
ROMANESQUE|Qui ressemble à un roman : plein d'aventures, de rebondissements, de sentiments exagérés.|
ROMARIN|Plante aromatique du Midi, à feuilles étroites et parfumées, qui assaisonne viandes et légumes grillés.|
RONDELLE|Petit disque mince de métal, de légume ou de saucisson, ou rondelle de hockey. Aussi : pièce plate placée sous un écrou.|
RONDO|Forme musicale où le même refrain revient plusieurs fois, entre des couplets différents.|
ROSACE|Grand vitrail circulaire d'une cathédrale, en forme de rose. Aussi : motif décoratif circulaire.|
ROSE|Fleur parfumée du rosier, à épines sur la tige. Aussi : couleur entre le rouge et le blanc.|
ROSEAU|Plante de marais à tige haute, creuse et souple, qui plie sous le vent sans se rompre, comme dans la fable de La Fontaine.|
ROSÉE|Fines gouttelettes d'eau qui se déposent sur l'herbe et les feuilles au petit matin.|
ROSSIGNOL|Petit oiseau brun célèbre pour son chant mélodieux, surtout la nuit au printemps.|
ROTATION|Mouvement d'un corps qui tourne autour d'un axe. La Terre fait un tour sur elle-même en 24 heures.|
RÔTI|Morceau de viande cuit au four ou à la broche. Le rôti du dimanche est une tradition. Aussi : cuit de cette façon.|
ROTULE|Petit os plat et arrondi à l'avant du genou. Aussi : pièce d'articulation mécanique.|
ROUE|Disque qui tourne autour d'un axe, pour faire avancer un véhicule. Inventée il y a plus de 5 000 ans.|
ROUEN|Ville de Normandie sur la Seine, dite « aux cent clochers », où Jeanne d'Arc fut brûlée en 1431. Célèbre pour sa cathédrale peinte par Monet.|
ROUGE|Couleur du sang, de la tomate mûre et du feu tricolore qui impose l'arrêt.|
ROUGET|Poisson de mer à la peau rouge et à la chair fine, qui cherche sa nourriture dans le sable avec ses barbillons.|
ROULEMENT|Pièce mécanique à billes ou rouleaux qui permet à un axe de tourner avec peu de frottement. Aussi : alternance entre des personnes.|
ROUMANIE|Pays d'Europe de l'Est, aux Carpates et à la Transylvanie du comte Dracula. Capitale : Bucarest.|
ROUTE|Voie aménagée pour les véhicules, qui relie des lieux. Aussi : itinéraire, direction.|
RUBENS|Pierre Paul Rubens (1577-1640), peintre flamand du baroque, connu pour ses scènes mythologiques et ses femmes aux formes généreuses.|
RUBIDIUM|Métal mou, très réactif (numéro 37, symbole Rb), qui s'enflamme au contact de l'eau. Utilisé dans certaines horloges atomiques.|
RUBIS|Pierre précieuse d'un rouge profond, l'une des plus chères. Aussi : pierre dure qui sert de palier dans une montre.|
RUE|Voie bordée de maisons dans une ville ou un village.|
RUGBY|Sport d'équipe à ballon ovale, qui se joue à la main et au pied, avec des essais, des transformations et des mêlées. Né en Angleterre, en 1823, à Rugby.|
RUISSEAU|Petit cours d'eau peu profond, qui alimente les rivières.|
RUSSIE|Plus grand pays du monde, à cheval sur l'Europe et l'Asie. Capitale : Moscou.|
RYTHME|Façon dont les sons, les mouvements ou les événements se répartissent dans le temps : le battement régulier d'un morceau, d'un cœur…|
SABLE|Matière faite de petits grains de roche ou de coquillage. On en trouve sur les plages et dans les déserts.|
SAC À DOS|Sac qui se porte sur les deux épaules, pour les randonnées ou l'école.|
SAC|Contenant souple en tissu, en papier ou en plastique, avec ou sans anses, pour transporter ou ranger des choses.|
SACOCHE|Sac à bandoulière, de cuir ou de toile, qui sert à porter des documents ou des outils.|
SAFRAN|Épice dorée tirée de la fleur du crocus, la plus chère du monde, qui colore la paëlla et la bouillabaisse.|
SAGACITÉ|Finesse d'esprit qui permet de comprendre ou de deviner vite.|
SAGESSE|Qualité de celui qui juge bien, agit avec prudence et mesure, grâce à l'expérience.|
SAHARA|Plus grand désert chaud du monde, qui couvre une grande partie du nord de l'Afrique.|
SAINT-ESPRIT|Dans la religion chrétienne, troisième personne de la Trinité, avec le Père et le Fils.|
SALADE|Plante verte à feuilles tendres qu'on mange crue. Aussi : plat froid de légumes assaisonnés.|
SALAIRE|Somme d'argent qu'un employé reçoit en échange de son travail, souvent chaque mois.|
SALAMANDRE|Amphibien noir tacheté de jaune, qui vit dans les forêts humides. Elle sécrète un liquide irritant.|
SALINITÉ|Teneur en sel de l'eau. Celle de l'océan est en moyenne de 35 grammes par litre.|
SALLE DE BAIN|Pièce de la maison où l'on fait sa toilette, avec baignoire ou douche et lavabo.|
SALON|Pièce où l'on reçoit les invités et où l'on se détend. Aussi : exposition (salon du livre) ou lieu de coiffure.|
SAND|George Sand (1804-1876), romancière française qui prit un pseudonyme masculin. Elle fut la compagne de Chopin et de Musset.|
SANDALE|Chaussure légère, ouverte, tenue par des lanières, portée en été.|
SANDBOX|Type de jeu vidéo « bac à sable », où le joueur est libre d'explorer et de construire, sans objectif imposé. Minecraft en est un. En informatique : environnement isolé pour tester du code.|
SANDWICH|Garniture glissée entre deux tranches de pain ou dans une baguette. Le nom vient du comte de Sandwich.|
SANG|Liquide rouge qui circule dans les vaisseaux et transporte l'oxygène et les nutriments dans tout le corps.|
SANGLIER|Cochon sauvage à poils durs et à défenses, qui vit dans les forêts. Il fouille la terre avec son groin. Obélix en mange.|
SANS FIL|Qui fonctionne sans câble, par ondes radio : un casque sans fil, le Wi-Fi.|
SANS-ABRI|Personne qui n'a pas de logement et dort dehors ou dans des centres d'hébergement.|
SANS-GÊNE|Manière d'agir sans se soucier de gêner les autres. Se dit d'une personne qui ne se gêne pas.|
SANTÉ|État d'un corps et d'un esprit qui fonctionnent bien. On dit « à votre santé » en trinquant.|
SANTIAGO|Capitale du Chili, au pied des Andes. Aussi nom de plusieurs autres villes.|
SAPHIR|Pierre précieuse bleue, très dure, variété de corindon. Aussi : pointe de lecture d'un tourne-disque.|
SAPIN|Conifère à aiguilles, qu'on décore à Noël. Son bois sert à fabriquer des meubles.|
SARCASME|Raillerie amère et cruelle, moquerie blessante.|
SARCOPHAGE|Cercueil de pierre, de marbre ou de métal, souvent orné, qu'on utilisait dans l'Antiquité, notamment en Égypte.|
SARDAIGNE|Grande île italienne de la Méditerranée, juste au sud de la Corse, dont elle est séparée par les bouches de Bonifacio.|
SARDINE|Petit poisson de mer argenté, qu'on mange grillé ou en conserve dans une boîte d'huile.|
SARTRE|Jean-Paul Sartre (1905-1980), philosophe et écrivain français, auteur de La Nausée et figure de l'existentialisme. Il refusa le prix Nobel en 1964.|
SATELLITE|Corps qui tourne autour d'une planète. La Lune est le satellite naturel de la Terre. Il existe aussi des satellites artificiels (météo, GPS).|
SATIRE|Œuvre qui se moque des vices et des ridicules d'une époque ou d'une personne, avec ironie. Les Fables de La Fontaine contiennent des satires.|
SATURNE|Sixième planète du système solaire, entourée d'anneaux de glace et de roche. C'est la deuxième plus grosse planète. Dieu romain de l'agriculture.|
SAUCISSE|Boyau rempli de viande hachée assaisonnée, qu'on fait cuire. Exemple : la saucisse de Strasbourg, de Toulouse.|
SAUCISSON|Charcuterie de porc, grosse saucisse sèche ou cuite, qu'on mange en rondelles. Aussi : paquet ficelé.|
SAULE|Arbre qui pousse au bord de l'eau, aux branches souples. Le saule pleureur a ses rameaux retombants.|
SAUMON|Grand poisson à chair rose qui naît en rivière, vit en mer et remonte pondre là où il est né. Fumé, il garnit les blinis.|
SAUT|Action de s'élever dans les airs avec un élan, en prenant appui sur le sol. Existe en athlétisme (en longueur, en hauteur).|
SAUTE-MOUTON|Jeu d'enfants où l'on saute par-dessus un camarade accroupi.|
SAUTERELLE|Insecte à longues pattes arrière qui bondit et dont le mâle fait un bruit de crécelle. Aussi proche du criquet.|
SAVANE|Grande plaine herbeuse des régions tropicales, avec quelques arbres isolés, où vivent lions, girafes et éléphants.|
SAVANT|Personne qui a des connaissances scientifiques étendues. Aussi : qui est instruit et érudit.|
SAVOIR-FAIRE|Habileté pratique acquise avec l'expérience, compétence dans un métier ou dans une situation.|
SAVOIR-VIVRE|Connaissance et respect des règles de politesse et de bonne conduite en société.|
SAVOIR|Ensemble de connaissances acquises. Aussi : verbe : connaître un fait, être capable de faire quelque chose.|
SAVON|Produit qui mousse et nettoie le corps ou le linge, fabriqué à partir de graisses et de soude. Le savon de Marseille est célèbre.|
SAXOPHONE|Instrument à vent en cuivre muni d'une anche, inventé par Adolphe Sax, très utilisé en jazz.|
SCARABÉE|Coléoptère à carapace dure et brillante. Chez les Égyptiens, le scarabée sacré représentait la renaissance.|
SCÉNARIO|Texte qui décrit l'histoire d'un film, ses dialogues et ses scènes. Aussi : suite d'événements possibles.|
SCÉNARISTE|Personne qui écrit des scénarios de films, de séries ou de jeux vidéo.|
SCÈNE|Partie du théâtre où jouent les acteurs. Aussi : épisode d'une pièce ou d'un film, ou dispute (faire une scène).|
SCEPTIQUE|Qui doute de tout ou de ce qu'on lui affirme, et demande des preuves. Les sceptiques sont une école de philosophie grecque.|
SCEPTRE|Bâton orné que tient un souverain comme symbole de son pouvoir, avec la couronne.|
SCHISTE|Roche qui se divise en feuillets, comme l'ardoise. On l'exploite pour toitures ; il contient parfois du gaz.|
SCIE|Outil à lame dentée pour couper le bois, le métal ou la pierre. Aussi : chanson répétée à l'excès.|
SCOLIOSE|Déviation de la colonne vertébrale, qui se courbe sur le côté et se tord légèrement. Elle apparaît souvent à l'adolescence.|
SCOOTER|Deux-roues à moteur avec un plancher pour poser les pieds et un petit carénage, pratique en ville.|
SCORE|Total de points obtenus dans un jeu ou un match. Mot anglais devenu courant.|
SCORPION|Petit animal à huit pattes, à grosses pinces et à queue terminée par un dard venimeux. Il vit dans les régions chaudes. Aussi : signe du zodiaque.|
SCRIPTORIUM|Atelier d'un monastère où les moines copiaient les manuscrits à la main.|
SCRUPULE|Hésitation devant une action qui pourrait être mauvaise : un doute moral. Aussi : souci d'exactitude.|
SCULPTEUR|Artiste qui crée des œuvres en volume, en taillant la pierre, le marbre ou le bois, ou en modelant l'argile.|
SCULPTURE|Art de tailler, modeler ou assembler des matières pour créer des œuvres en volume. Aussi : l'œuvre elle-même.|
SEAU|Récipient cylindrique à anse, pour transporter de l'eau ou des matériaux. Les enfants en ont un à la plage.|
SECRET|Information qu'on garde cachée et qu'on ne révèle pas. Aussi : qui est caché, tenu à l'écart.|
SÉDIMENT|Dépôt de particules (sable, boue, débris) laissé par l'eau, le vent ou la glace, qui forme peu à peu des roches.|
SEICHE|Mollusque marin proche de la pieuvre et du calmar, doté d'un os intérieur (l'os de seiche) et qui lâche de l'encre.|
SEIGNEUR|Au Moyen Âge, maître d'un fief qui possède terres et châteaux, et que servent des vassaux et des paysans. Aussi : Dieu, dans la religion.|
SEINE|Fleuve du nord de la France, qui traverse Paris et se jette dans la Manche près du Havre.|
SÉISME|Tremblement de terre : secousse brutale du sol, provoquée par le mouvement des plaques tectoniques.|
SEL|Substance blanche qui relève le goût des aliments. On l'extrait de la mer ou de mines. Sa formule chimique est NaCl.|
SEMAINE|Période de sept jours, du lundi au dimanche. La France compte généralement cinq jours ouvrés.|
SEMOULE|Grains de blé dur concassés, utilisés pour faire du couscous ou des desserts.|
SÉNAT|Assemblée parlementaire haute. En France, 348 sénateurs élus au suffrage indirect. À Rome, assemblée des chefs de famille.|
SÉNATEUR|Membre du Sénat. Il est élu pour six ans.|
SÉNÉGAL|Pays d'Afrique de l'Ouest, sur l'Atlantique. Sa capitale est Dakar.|
SÉNESCHAL|Grand officier du roi ou d'un seigneur au Moyen Âge, chargé de la justice et de l'administration d'une région.|
SENS UNIQUE|Rue où l'on ne peut rouler que dans une seule direction. Au figuré : relation à sens unique.|
SENTENCE|Décision rendue par un juge, ou pensée courte qui exprime une vérité morale (maxime).|
SÉOUL|Capitale de la Corée du Sud, immense ville moderne, centre de la K-pop et du jeu vidéo.|
SEQUOIA|Conifère géant de Californie, parmi les plus grands arbres du monde : certains dépassent 100 m.|
SÉRÉNITÉ|Calme profond et paisible, de l'esprit comme du ciel, que rien ne trouble.|
SERF|Paysan du Moyen Âge, attaché à la terre d'un seigneur, qui lui devait travail et redevances. Il n'était pas esclave, mais n'était pas libre de partir.|
SÉRIE|Suite de choses de même nature qui se suivent. Aussi : feuilleton télévisé, ou ensemble de questions.|
SERPENT|Reptile sans pattes, au corps long qui rampe. Certains sont venimeux. Aussi : symbole du diable dans la Bible.|
SERPILLIÈRE|Morceau de tissu épais qu'on passe sur le sol pour le laver.|
SERRURE|Mécanisme fixé à une porte ou à un coffre, qu'on ouvre avec une clé.|
SERRURIER|Artisan qui fabrique, pose et répare les serrures et les clés.|
SÉRUM|Partie liquide du sang. Aussi : solution injectée en perfusion, ou produit de soin pour la peau. Un « sérum antivenimeux » soigne les morsures.|
SERVEUR|Personne qui sert les clients au restaurant ou au café. Aussi : ordinateur central qui fournit des services par le réseau.|
SERVIETTE|Linge pour s'essuyer les mains, le corps ou la bouche à table. Aussi : sac à documents.|
SÉSAME|Plante dont les petites graines servent à l'alimentation et donnent une huile. « Ouvre-toi, Sésame » : formule des Mille et Une Nuits.|
SEXTANT|Instrument de navigation qui mesure l'angle entre un astre et l'horizon, pour calculer sa latitude en mer. Son nom vient du sixième de cercle.|
SHADER|Petit programme exécuté par la carte graphique qui calcule l'allure de chaque point d'une image 3D : couleur, lumière, reflets, ombres.|Ce shader donne un aspect dessiné à la lumière du soleil.
SHAKESPEARE|William Shakespeare (1564-1616), dramaturge anglais, auteur de Hamlet, Roméo et Juliette, Macbeth. Le plus célèbre auteur de théâtre au monde.|
SHAMPOOING|Produit liquide qui lave les cheveux et le cuir chevelu. Le mot vient de l'hindi.|
SIBÉRIE|Vaste région du nord-est de la Russie, très froide, aux immenses forêts. Les prisonniers y étaient exilés.|
SICILE|Plus grande île de la Méditerranée, au sud de l'Italie, avec le volcan Etna. Sa capitale est Palerme.|
SIÈGE|Encerclement d'une ville ou d'une forteresse par une armée pour la prendre. Aussi : meuble pour s'asseoir, ou lieu central d'une entreprise.|
SIFFLET|Petit instrument qui produit un son aigu quand on y souffle. L'arbitre l'utilise pour arrêter le jeu.|
SILENCE|Absence de bruit ou de paroles. « Le silence est d'or ».|
SILEX|Roche très dure, qui donne des étincelles quand on la frappe. Les hommes préhistoriques en faisaient des outils et des armes.|
SILICIUM|Élément chimique de numéro 14, très abondant dans le sable, utilisé pour fabriquer les puces électroniques.|
SILLAGE|Trace laissée à la surface de l'eau par un bateau qui avance. Au figuré : trace derrière quelqu'un.|
SINGE|Mammifère proche de l'homme, aux mains agiles, qui vit souvent dans les arbres : chimpanzé, macaque, babouin.|
SINUS|En trigonométrie, rapport entre le côté opposé à un angle et l'hypoténuse. Aussi : cavités de l'os, autour du nez.|
SIROCCO|Vent chaud et sec venu du Sahara, qui souffle sur la Méditerranée et peut charger l'air de sable rouge.|
SITE|Ensemble de pages web liées entre elles, accessibles à une adresse. Aussi : lieu géographique, comme un site historique.|
SITTELLE|Petit oiseau qui grimpe et descend le long des troncs, la tête en bas.|
SKI|Planche longue et étroite qu'on fixe aux pieds pour glisser sur la neige. Aussi : sport qui consiste à glisser sur la neige.|
SKIN|Dans un jeu vidéo, apparence d'un personnage ou d'une arme, qui change l'aspect sans changer les capacités.|
SMARAGDE|Ancien nom de l'émeraude, issu du grec.|
SOBRIÉTÉ|Retenue dans le boire et le manger, ou simplicité de style qui évite les excès.|
SOCIALISME|Courant de pensée qui veut organiser la société de façon plus égalitaire, en limitant la propriété privée des moyens de production.|
SOCRATE|Philosophe athénien du Ve siècle av. J.-C. Il n'a rien écrit : il posait des questions pour faire réfléchir. Condamné à mort, il but la ciguë.|
SODIUM|Métal mou et très réactif. Combiné au chlore, il donne le sel de cuisine.|
SOEUR|Fille qui a les mêmes parents qu'un autre enfant. Aussi : religieuse.|
SOFIA|Capitale de la Bulgarie, au pied du mont Vitosha.|
SOIR|Fin de la journée, à la tombée de la nuit.|
SOLDAT|Militaire du rang qui sert dans une armée. Soldat inconnu : monument aux morts non identifiés.|
SOLE|Poisson plat apprécié pour sa chair fine, qu'on mange meunière (poêlée avec du beurre).|
SOLEIL|Étoile au centre de notre système solaire, qui nous donne lumière et chaleur. Aussi : fleur de tournesol, ou l'astre du jour.|
SOLFÈGE|Étude de la lecture de la musique : apprendre les notes, les rythmes et les mesures sur une partition.|
SOLIDE|État de la matière qui garde sa forme, comme la pierre ou le bois. Au figuré : robuste.|
SOLITUDE|État de celui qui est seul, par choix ou non. Aussi : lieu isolé, tranquille.|
SOLSTICE|Moment de l'année où le Soleil atteint sa position la plus haute ou la plus basse : le jour le plus long (juin) ou le plus court (décembre) dans l'hémisphère nord.|
SOLVANT|Liquide capable de dissoudre une autre substance, comme l'eau pour le sel, ou l'acétone pour le vernis à ongles.|
SOMME|Fleuve de Picardie. Aussi : département, grande bataille de 1916. Au sens courant, résultat d'une addition, ou quantité d'argent. « En somme » : bref.|
SOMMEIL|État de repos naturel où l'on est inconscient et où le corps récupère. On dort en moyenne huit heures par nuit.|
SON|Vibration de l'air perçue par l'oreille. Aussi : déterminant possessif, ou partie du grain de blé (le son).|
SONATE|Œuvre musicale pour un ou deux instruments, en plusieurs mouvements (en général trois ou quatre) : par exemple, la « Sonate au clair de lune » de Beethoven.|
SONNET|Poème de quatorze vers : deux quatrains puis deux tercets. Ronsard et Baudelaire en ont écrit.|
SOPHISME|Raisonnement faux qui a l'air correct, fait pour tromper.|
SOPHOCLE|Poète tragique athénien du Ve siècle av. J.-C., auteur d'Œdipe roi et d'Antigone.|
SOPRANO|Voix de femme la plus aiguë, ou chanteuse qui l'a. Aussi : jeune garçon à la voix non muée.|
SORBET|Dessert glacé fait de jus de fruits ou de pulpe, d'eau et de sucre, sans lait ni crème.|
SORCIER|Dans les contes, homme qui pratique la magie et jette des sorts. Au figuré : très habile.|
SORTILÈGE|Action magique mauvaise jetée sur quelqu'un : un maléfice. Au figuré : charme irrésistible.|
SOUCI|Fleur orangée du jardin. Aussi : inquiétude, ennui, préoccupation.|
SOUCOUPE|Petite assiette sur laquelle on pose la tasse. Les « soucoupes volantes » désignent des engins extraterrestres imaginaires.|
SOUDURE|Assemblage de deux pièces, de métal le plus souvent, par fusion ou avec un métal d'apport. Aussi : l'endroit assemblé.|
SOUFFLEUR|Au théâtre, personne cachée qui rappelle leur texte aux comédiens quand ils l'oublient. Aussi : certaines baleines qui soufflent de l'eau.|
SOUPE|Plat liquide chaud, fait de légumes, de viande ou de poisson cuits dans de l'eau ou du bouillon.|
SOURCE|Endroit où l'eau sort de terre et donne naissance à un ruisseau ou une rivière. Au figuré : origine d'une information.|
SOURICEAU|Petit de la souris.|
SOURIS|Petit rongeur gris à longue queue, qui grignote. Aussi : petit boîtier relié à l'ordinateur qu'on déplace pour bouger le curseur.|
SOUS-COTÉ|Qui est jugé à une valeur inférieure à sa vraie qualité : ce qu'on n'apprécie pas assez.|
SOUS-ENTENDU|Ce qu'on laisse comprendre sans le dire clairement, une allusion.|
SOUS-MARIN|Navire capable de naviguer sous l'eau. Aussi : ce qui se trouve sous la mer.|
SOUVERAIN|Chef suprême d'un État (roi, reine, empereur). Aussi : très efficace, ou ancienne pièce d'or britannique.|
SPAGHETTI|Pâtes italiennes longues, fines et rondes, qu'on mange avec de la sauce tomate ou bolognaise. Signifie « petites ficelles ».|
SPARTE|Cité de la Grèce antique, célèbre pour son éducation sévère et ses guerriers. « Spartiate » signifie austère.|
SPATH|Ancien mot pour des minéraux qui se divisent facilement en lamelles, comme le spath d'Islande (calcite transparente) et le spath fluor.|
SPATULE|Ustensile plat et souple pour retourner les aliments, étaler ou racler.|
SPECTRE|Étalement de la lumière en couleurs, comme dans l'arc-en-ciel. Aussi : fantôme, ou menace.|
SPEEDRUN|Terminer un jeu vidéo le plus vite possible, parfois en exploitant des bugs. Les plus rapides battent des records mondiaux.|
SPHÈRE|Solide parfaitement rond, dont tous les points sont à égale distance du centre : un ballon, une planète.|
SPHINX|Monstre au corps de lion et à tête humaine. Celui d'Égypte garde les pyramides de Gizeh ; dans la légende grecque, il posait une énigme aux voyageurs et dévorait ceux qui échouaient.|
SPIROU|Groom d'un hôtel et héros de bande dessinée belge, avec son écureuil Spip. Créé en 1938. Aussi : journal de BD.|
SPRINT|Course très rapide sur une courte distance. Aussi : accélération en fin d'épreuve, ou période d'effort intense au travail.|
SQUELETTE|Ensemble des os qui forment la charpente du corps et protègent les organes. Un adulte humain en a 206.|
STADE|Grand terrain entouré de tribunes, où ont lieu des compétitions sportives. Aussi : étape (stade d'une maladie).|
STALACTITE|Pointe de calcaire qui pend du plafond d'une grotte, formée goutte à goutte par l'eau chargée de minéraux. Elle descend, alors que la stalagmite monte.|
STALAGMITE|Pointe de calcaire qui pousse vers le haut depuis le sol d'une grotte, là où tombent les gouttes d'eau du plafond. Souvent en face d'une stalactite.|
STATISTIQUE|Science qui recueille, classe et interprète des données chiffrées pour en tirer des conclusions. Aussi : un chiffre issu d'un tel calcul.|
STATUE|Sculpture qui représente une personne, un animal ou une figure, posée sur un socle.|
STEAK|Tranche de viande de bœuf, grillée ou poêlée. Mot anglais ; steak haché : viande hachée en galette.|
STÈLE|Pierre dressée portant une inscription ou un décor, souvent funéraire ou commémorative.|
STENDHAL|Henri Beyle, dit Stendhal (1783-1842), écrivain français, auteur du Rouge et le Noir et de La Chartreuse de Parme.|
STEPPE|Grande plaine herbeuse et sèche, sans arbres, d'Asie centrale et d'Europe de l'Est.|
STÉTHOSCOPE|Instrument en forme de Y que le médecin place sur la poitrine pour écouter le cœur et les poumons.|
STOCKHOLM|Capitale de la Suède, bâtie sur quatorze îles, où se remet chaque année le prix Nobel (sauf celui de la paix).|
STOÏCISME|Philosophie grecque et romaine qui enseigne à rester calme devant la douleur et le destin. Par extension : courage impassible. Marc Aurèle en est un représentant.|
STRASBOURG|Ville d'Alsace, au bord du Rhin, siège du Parlement européen et célèbre pour sa cathédrale.|
STROMBOLI|Île et volcan au nord de la Sicile, presque constamment en éruption légère : on le surnomme le phare de la Méditerranée.|
STROPHE|Groupe de vers formant un ensemble dans un poème, comme un couplet de chanson.|
STYLO|Instrument pour écrire avec de l'encre, à bille ou à plume. Abrégé de « stylographe ».|
SUBLIMATION|Passage direct d'un corps de l'état solide à l'état gazeux, sans passer par le liquide.|La glace carbonique « fume » par sublimation.
SUBTIL|Fin et délicat, qui perçoit ou exprime des nuances : une remarque subtile, un parfum subtil.|
SUBVENTION|Aide financière versée par l'État ou une collectivité à une association ou une entreprise.|
SUCRE|Substance douce qui sert à sucrer les aliments. Elle vient de la canne à sucre ou de la betterave.|
SUÈDE|Pays de Scandinavie, au nord de l'Europe, dont la capitale est Stockholm.|
SUFFIXE|Élément placé après un radical pour former un nouveau mot : dans « lenteur », « -eur » est un suffixe.|
SUFFRAGE|Vote, ou voix exprimée lors d'une élection. Le suffrage universel donne le droit de vote à tous les adultes.|
SUISSE|Pays de l'Europe centrale, neutre, couvert par les Alpes. Capitale fédérale : Berne.|
SULTAN|Titre des souverains musulmans, notamment de l'Empire ottoman. Aussi, dans les contes, riche seigneur oriental.|
SUMATRA|Grande île d'Indonésie, à l'ouest de Java, couverte de forêts tropicales et de volcans.|
SUPERNOVA|Explosion gigantesque d'une étoile en fin de vie, qui brille un temps autant qu'une galaxie entière.|
SURF|Sport de glisse qui consiste à se tenir debout sur une planche pour glisser sur la vague. Aussi : « surfer » sur internet.|
SURICATE|Petit mammifère d'Afrique australe qui se tient debout pour surveiller. Il vit en colonie.|
SURPRISE|Événement inattendu qui étonne, agréable ou non. Aussi : cadeau qu'on cache avant de l'offrir.|
SURVÊTEMENT|Tenue de sport (veste et pantalon) confortable, en tissu souple.|
SUTURE|Couture qui referme une plaie. Aussi, ligne d'union entre deux os du crâne.|
SUZERAIN|Seigneur féodal dont dépendent des vassaux, qui lui doivent fidélité et services en échange de terres et de protection.|
SYDNEY|Plus grande ville d'Australie, célèbre pour son opéra aux voiles blanches et son pont en arc.|
SYLLABE|Groupe de sons prononcés d'une seule émission de voix. Le mot « chocolat » compte trois syllabes (cho-co-lat).|
SYLLOGISME|Raisonnement logique en trois temps : deux affirmations de départ (prémisses) dont on tire une conclusion.|Tous les hommes sont mortels ; Socrate est un homme ; donc Socrate est mortel.
SYMBIOSE|Association durable entre deux êtres vivants qui en profitent tous les deux. Au figuré, union étroite et harmonieuse.|Le lichen est une symbiose entre un champignon et une algue.
SYMÉTRIE|Correspondance exacte entre les deux côtés d'une figure par rapport à un axe, comme dans un miroir.|
SYMPHONIE|Grande œuvre pour orchestre, divisée en plusieurs mouvements. Celles de Beethoven et de Mozart sont célèbres.|
SYMPTÔME|Signe visible ou ressenti qui révèle une maladie : fièvre, toux, douleur, fatigue.|
SYNECDOQUE|Figure de style qui désigne un tout par l'une de ses parties (ou l'inverse).|« Une voile à l'horizon » pour parler d'un bateau.
SYNONYME|Mot de sens très proche d'un autre, qu'on peut souvent employer à sa place.|« Joli » et « beau » sont des synonymes.
SYNTHÈSE|Fabrication d'une substance complexe à partir d'éléments plus simples. Aussi : résumé d'ensemble qui réunit plusieurs éléments.|
SYRIE|Pays du Proche-Orient, sur la Méditerranée. Sa capitale est Damas, l'une des plus anciennes villes habitées du monde.|
TABLE DE NUIT|Petit meuble placé à côté du lit, où l'on pose sa lampe ou son réveil.|
TABLE|Meuble formé d'un plateau sur des pieds, pour manger, travailler ou poser des objets. Aussi : tableau (table de multiplication).|
TABLEAU NOIR|Grand panneau foncé sur lequel on écrit à la craie, en classe. Aujourd'hui souvent remplacé par un tableau blanc.|
TABLEAU|Œuvre peinte sur une toile, qu'on accroche à un mur. Aussi : panneau où l'on écrit en classe, ou liste organisée de données.|
TABLIER|Vêtement qu'on noue devant soi pour protéger ses vêtements, en cuisine ou au bricolage. Aussi : plancher d'un pont.|
TABOURET|Siège sans dossier ni accoudoirs, souvent à trois ou quatre pieds.|
TAHITI|Plus grande île de la Polynésie française, dans le Pacifique Sud. Sa capitale est Papeete. Gauguin y a vécu.|
TALUS|Pente de terre en bordure d'une route ou d'un champ.|
TAMBOUR|Instrument de percussion cylindrique à peau tendue qu'on frappe avec des baguettes. Aussi : cylindre d'un lave-linge.|
TAMBOURIN|Instrument de percussion à main : un cadre rond avec une peau tendue et de petites cymbales. Aussi, tambour long provençal.|
TAMISE|Fleuve du sud de l'Angleterre qui traverse Londres, avec Big Ben et Tower Bridge sur ses rives.|
TANCHE|Poisson d'étang à la peau verdâtre et visqueuse, au corps trapu.|
TANGAGE|Mouvement d'un bateau qui se balance d'avant en arrière, de la proue à la poupe. À ne pas confondre avec le roulis, qui bascule d'un côté à l'autre.|
TANGENTE|Droite qui touche une courbe en un seul point, sans la traverser. En trigonométrie : rapport entre le sinus et le cosinus.|
TANK|Dans un jeu en équipe, personnage très résistant dont le rôle est d'encaisser les coups. Autre sens : char de combat.|
TANZANIE|Pays d'Afrique de l'Est, où se trouvent le Kilimandjaro, le Serengeti et l'île de Zanzibar. Sa capitale administrative est Dodoma.|
TAPIOCA|Fécule tirée du manioc, vendue en petites perles, qu'on utilise pour épaissir les soupes ou faire des desserts.|
TAPIS|Grande pièce de tissu épais qui recouvre le sol. « Mettre sur le tapis » : mettre un sujet en discussion.|
TAPISSERIE|Grand tissu décoratif tissé ou brodé, accroché à un mur. La tapisserie de Bayeux raconte la conquête de l'Angleterre en 1066. Aussi : papier peint.|
TARENTULE|Grosse araignée velue. Le nom désigne soit une araignée d'Europe du Sud (la lycose), soit les mygales américaines.|
TARIF|Prix fixé pour un service ou un produit. Aussi : liste de ces prix.|
TARN|Rivière du sud de la France, affluent de la Garonne, qui traverse Albi et forme des gorges spectaculaires.|
TAROT|Jeu de cartes de 78 cartes, dont les « atouts » numérotés de 1 à 21 et l'Excuse. Aussi utilisé pour la divination.|
TARTE|Pâtisserie composée d'une pâte ronde garnie de fruits, de crème ou de légumes. Aussi, familièrement : une gifle.|
TASSE|Petit récipient avec une anse, pour boire des liquides chauds comme le café, le thé ou le chocolat.|
TAUPE|Petit mammifère qui vit sous terre et creuse des galeries, laissant des taupinières. Elle est presque aveugle.|
TAUREAU|Mâle de la vache, adulte et non castré, élevé pour la reproduction ou la corrida. Aussi : signe du zodiaque.|
TAXE|Impôt prélevé sur un produit, un service ou une activité : la TVA est une taxe sur la consommation.|
TAXI|Voiture avec chauffeur qu'on paie à la course, pour aller d'un lieu à un autre.|
TÉHÉRAN|Capitale de l'Iran, aux pieds des monts Elbourz.|
TÉLÉCHARGER|Copier un fichier depuis un serveur sur son appareil.|
TÉLÉGRAPHE|Appareil qui envoie des messages codés à distance par signaux électriques, inventé au XIXe siècle. Samuel Morse a créé le code utilisé.|
TÉLÉPHONE|Appareil qui permet de parler à distance, et aujourd'hui de naviguer sur internet. Inventé au XIXe siècle par Graham Bell.|
TÉLESCOPE|Instrument d'optique, avec lentilles et miroirs, qui permet d'observer des objets très lointains comme les astres.|
TÉMÉRAIRE|Courageux jusqu'à l'imprudence, qui prend des risques sans réfléchir. Charles le Téméraire, duc de Bourgogne, l'était.|
TÉMÉRITÉ|Courage imprudent qui fait prendre des risques sans réfléchir.|
TÉMOIN|Personne qui a vu ou entendu quelque chose, et qui peut en rendre compte. Aussi : bâton qu'on se passe dans une course de relais.|
TEMPÊTE|Vent très violent, souvent accompagné de pluie, de neige ou de grosses vagues.|
TEMPS|Durée qui passe et que l'on mesure en secondes, minutes, heures. Aussi : la météo, et le temps d'un verbe (présent, passé).|
TÉNACITÉ|Persévérance obstinée dans ses buts, refus de lâcher prise.|
TENAILLES|Outil à deux branches articulées pour serrer, couper ou arracher, comme les clous.|
TENDON|Cordon solide qui attache un muscle à un os. Le plus grand du corps est le tendon d'Achille, au talon.|
TENNIS|Sport de raquette où deux joueurs ou deux paires s'envoient une balle par-dessus un filet. Roland-Garros est le grand tournoi français.|
TENSION|Différence de potentiel électrique entre deux points, mesurée en volts. Aussi : force qui étire, ou conflit.|
TERGIVERSER|Chercher des détours pour éviter de décider ou de répondre clairement.|
TERMITE|Insecte social qui vit en colonies, dans des termitières, et ronge le bois.|
TERRE-NEUVE|Grande île de l'est du Canada, longtemps célèbre pour la pêche à la morue. Ses chiens de grande taille portent le même nom.|
TERRE-PLEIN|Surface de terre aplanie et surélevée, comme au milieu d'une route ou derrière un rempart.|
TERRE|Notre planète, la troisième à partir du Soleil. Aussi : sol, matière où poussent les plantes.|
TERREUR|Période de la Révolution française (1793-1794) où le gouvernement a fait exécuter des milliers de suspects. Aussi : grande peur.|
TESTAMENT|Acte par lequel une personne explique à qui ira son héritage après sa mort. Dans la Bible : Ancien et Nouveau Testament.|
TÉTARD|Larve de la grenouille ou du crapaud, qui vit dans l'eau et respire par des branchies. Il se transforme peu à peu en adulte.|
TÊTE|Partie supérieure du corps, qui contient le cerveau, les yeux, le nez et la bouche. Aussi : début d'une file.|
TEXTE|Ensemble de phrases écrites qui forment un tout : un article, un poème, un roman.|
TEXTURE|Image qui recouvre la surface d'un objet 3D pour lui donner de la matière : bois, pierre, peau.|
THAÏLANDE|Pays d'Asie du Sud-Est, ancien Siam, connu pour ses temples bouddhistes et ses plages. Sa capitale est Bangkok.|
THÉ|Boisson chaude obtenue en infusant des feuilles du théier, plante d'Asie. Il existe du thé vert, noir, blanc.|
THÉÂTRE|Art de représenter une histoire sur scène avec des acteurs devant un public. Aussi : lieu où l'on joue des pièces.|
THÉIÈRE|Récipient à bec verseur et à couvercle, où l'on fait infuser et sert le thé.|
THÉORÈME|Énoncé mathématique démontré, c'est-à-dire prouvé à partir de règles et de vérités de départ.|Le théorème de Pythagore relie les côtés d'un triangle rectangle.
THERMOMÈTRE|Instrument qui mesure la température, en degrés Celsius ou Fahrenheit. Il peut contenir du mercure ou de l'alcool coloré.|
THÉSAURUS|Ouvrage ou base de données qui classe les mots par idées et synonymes, pour trouver le terme le plus juste.|
THON|Gros poisson de mer rapide, à chair rouge ou rose. Il se mange frais ou en conserve.|
THORAX|Partie du corps entre le cou et l'abdomen, qui contient le cœur et les poumons, protégée par les côtes.|
THYM|Herbe aromatique au parfum fort, des garrigues, entrant dans les herbes de Provence et le bouquet garni.|
TIBIA|Os principal de la jambe, entre le genou et la cheville, à l'avant, celui qu'on se cogne.|
TIGE|Partie de la plante qui porte les feuilles et les fleurs et conduit la sève. Aussi : petite barre mince.|
TIGRE|Grand félin d'Asie au pelage orange rayé de noir. Le plus gros des félins.|
TILLEUL|Grand arbre dont les fleurs séchées servent à faire une infusion calmante.|
TIMBALE|Grand tambour en forme de cuve, à peau tendue, utilisé dans l'orchestre. Aussi : petit gobelet en métal, ou moule de cuisine.|
TIMIDITÉ|Manque d'assurance qui fait hésiter à parler ou à agir devant les autres.|
TINTIN|Jeune reporter belge à la houppe blonde, héros de bandes dessinées d'Hergé, accompagné de son chien Milou.|
TIRE-BOUCHON|Outil à vis en spirale qui sert à retirer le bouchon de liège d'une bouteille. Aussi : boucle de cheveux.|
TIRE-LIRE|Petite boîte fermée par une fente, où l'on met ses économies. Souvent en forme de cochon.|
TIROIR|Boîte coulissante insérée dans un meuble, qu'on tire pour ranger des objets.|
TITAN|Dans la mythologie grecque, géant d'une génération divine antérieure à celle de Zeus. Aussi : plus gros satellite de Saturne.|
TITANE|Métal léger, très solide et résistant à la corrosion, utilisé dans l'aviation et pour les prothèses.|
TOBOGGAN|Pente glissante sur laquelle on se laisse glisser, dans une aire de jeux. À l'origine, luge canadienne.|
TOILE|Tissu solide qu'on tisse. Aussi : tableau peint sur ce tissu, tissage de l'araignée, ou réseau (la Toile, internet).|
TOIT|Partie haute d'un bâtiment, qui le couvre et protège de la pluie : tuiles, ardoises, terrasse. Aussi : habitation (avoir un toit).|
TOKYO|Capitale du Japon, l'une des plus grandes villes du monde, entre tradition et haute technologie.|
TOLÉRANCE|Fait d'accepter les opinions, les croyances ou les façons de vivre des autres, même si on ne les partage pas.|
TOLSTOÏ|Léon Tolstoï (1828-1910), écrivain russe, auteur de Guerre et Paix et d'Anna Karénine.|
TOMATE|Fruit rouge utilisé comme légume, riche en eau. Base du ketchup et des sauces. Originaire d'Amérique.|
TONDEUSE|Machine qui coupe l'herbe d'une pelouse. Aussi : appareil pour couper les cheveux ou la laine.|
TONNERRE|Bruit fort et grondant provoqué par la foudre. On le perçoit après l'éclair, car le son va moins vite que la lumière.|
TOPAZE|Pierre fine transparente, le plus souvent jaune ou bleue.|
TOPIC|Sujet de discussion sur un forum, avec les messages des participants. Mot anglais qui veut dire « sujet ».|
TORCHON|Morceau de tissu pour essuyer la vaisselle ou nettoyer. Familier : texte mal écrit, sale.|
TORNADE|Tourbillon d'air violent en forme d'entonnoir, qui part d'un nuage d'orage et détruit tout sur son passage.|
TORPEUR|État d'engourdissement qui rend lent et mou, surtout à cause de la chaleur ou de la fatigue.|
TORRENT|Cours d'eau de montagne rapide et bruyant, qui coule sur une forte pente. Au figuré : flot violent.|
TORTUE|Reptile à carapace, lent, qui vit sur terre ou dans l'eau. Elle gagne la course contre le lièvre.|
TOSCANE|Région du centre de l'Italie, avec Florence et Pise. Réputée pour ses paysages de collines, ses cyprès et ses vignobles (chianti).|
TOUCAN|Oiseau tropical d'Amérique, reconnaissable à son énorme bec coloré.|
TOULON|Grand port militaire du Var, sur la Méditerranée, base de la flotte française.|
TOULOUSE|Ville du sud-ouest de la France, surnommée « la ville rose » à cause de ses briques. Capitale de l'aéronautique (Airbus).|
TOUNDRA|Grande plaine glacée des régions polaires, où poussent seulement mousses, lichens et arbustes nains.|
TOUR EIFFEL|Tour de métal de 330 m, construite à Paris pour l'Exposition universelle de 1889 par Gustave Eiffel. Symbole de la capitale.|
TOURBIÈRE|Zone humide où s'accumulent des plantes mortes qui forment de la tourbe, un combustible.|
TOURELLE|Petite tour, souvent ronde, accolée à l'angle d'un bâtiment ou d'un château. Aussi : poste de tir d'un char.|
TOURMALINE|Famille de minéraux, utilisés comme pierres fines en bijouterie, de couleurs très variées.|
TOURNESOL|Grande fleur jaune dont la corolle suit le Soleil. Ses graines donnent de l'huile.|
TOURNEVIS|Outil à manche et à tige plate ou en croix pour serrer ou desserrer les vis.|
TOURS|Ville d'Indre-et-Loire, sur la Loire, qui a vu naître Balzac et où vécut Rabelais. Spécialité : les rillettes.|
TOURTERELLE|Petit pigeon à plumage gris-rosé, au roucoulement doux. Symbole de tendresse et de paix.|
TOUT DE SUITE|Immédiatement, sans attendre. « J'arrive tout de suite ».|
TRACHÉE|Conduit qui amène l'air de la gorge aux poumons, renforcé par des anneaux de cartilage.|
TRACTEUR|Engin agricole puissant à grandes roues, qui tire des outils ou des remorques dans les champs.|
TRAGÉDIE|Pièce de théâtre au sujet grave, qui finit mal pour les héros (Racine, Corneille). Aussi : événement dramatique.|
TRAILER|Mot anglais pour « bande-annonce » : montage de courtes images pour donner envie de voir un film. Aussi : remorque.|
TRAIN|Véhicule sur rails composé de wagons tirés par une locomotive. Le TGV est un train à grande vitesse.|
TRAIT D'UNION|Petit tiret (-) qui relie deux mots ou deux parties d'un mot (arc-en-ciel). Au figuré : ce qui relie deux choses.|
TRAITÉ|Accord écrit entre États, comme le traité de Versailles en 1919. Aussi : ouvrage savant sur un sujet.|
TRAMONTANE|Vent froid et sec du nord-ouest, qui souffle sur le Languedoc et le Roussillon.|
TRAMWAY|Train urbain électrique qui roule sur des rails dans les rues d'une ville. On dit aussi « tram ».|
TRANQUILLE|Calme, paisible, qui ne s'agite pas. Aussi : sans souci, sans danger.|
TRANSISTOR|Minuscule composant électronique qui amplifie ou commute un courant. Un processeur en contient des milliards.|
TRAPÈZE|Quadrilatère qui a deux côtés parallèles. Aussi : agrès de cirque, barre suspendue à des cordes.|
TRAVAIL|Activité par laquelle on gagne sa vie ou accomplit une tâche. En physique : énergie fournie par une force.|
TRAVERSIN|Long coussin cylindrique placé en travers du lit, sous l'oreiller, pour soutenir la tête.|
TRÉBUCHET|Machine de siège médiévale à contrepoids, qui lançait de lourds projectiles. Autre sens : piège pour oiseaux, ou petite balance.|
TRÈFLE|Petite plante à trois folioles. Le trèfle à quatre feuilles porte bonheur.|
TREMBLE|Peuplier dont les feuilles frémissent au moindre souffle de vent, d'où son nom.|
TRÉSOR|Ensemble d'objets précieux (or, bijoux) cachés ou accumulés. Dans les histoires de pirates, il est enterré et signalé par une croix sur une carte. Aussi : ce qui a une grande valeur.|
TRIANGLE|Figure plane à trois côtés et trois angles. Aussi : instrument de musique en métal qu'on frappe.|
TRIBORD|Côté droit d'un navire quand on regarde vers l'avant. Le côté gauche est bâbord.|
TRIBUNAL|Lieu ou institution où l'on juge les affaires de justice : civil, pénal, commercial.|
TRIBUT|Somme versée par un peuple vaincu ou soumis à un vainqueur. Au figuré : prix à payer.|
TRICÉRATOPS|Dinosaure herbivore à trois cornes sur la tête et à collerette osseuse.|
TRIGLYPHE|Dans la frise d'un temple grec de style dorique, bloc marqué de trois rainures verticales.|
TRISTESSE|Sentiment de chagrin, d'abattement. Contraire de la joie.|
TRITON|Petit amphibien à queue, proche de la salamandre, qui vit dans l'eau et sur terre. Dans la mythologie, dieu marin mi-homme mi-poisson.|
TRIUMVIRAT|Gouvernement de trois hommes. À Rome, le premier réunit César, Pompée et Crassus.|
TRIVIAL|Vulgaire, très banal. En mathématiques, le mot veut dire « évident ».|
TROIE|Ville antique d'Asie Mineure, assiégée dix ans par les Grecs, qui la prirent par la ruse du cheval de bois (légende de l'Iliade).|
TROMBONE|Instrument de cuivre à coulisse, qu'on allonge pour changer de note. Aussi : petite agrafe de bureau.|
TROMPETTE|Instrument à vent en cuivre, à pistons, au son éclatant, utilisé dans les orchestres et le jazz.|
TROPHÉE|Objet remis au vainqueur d'une compétition (coupe, médaille). À l'origine, butin pris sur l'ennemi.|
TROPIQUE|Chacune des deux lignes imaginaires (Cancer au nord, Capricorne au sud) qui limitent la zone chaude de la Terre.|
TROTTINETTE|Engin de transport sur deux petites roues, avec une planche et un guidon, qu'on pousse du pied. Il en existe des électriques.|
TROTTOIR|Bande latérale surélevée d'une rue, réservée aux piétons.|
TROUBADOUR|Poète-musicien du sud de la France au Moyen Âge, qui chantait l'amour courtois en langue d'oc.|
TROYES|Ville de l'Aube, ancienne capitale de la Champagne, connue pour ses maisons à pans de bois et ses bonneteries.|
TRUFFE|Champignon qui pousse sous terre, très recherché et très cher, au parfum puissant. Aussi : confiserie au chocolat.|
TRUITE|Poisson d'eau douce vive et fraîche, aux flancs tachetés, apprécié pour sa chair fine.|
TSUNAMI|Gigantesque vague provoquée par un séisme ou une éruption sous la mer, qui peut dévaster les côtes. Mot japonais, « vague de port ».|
TULIPE|Fleur de printemps en forme de coupe, qui pousse à partir d'un bulbe. Les Pays-Bas en cultivent des millions.|
TUNDRA|Plaine glacée des hautes latitudes, où seuls poussent mousses et lichens. On écrit aussi « toundra ».|
TUNIS|Capitale de la Tunisie, près des ruines de Carthage.|
TUNISIE|Pays d'Afrique du Nord, sur la Méditerranée, qui abrite les ruines de Carthage. Sa capitale est Tunis.|
TUNNEL|Galerie creusée sous une montagne, un fleuve ou une ville, pour le passage de routes, de trains. Le tunnel sous la Manche relie la France à l'Angleterre.|
TURBINE|Roue à pales entraînée par un fluide (eau, vapeur, gaz) pour produire du mouvement ou de l'électricité, dans un barrage ou un avion.|
TURBOT|Grand poisson plat apprécié pour sa chair fine et sa forme en losange.|
TURIN|Ville du nord de l'Italie, dans le Piémont, berceau de la marque Fiat et célèbre pour son saint suaire.|
TURPITUDE|Action ou conduite honteuse, moralement vile.|
TURQUIE|Pays à cheval sur l'Europe et l'Asie, dont Istanbul est la plus grande ville. Sa capitale est Ankara.|
TURQUOISE|Pierre fine opaque d'un bleu-vert caractéristique, utilisée en bijouterie. Désigne aussi cette couleur.|
TUYAU|Conduit rigide ou souple dans lequel passe un liquide ou un gaz. Familier : bon conseil.|
TWAIN|Mark Twain (1835-1910), écrivain américain, auteur des Aventures de Tom Sawyer et de Huckleberry Finn.|
TYMPAN|Surface triangulaire ou arrondie au-dessus de la porte d'une église, souvent sculptée. Autre sens : membrane de l'oreille.|
TYPHON|Nom de la tempête tropicale dans l'ouest de l'océan Pacifique, équivalent de l'ouragan atlantique.|
TYRAN|Dirigeant qui prend le pouvoir ou l'exerce par la force, sans respecter la loi. Au figuré : personne autoritaire et cruelle.|
UBIQUITÉ|Faculté d'être présent à plusieurs endroits en même temps. On parle de « don d'ubiquité ».|
UFFIZI|Galerie d'art de Florence, l'un des plus grands musées du monde, riche en chefs-d'œuvre de la Renaissance, dont La Naissance de Vénus de Botticelli.|
UKRAINE|Grand pays d'Europe de l'Est, à l'ouest de la Russie, dont la capitale est Kiev.|
UKULÉLÉ|Petite guitare à quatre cordes, originaire d'Hawaï.|
ULYSSE|Roi d'Ithaque, héros rusé de l'Odyssée d'Homère. Il met dix ans à rentrer de la guerre de Troie.|
UNIVERS|L'ensemble de tout ce qui existe : matière, énergie, espace et temps. Né, selon la science, lors du Big Bang il y a environ 13,8 milliards d'années.|
URANIUM|Métal lourd et radioactif, utilisé comme combustible dans les centrales nucléaires. Le nom vient de la planète Uranus.|
URANUS|Septième planète du système solaire, bleu-vert, qui tourne couchée sur le côté. Dans la mythologie, dieu du ciel.|
URGENCES|Service d'un hôpital qui accueille jour et nuit les cas graves et les accidents.|
URUGUAY|Petit pays d'Amérique du Sud, entre le Brésil et l'Argentine. Sa capitale est Montevideo.|
UTOPIE|Société idéale imaginaire, parfaite mais irréalisable. Le mot vient du livre « Utopia » de Thomas More (1516).|
VA-ET-VIENT|Mouvement répété dans un sens puis dans l'autre. Aussi : interrupteur permettant d'allumer et d'éteindre depuis deux endroits.|
VACANCES|Période de congé pour se reposer, loin de l'école ou du travail.|
VACCIN|Produit injecté pour préparer le corps à se défendre contre une maladie, sans le rendre malade. Inventé par Pasteur pour la rage.|
VACHE|Femelle du taureau, grand animal de ferme qui donne du lait et de la viande. Son petit est le veau.|
VAGUE|Mouvement ondulant de la surface de l'eau, poussé par le vent. Au figuré : arrivée massive (vague de chaleur).|
VAISSELLE|Ensemble des assiettes, verres, tasses et couverts utilisés pour manger. « Faire la vaisselle » : les laver.|
VALEUR|Ce qui fait qu'une chose est utile, précieuse ou admirée. Aussi : prix d'un objet, ou qualité morale (valeurs).|
VALISE|Grand bagage rectangulaire à poignée, où l'on range ses vêtements pour un voyage.|
VALLÉE|Espace allongé entre deux versants, creusé par un cours d'eau ou un glacier.|
VALSE|Danse à trois temps, tournoyante, née en Allemagne et à Vienne. Aussi : au figuré, succession rapide (la valse des étiquettes).|
VAMPIRE|Mort-vivant des légendes qui se nourrit du sang des vivants. Dracula, de Bram Stoker, en est le plus célèbre. Aussi : chauve-souris sanguivore.|
VANDOISE|Poisson d'eau vive, argenté, proche du gardon.|
VANILLE|Parfum doux issu d'une gousse d'orchidée tropicale, utilisé en pâtisserie et dans les glaces.|
VANITÉ|Sorte de nature morte du XVIIe siècle qui évoque la mort et le temps qui passe : crâne, bougie, sablier. Aussi : orgueil.|
VANNE|Grand robinet qui règle le débit d'un liquide dans un canal ou un tuyau. Aussi : remarque moqueuse, plaisanterie.|
VAPEUR|Eau à l'état gazeux, qui se forme quand elle bout. La machine à vapeur a lancé la révolution industrielle.|
VARIABLE|Quantité qui peut prendre des valeurs différentes, dans une équation ou un programme. Aussi : qui change, comme le temps variable.|
VARSOVIE|Capitale de la Pologne, sur la Vistule, reconstruite après la Seconde Guerre mondiale.|
VASSAL|Homme libre lié à un seigneur par un serment de fidélité, en échange d'une terre (fief) et de sa protection.|
VAUTOUR|Grand oiseau rapace charognard, qui plane haut et se nourrit d'animaux morts. Il a la tête dégarnie.|
VECTEUR|Flèche qui représente une grandeur avec une direction, un sens et une longueur, comme une force ou une vitesse. Aussi : ce qui transmet une maladie.|
VEDETTE|Artiste ou personnalité très connue du grand public, une star. Aussi : petit bateau rapide.|
VÉLO|Véhicule à deux roues qu'on fait avancer en pédalant. Abrégé de « vélocipède ».|
VÉNÉZUELA|Pays d'Amérique du Sud au nord du continent, avec des chutes d'Angel, les plus hautes du monde. Sa capitale est Caracas.|
VENISE|Ville d'Italie bâtie sur une lagune, aux canaux au lieu de rues, aux gondoles et au carnaval. Elle fut longtemps dirigée par un doge.|
VENT|Mouvement de l'air, qu'on sent sur la peau. Il peut être doux (brise) ou violent (tempête).|
VENTILATEUR|Appareil à pales tournantes qui brasse l'air pour rafraîchir ou aérer une pièce.|
VÉNUS|Deuxième planète à partir du Soleil, la plus chaude (environ 460 °C), très brillante dans le ciel. Déesse romaine de l'amour.|
VER DE TERRE|Animal sans pattes, au corps allongé et mou, qui vit dans le sol et l'aère en creusant des galeries. Synonyme : lombric.|
VÉRACITÉ|Qualité de celui qui dit toujours la vérité, ou conformité d'un récit avec la réalité.|
VÉRANDA|Pièce vitrée adossée à une maison, pour profiter de la lumière.|
VERBIAGE|Flot de paroles qui disent peu de chose.|
VERDICT|Réponse du jury ou du juge sur la culpabilité de l'accusé. Au figuré : jugement définitif.|
VERDUN|Ville de Lorraine, théâtre de la plus longue bataille de la Première Guerre mondiale (février-décembre 1916), qui fit environ 300 000 morts.|
VERGLAS|Fine couche de glace qui se forme sur le sol quand la pluie gèle au contact, rendant les routes dangereuses.|
VÉRITÉ|Ce qui est vrai, conforme à la réalité. Contraire du mensonge.|
VERLAINE|Paul Verlaine (1844-1896), poète français, auteur des Poèmes saturniens et de textes musicaux comme « Chanson d'automne ». Compagnon de Rimbaud.|
VERMEER|Peintre néerlandais du XVIIe siècle, installé à Delft : scènes d'intérieur baignées de lumière douce, comme La Laitière ou La Jeune Fille à la perle.|
VERNE|Jules Verne (1828-1905), écrivain français, pionnier de la science-fiction : Vingt mille lieues sous les mers, Le Tour du monde en 80 jours.|
VERNISSAGE|Soirée d'inauguration d'une exposition d'art, à laquelle les invités sont conviés avant l'ouverture au public.|
VERRE DE VIN|Quantité de vin qu'on sert dans un verre, souvent 12 cl. « Ballon » : verre à vin rond.|
VERRE|Matière transparente et fragile obtenue en chauffant du sable. Aussi : récipient pour boire.|
VERROU|Fermeture formée d'une tige métallique qui coulisse dans une gâche pour bloquer une porte.|
VERSAILLES|Château du Roi-Soleil, Louis XIV, aux portes de Paris, symbole de la monarchie. La galerie des Glaces et les jardins y sont célèbres.|
VERT|Couleur de l'herbe et des feuilles. Aussi : écologique, ou pas mûr.|
VERTÈBRE|Chacun des petits os empilés qui forment la colonne vertébrale et protègent la moelle épinière.|
VERTU|Disposition constante à faire le bien : le courage, la justice, la prudence. Aussi : pouvoir particulier d'une chose (les vertus d'une plante).|
VESTE|Vêtement à manches, qui s'ouvre sur le devant, porté sur une chemise ou un pull. Aussi : échec (prendre une veste).|
VESTIAIRE|Lieu où l'on dépose son manteau ou ses affaires (théâtre, piscine, stade).|
VESTIBULE|Pièce d'entrée d'un bâtiment, qui précède les autres pièces. Un hall.|
VÉSUVE|Volcan d'Italie, près de Naples. Son éruption de 79 a enseveli Pompéi et Herculanum sous les cendres.|
VÊTEMENT|Habit qu'on porte pour couvrir et protéger son corps : pantalon, chemise, manteau.|
VICHY|Ville thermale de l'Allier, connue pour son eau minérale. Le gouvernement de Pétain y siégea de 1940 à 1944 (régime de Vichy).|
VICTOIRE|Fait de gagner un combat, une compétition ou une guerre. Contraire : défaite.|
VIDE-GRENIER|Vente de particuliers qui se tient en plein air et où l'on vend des objets dont on veut se débarrasser. Proche d'une brocante.|
VIDE-POCHE|Petit plateau ou coupelle pour y poser ses clés et ses menus objets.|
VIE|Ensemble des phénomènes qui distinguent un être vivant. Dans un jeu vidéo, chance de continuer après une défaite.|
VIENNE|Capitale de l'Autriche, ville de la musique (Mozart, Strauss), de la valse et des cafés. Aussi : ville de l'Isère, et rivière française.|
VIETNAM|Pays d'Asie du Sud-Est, très allongé, bordé par la mer de Chine. Capitale : Hanoï. Il a connu une longue guerre entre 1955 et 1975.|
VIEUX GARÇON|Homme resté célibataire, qui ne s'est jamais marié et a des habitudes de solitaire.|
VIGILANCE|Attention soutenue qui permet de surveiller et de ne pas se laisser surprendre.|
VIGNE|Arbrisseau grimpant qui produit le raisin. Les vignes forment les vignobles, d'où vient le vin.|
VIGNERON|Personne qui cultive la vigne et fait du vin.|
VIGNY|Alfred de Vigny (1797-1863), écrivain romantique français, auteur de poèmes comme La Mort du loup et de la pièce Chatterton.|
VIKING|Navigateur et guerrier scandinave qui, du VIIIe au XIe siècle, a pillé puis colonisé une partie de l'Europe, avec ses drakkars.|
VILLAGE|Petite agglomération rurale, plus petite qu'une ville, avec quelques centaines ou milliers d'habitants.|
VILLE|Grande agglomération d'habitants, plus importante qu'un village, avec des rues, des commerces et des services.|
VILNIUS|Capitale de la Lituanie, connue pour sa vieille ville baroque.|
VIN|Boisson alcoolisée obtenue par fermentation du jus de raisin. La France est connue pour ses vins (Bordeaux, Bourgogne, Champagne).|
VINAIGRE|Liquide acide obtenu par fermentation du vin (ou d'un autre liquide), qui assaisonne et conserve.|
VINAIGRETTE|Sauce froide d'huile, de vinaigre, de sel et de moutarde, pour assaisonner les crudités et les salades.|
VIOLET|Couleur entre le bleu et le rouge, comme celle de l'aubergine ou de la violette.|
VIOLETTE|Petite fleur sauvage parfumée de couleur mauve, qui annonce le printemps. Aussi : couleur.|
VIOLON|Instrument à quatre cordes frottées avec un archet, au son aigu et chantant. Chef de file de l'orchestre.|
VIOLONCELLE|Grand instrument à cordes frottées, de la famille du violon, tenu entre les genoux. On dit aussi « violoncelle ».|
VIPÈRE|Serpent venimeux d'Europe, à tête triangulaire et à pupille verticale. Sa morsure est dangereuse mais rarement mortelle.|
VIRGILE|Poète latin du Ier siècle av. J.-C., auteur de l'Énéide, le grand poème national romain.|
VIRTUEL|Qui n'existe pas dans le monde réel mais seulement en simulation ou sur écran, comme un monde de jeu vidéo.|
VIRUS|Agent infectieux minuscule, qui ne peut se multiplier qu'à l'intérieur d'une cellule vivante. En informatique : programme malveillant.|
VIS-À-VIS|Situation de deux personnes ou choses placées face à face. Aussi : immeuble situé en face (« sans vis-à-vis »), ou attitude envers quelqu'un.|
VIS|Petite tige métallique filetée en spirale, qu'on enfonce en la tournant avec un tournevis.|
VISCOSITÉ|Résistance d'un liquide à l'écoulement. Le miel est plus visqueux que l'eau.|
VITAMINE|Substance présente en petite quantité dans les aliments et indispensable à la santé. La vitamine C se trouve dans les agrumes.|
VITESSE|Distance parcourue par unité de temps : par exemple 50 kilomètres à l'heure. Aussi : rapidité.|
VITRAIL|Composition de morceaux de verre colorés assemblés avec du plomb, qui orne les fenêtres des églises.|
VITRINE|Devanture vitrée d'un magasin où l'on expose les produits. Aussi : meuble à portes vitrées.|
VOIE LACTÉE|Galaxie dans laquelle se trouvent le Soleil et la Terre, visible comme une bande blanche dans le ciel nocturne. Son nom signifie « chemin de lait ».|
VOILIER|Bateau qui avance grâce à ses voiles, c'est-à-dire grâce au vent.|
VOITURE|Véhicule à moteur à quatre roues pour transporter quelques personnes. Aussi : wagon de train.|
VOIX|Sons produits par la gorge pour parler ou chanter. Aussi : opinion exprimée par un vote.|
VOLANT|Roue qu'on tourne pour diriger une voiture. Aussi : petite balle de plumes du badminton, ou bande de tissu froncée.|
VOLCAN|Montagne par laquelle sort le magma : lave, cendres et gaz. Il peut être actif, endormi ou éteint.|
VOLET|Panneau de bois, de plastique ou de métal qu'on ferme devant une fenêtre. Aussi : chacune des parties d'un plan ou d'un ensemble.|
VOLGA|Plus long fleuve d'Europe, qui traverse la Russie et se jette dans la mer Caspienne.|
VOLLEY|Abréviation de volley-ball : sport où deux équipes se renvoient un ballon par-dessus un filet, sans qu'il touche le sol.|
VOLT|Unité de tension électrique, de symbole V. Le courant des prises en France est de 230 volts. Nom donné en hommage à Volta.|
VOLTAIRE|Philosophe des Lumières (1694-1778), auteur de Candide, défenseur de la tolérance et de la liberté d'expression.|
VOLTE-FACE|Changement complet d'attitude, d'opinion ou de direction. Au sens propre, demi-tour.|
VOLUME|Espace occupé par un corps, en litres ou en mètres cubes. Aussi : intensité du son, ou livre d'une série.|
VOLUPTÉ|Plaisir intense des sens, ou de l'esprit.|
VOSGES|Massif montagneux de l'est de la France, aux sommets arrondis, couverts de forêts de sapins. Département de Lorraine.|
VOTE|Expression d'un choix lors d'une élection ou d'une décision, avec un bulletin ou à main levée.|
VOÛTE|Plafond en arc, de pierre ou de brique, qui couvre un espace. Au figuré : « la voûte céleste », le ciel.|
VOYAGE|Déplacement d'un lieu à un autre, souvent loin de chez soi. « Les voyages forment la jeunesse ».|
VOYELLE|Lettre ou son qui se prononce sans gêner l'air : a, e, i, o, u, y.|
WATERLOO|Village de Belgique où Napoléon fut définitivement vaincu le 18 juin 1815. « Un Waterloo » : une défaite écrasante.|
WATT|Unité de puissance, de symbole W. Une ampoule de 60 watts consomme 60 joules d'énergie par seconde. Nom donné en hommage à James Watt.|
WEEK-END|Fin de semaine : le samedi et le dimanche, jours de repos pour beaucoup. Mot anglais qui signifie « fin de semaine ».|
WOMBAT|Petit marsupial d'Australie, trapu, qui creuse des terriers. Ses crottes sont cubiques.|
XYLOPHONE|Instrument de percussion composé de lames de bois de différentes longueurs, qu'on frappe avec des maillets.|
YANGTSÉ|Plus long fleuve d'Asie (environ 6 300 km), qui traverse la Chine. On l'appelle aussi le fleuve Bleu. Le barrage des Trois-Gorges s'y trouve.|
YAOURT|Lait fermenté épais et acidulé, nature ou aux fruits, qu'on mange à la cuillère. On dit aussi « yogourt ».|
YOGA|Discipline d'origine indienne qui associe postures, respiration et méditation pour le corps et l'esprit.|
YONNE|Rivière de Bourgogne, affluent de la Seine, qui traverse Auxerre.|
YUCCA|Plante d'appartement ou de jardin aux feuilles longues et pointues en forme d'épées.|
ZAGREB|Capitale de la Croatie.|
ZAMBÈZE|Grand fleuve d'Afrique australe, célèbre pour les chutes Victoria entre la Zambie et le Zimbabwe.|
ZÈBRE|Animal d'Afrique de la famille du cheval, au pelage rayé noir et blanc. Chaque zèbre a ses propres rayures.|
ZÈLE|Ardeur à servir une cause ou à faire son travail, avec empressement. « Faire du zèle » : en faire trop.|
ZÉNITH|Point du ciel situé à la verticale au-dessus de la tête de l'observateur. Au figuré : le sommet, l'apogée.|
ZEUS|Roi des dieux de la mythologie grecque, maître du ciel et de la foudre, qui vit sur le mont Olympe. Chez les Romains, il s'appelle Jupiter.|
ZIMBABWE|Pays d'Afrique australe, avec les chutes Victoria, partagé avec la Zambie. Sa capitale est Harare.|
ZINC|Métal bleuté qui protège l'acier de la rouille (galvanisation). Aussi : toit parisien, et comptoir de café.|
ZINNIA|Plante de jardin originaire d'Amérique, aux fleurs rondes et vivement colorées, qui fleurit tout l'été.|
ZIRCON|Minéral de silicate de zirconium, utilisé en joaillerie. Ses cristaux comptent parmi les plus anciens de la Terre.|
ZOLA|Émile Zola (1840-1902), écrivain français, auteur de Germinal et des Rougon-Macquart. Il a défendu Dreyfus avec « J'accuse… ! ».|
ZOOLOGIE|Science qui étudie les animaux, leur anatomie, leurs comportements et leur classification.|
ZURICH|Plus grande ville de Suisse, centre financier, au bord d'un lac.|`;
  /* </explain> */
  /* <explain-en> */
  // English version (B1 level) of the explanations: MOT|text|example. Sources: words/explic-en/*.txt
  const EXPLAIN_EN_RAW = `ABAT-JOUR|A cloth or paper shade around a lamp to soften or direct the light.|
ABBAYE|A monastery led by an abbot or an abbess, where monks or nuns live.|
ABDOMEN|The part of the body between the chest and the pelvis, containing the stomach and intestines. Also: the back part of an insect.|
ABEILLE|A striped insect that visits flowers, makes honey and wax, and lives in a hive. A bee.|
ABIDJAN|The largest city in Ivory Coast, a big port on the Gulf of Guinea.|
ABOLITION|The official end of a law, a practice or a system, like the abolition of slavery (1848 in France) or of the death penalty (1981).|
ABONNEMENT|A contract that gives access to a service for a period (magazine, phone, gym) for regular payment. A subscription.|
ABORDAGE|Attacking a ship by hooking onto its side, or a collision of two boats. "Boarding!" is the pirates' cry.|
ABRICOT|An orange stone fruit with velvety skin, ripe in summer. An apricot.|
ABROGER|To officially cancel a law or a rule, by a decision of the authority that made it.|The law is repealed by a new text.
ABSCISSE|The horizontal coordinate of a point, read on the x axis.|
ABSIDE|The round part at the back of a church, behind the choir.|
ABSINTHE|A bitter, scented plant, and a very strong green drink made from it, banned in France from 1915 to 2011 in its traditional form.|
ABSTRAIT|Having no concrete or real form: an idea, a concept. In painting, non-figurative art, made of shapes and colours (Kandinsky). Abstract.|
ABSURDE|Against reason, without sense. For Camus, the absurd comes from the gap between our need for meaning and the silence of the world.|
ACACIA|A thorny tree or shrub of the African savanna, with light leaves. Also: the false acacia, whose flowers can be eaten as fritters.|
ACAJOU|A hard, precious red-brown wood used in cabinet making for furniture. Mahogany.|
ACANTHE|A Mediterranean plant with big cut leaves. Its leaf, drawn in a stylised way, decorates the top of Corinthian columns.|
ACCESSOIRE|Not essential, secondary. Also: an extra object, like a bag or a belt, or an element of a set. An accessory.|
ACCRA|The capital of Ghana, on the Gulf of Guinea.|
ACIDE|A substance with a sour taste that can eat away metals. Lemon and vinegar are acidic. Acid.|
ACROPOLE|The high town of a Greek city, built on a fortified hill. The one in Athens holds the Parthenon.|
ACROSTICHE|A poem where the first letters of each line, read from top to bottom, make a word or a name.|
ACTEUR|A person who plays a role in the theatre, cinema or on television. Figuratively: someone who takes part in something. An actor.|
ACTRICE|A woman who plays a role in a play, a film or a series. The male form is "acteur". An actress.|
ADAGE|A short, well-known saying that gives advice or a lesson from experience, passed down from generation to generation.|"He who lives will see" is an adage.
ADAGIO|A music instruction to play slowly and calmly. Also a slow piece.|
ADDIS-ABEBA|The capital of Ethiopia, high above sea level. Home of the African Union.|
ADDITION|An operation that joins numbers to find the total. Also: the bill at the restaurant. Addition.|
ADJECTIF|A word that goes with a noun to describe or specify it: a big house, an interesting book. An adjective.|
ADN|A double-helix molecule that holds the genetic instructions of every living thing. It stands for "acide désoxyribonucléique". DNA.|
ADRÉNALINE|A hormone released when you are afraid or make an effort, which speeds up the heart and prepares the body to act or flee. An "adrenaline rush" is that burst of excitement.|
ADVERBE|A word that never changes and gives details about a verb, an adjective or another adverb: quickly, very, yesterday. An adverb.|
AÉROPORT|A place built for planes to take off and land, and to receive passengers. An airport.|
AFFABLE|Kind and polite, easy to approach: welcoming everyone nicely.|
AFFRES|Great fear and violent suffering. The word is almost always plural.|He felt the agony of doubt before the exam.
AFRIQUE|The second largest continent, with 54 countries. It has the Sahara, the Nile and the savanna. It is the cradle of humankind. Africa.|
AGATE|A fine stone with striped colours, a kind of quartz. An agate marble is a marble for games.|
AGNEAU|The young of the sheep, up to one year old. Its meat is eaten at Easter. A lamb.|
AGORA|The public square of Greek cities, where people met to talk, trade and make decisions. Figuratively: a place of debate.|
AGRÉER|To accept something kindly, to find it good. You mostly see it in the polite ending of a letter.|Please accept, Madam, my best regards.
AIGLE|A large bird of prey with wide wings and sharp sight, a symbol of strength and power. An eagle.|
AIL|A bulb made of cloves, with a strong taste and smell, which flavours dishes. In stories, it keeps vampires away. Garlic.|
AIMANT|An object that attracts iron and some metals. It has a north pole and a south pole.|
AIR|A mix of gases (nitrogen, oxygen...) that we breathe. Also: a tune, or an appearance ("avoir l'air content").|
AJONC|A thorny bush with yellow flowers, very common on the moors of Brittany.|
ALAMBIC|A still: you heat a liquid, then the steam is cooled and collected. It is used to make brandy or perfume.|
ALBÂTRE|A soft, white, see-through stone that is carved into vases or small statues. "Alabaster skin" means very white skin.|
ALBATROS|A large sea bird with very long wings (up to 3.5 m), which glides for hours over oceans. Baudelaire wrote a poem about it.|
ALBUM|A collection of an artist's music tracks. Also: a book of pictures or photos.|
ALCALIN|Said of very reactive metals, like sodium, potassium or lithium, and of their compounds that make basic solutions.|
ALCHIMIE|An old practice mixing chemistry, philosophy and magic. Its aim was to turn metals into gold and find the elixir of long life. It came before modern chemistry.|
ALCÔVE|A small recess in a room where a bed is placed. Figuratively, private life.|
ALEXANDRE|Alexander the Great (356-323 BC), king of Macedonia. He conquered a huge empire as far as India before he was 33.|
ALEXANDRIN|A line of verse with twelve syllables, the great line of French classical poetry and theatre. It is split into two halves of six syllables.|
ALGÈBRE|A branch of mathematics that uses letters for unknown numbers, to solve equations.|In x + 3 = 5, we find x = 2.
ALGER|The capital of Algeria, a big Mediterranean port. Its old quarter, the Casbah, overlooks the bay. Algiers.|
ALGÉRIE|A North African country, the largest in Africa by area. Its capital is Algiers, whose old quarter is the Casbah. Algeria.|
ALGORITHME|A series of exact steps to solve a problem or do a task, like a cooking recipe. Computers run them all the time.|
ALGUE|A water plant with no roots, stems or true leaves, living in the sea or fresh water. Some are eaten (nori). Seaweed.|
ALIZÉ|A steady, soft wind that blows all year toward the equator in the tropics. Sailors used it to cross the Atlantic.|
ALLÉGORIE|A picture or story that stands for an abstract idea through people or objects. Justice with her scales is one.|
ALLEMAGNE|A large country in central Europe, whose capital is Berlin. Split in two from 1949 to 1990. Germany.|
ALLERGIE|An excessive reaction of the body to a normally harmless substance (pollen, peanut, cat hair), with sneezing and itching. An allergy.|
ALLIAGE|A mix of several metals (or a metal and another element). Steel is an alloy of iron and carbon.|
ALLIANCE|An agreement between states or people to help each other. Also: a wedding ring.|
ALLIER|A river in the Massif Central, a tributary of the Loire. Also a département in central France.|
ALLIGATOR|A reptile close to the crocodile, with a wide, rounded snout, living in freshwater in America and China.|
ALLITÉRATION|Repeating the same consonant sound in a group of words, to create a sound effect.|"Three big grey rats gnaw" repeats the sound [gr] in French.
ALMANACH|A yearly calendar that also holds useful facts: saints' days, festivals, tips, weather forecasts.|
ALOÈS|A succulent plant with thick, fleshy leaves, whose gel soothes skin, burns and sunburn.|
ALOUETTE|A small brown bird of the fields, which sings while rising straight up. Sung in the rhyme "Alouette, gentille alouette". A lark.|
ALPAGA|An animal of the Andes close to the llama, raised for its very soft and warm wool.|
ALPES|The largest mountain range in western Europe, with Mont Blanc (4,805 m), touching France, Italy, Switzerland, Austria... The Alps.|
ALSACE|A region in eastern France on the German border, known for its white wines, its sauerkraut and its half-timbered houses.|
ALTIMÈTRE|A tool that measures height above sea level, for example in a plane or a hiking watch.|
ALTO|A low woman's voice, or a string instrument a little bigger than the violin. Also: a high-voiced singer.|
ALUN|A mineral salt used as an antiseptic and to stop small bleeding, for example after shaving.|
AMANDE|The edible seed of the almond tree, rich in oil. It is used to make milk, almond paste (marzipan) and pralines.|
AMARRE|A rope that holds a boat to the quay or a buoy. "Larguer les amarres" means to set off.|
AMAZONE|The most powerful river in the world, in South America, lined by the largest rainforest. In myth: a woman warrior.|
AMBASSADE|The official representation of a country in another country, and the building that houses it. Also: a mission given to an ambassador. An embassy.|
AMBASSADEUR|A high-ranking diplomat who represents his country to a foreign state. Figuratively: someone who stands for a brand or a cause.|
AMBIGU|Can be understood in several ways, or is unclear.|
AMBIVALENT|Holding two opposite feelings or meanings at the same time.|She has mixed feelings: happy to leave, sad to leave her friends.
AMÉRIQUE|A continent west of the Atlantic, named after Amerigo Vespucci, an Italian explorer. It includes North, Central and South. America.|
AMÉTHYSTE|A purple gemstone, a kind of quartz.|
AMI|A person you are attached to through friendship, with whom you share moments and secrets. Feminine: amie. A friend.|
AMIE|A female person you share friendship with. The male form is "ami". A friend.|
AMIENS|A town in the Somme, in Picardy, known for its Gothic cathedral, the largest in France, and its macarons.|
AMMAN|The capital of Jordan.|
AMOUR|A deep feeling of affection and attachment to someone. Also: a passion for something. Love.|
AMPÈRE|The unit that measures the strength of an electric current, symbol A. The name comes from André-Marie Ampère, a French physicist.|
AMPHORE|A large ancient vase with two handles and a narrow neck, used to keep wine, oil or grain.|
AMPOULE|A glass globe with a filament that gives light when electricity passes through. Also: a blister on the skin, or a small vial. A bulb.|
ANACOLUTHE|A break in the structure of a sentence. It starts one way and ends another, against the rules of grammar. We often do it when speaking without noticing.|
ANACONDA|A huge South American snake, not poisonous, which squeezes its prey. It lives in the water of marshes.|
ANAGRAMME|A word made by changing the order of the letters of another word.|"Chien" gives the anagram "niche".
ANANAS|A tropical fruit with spiky skin and sweet yellow flesh, topped with stiff leaves. A pineapple.|
ANARCHIE|No organised power, disorder. For anarchists, on the contrary, it is a society with no boss, based on mutual help.|
ANATHÈME|A solemn condemnation by the Church. Today, to "cast an anathema" on someone is to condemn them in public.|
ANCHOIS|A small silver sea fish, eaten salted and tinned. It tops pizzas and appears in anchoïade. An anchovy.|
ANCRE|A heavy piece of iron thrown to the bottom of the water to hold a boat. "Lever l'ancre" means to set off. An anchor.|
ANDES|A long mountain range along the west of South America, from Colombia to Chile.|
ÂNE|An animal close to the horse, smaller, with long ears, thought to be stubborn, which brays. Slang: a stupid person. A donkey.|
ANÉMONE|A colourful spring flower. The sea anemone, though, is a sea animal with tentacles, fixed to rocks.|
ANESTHÉSIE|A temporary loss of feeling of pain (local) or of consciousness (general), caused by a drug, so that a patient can be operated on without pain.|
ANGERS|A town in Maine-et-Loire, in Anjou, with its fortress with striped walls and its famous Apocalypse tapestry.|
ANGINE|Swelling of the tonsils or throat, which causes pain when swallowing and fever. Tonsillitis.|
ANGLE|The opening between two lines that meet, measured in degrees. Also: the corner of a street or a piece of furniture. An angle.|
ANGOLA|A country in southern Africa, on the Atlantic, a former Portuguese colony. Its capital is Luanda.|
ANION|An atom or molecule that has gained electrons, so it has a negative electric charge.|Chloride Cl⁻ is an anion.
ANKARA|The capital of Turkey, in the middle of the country, not Istanbul, the biggest city.|
ANNECY|A town in Haute-Savoie, on a very clear alpine lake, nicknamed "the Venice of the Alps".|
ANNÉE|A period of 365 days (366 in leap years), the time the Earth takes to go around the Sun. Split into 12 months. A year.|
ANNEXION|Adding a territory to a country, often by force.|Alsace was annexed by Germany in 1871.
ANODE|The positive electrode where oxidation happens, where current enters a device.|
ANORAK|A warm, waterproof jacket with a hood, originally an Inuit garment.|
ANTENNE|A device that picks up or sends radio or TV waves. Also: a sense organ on the head of insects and crustaceans. An aerial, or antenna.|
ANTHOLOGIE|A collection of chosen texts, poems or pieces of music.|
ANTHRACITE|A very pure coal, black and shiny, that burns with little smoke. Also: a very dark grey.|
ANTILOPE|A slim plant-eating mammal with lyre-shaped or straight horns, living mostly in Africa and moving in herds. An antelope.|
ANTINOMIE|A contradiction between two ideas or two laws that both seem valid.|
ANTIQUAIRE|A dealer in old objects, furniture and works of art.|
ANTIQUITÉ|The historical period of the civilisations of Greece and Rome, until the fall of the Western Roman Empire in 476. Also: an old object. Antiquity.|
ANTONYME|A word with the opposite meaning of another.|"Hot" is the antonym of "cold".
ANVERS|A big city and port in Belgium, on the Scheldt, known for its diamond dealers and its station. Antwerp.|
APARTHEID|A system of racial separation in South Africa, from 1948 to 1991. Nelson Mandela was jailed for fighting it. The word means "separateness" in Afrikaans.|
APATHIE|No reaction, no energy and no wish: the state of someone who is not interested or moved by anything.|
APHORISME|A short, strong sentence that sums up a truth, a piece of advice or a thought.|"Know yourself" is a famous aphorism.
APLOMB|Confidence, calm in the face of difficulty. Literally: vertical direction. "D'aplomb" means upright, or in good health.|
APOLLINAIRE|Guillaume Apollinaire (1880-1918), French poet, author of Alcools and Calligrammes, friend of the cubist painters.|
APOLOGIE|A speech that defends and praises someone or something. Careful: it does not mean "sorry", unlike in English.|
APORIE|In philosophy, a logical problem with no way out: you have good arguments for two opposite conclusions.|
APOSTROPHE|The sign (') showing that a vowel was dropped: l'arbre, qu'il. Also: a sudden call to someone, or a word used to address someone.|
AQUARELLE|A transparent water-based paint, on paper. The colours blend and create delicate effects. Watercolour.|
AQUEDUC|A structure that brings water over long distances, often on a row of arches. The Romans built many, like the Pont du Gard.|
ARAIGNÉE|A small animal with eight legs that spins silk webs to catch insects. It is not an insect. A spider.|
ARBALÈTE|A weapon made of a bow fixed on a stock, which shoots bolts. More powerful than a bow, but slower to reload. A crossbow.|
ARBITRAGE|Settling a dispute by a third person chosen by both sides. In sport, the referee's job. On the stock market: a deal that profits from a price gap.|
ARBITRAIRE|Depending only on someone's whim, with no rule or reason: an arbitrary decision.|
ARBITRE|A person in charge of enforcing the rules in a match and settling disputes. A referee.|
ARBRE|A large plant with a trunk, branches and leaves or needles. It can live hundreds of years. A tree.|
ARBUSTE|A small plant with a woody stem branching from the base, shorter than a tree: lilac, rose, hazel. A shrub.|
ARC-BOUTANT|A half arch built outside a Gothic cathedral. It balances the push of the roof and holds up the walls. Notre-Dame in Paris has many.|
ARC-EN-CIEL|A bright arc with seven colours (red, orange, yellow, green, blue, indigo, violet), which appears when the sun shines during rain. A rainbow.|
ARC|A weapon that shoots arrows using a stretched string. Also: a half-circle curve (arc de triomphe, arc-en-ciel). A bow.|
ARCADE|A video game room with big coin-operated machines. Also: an arch-shaped opening in a wall or a bridge.|
ARCHIPEL|A group of islands close to one another, like Polynesia or the Azores. An archipelago.|
ARCHITECTE|A professional who designs the plans of buildings and oversees their construction. Also, figuratively: the author of a project. An architect.|
ARCHIVOLTE|A moulded band that surrounds and decorates an arch, especially the arches of a church door.|
ARDEUR|Strong energy and passion put into doing something.|
ARGENT|Money, what is used to pay. Also: a precious white metal, symbol Ag. Silver.|
ARGENTINE|A South American country of tango and the pampas, with the Andes in the west. Its capital is Buenos Aires. Argentina.|
ARGILE|A fine, greasy, waterproof earth that becomes soft with water. Used for pottery, bricks and sculpture. Clay.|
ARGON|A rare gas, colourless and inert, about 1% of the air. Used in light bulbs.|
ARGOT|The special language of a group (thieves, students, a trade...), often coded or colourful. Sometimes it enters everyday speech.|
ARISTOPHANE|An Athenian comic writer (5th-4th century BC) who made fun of powerful people in The Frogs, The Clouds or Lysistrata.|
ARISTOTE|A Greek philosopher, student of Plato and teacher of Alexander the Great. He studied logic, ethics, politics and natural science.|
ARMISTICE|An agreement that stops the fighting before a peace treaty. The one of 11 November 1918 ended the First World War.|
ARMOIRE|A large piece of furniture with doors, for storing clothes or linen. A wardrobe.|
ARMURE|A protective metal garment worn by knights in battle. Also: a knitted pattern in relief. Armour.|
ARPÈGE|A chord played note by note, going up or down, instead of all at once.|
ARQUEBUSE|An old hand-held firearm lit with a fuse. It was used between the 15th and 17th centuries.|
ARRÊT DE BUS|The place where the bus stops to pick up and drop off passengers, marked with a sign. A bus stop.|
ARRIÈRE-PAYS|The land behind a coastal region, far from the sea.|
ARRIÈRE-PLAN|The part of a picture farthest from the viewer, behind the main subject. Figuratively: what stays in the background.|
ARROSOIR|A container with a spout and a sprinkler head with holes, for watering plants. A watering can.|
ARSENIC|Chemical element number 33, very toxic. It was long used as a poison.|
ARTÈRE|A vessel that carries blood from the heart to the organs. Also: a main traffic road in a city. An artery.|
ARTHROSE|Wear of the cartilage in a joint, which causes pain and stiffness. It mostly affects older people, in the knees, hips and hands.|
ARTICHAUT|A vegetable of which you eat the base of the scaly leaves and the tender heart, which is the unopened flower of a thistle. An artichoke.|
ARTISTE|A person who makes works of art: painter, musician, sculptor, actor... An artist.|
ASCENSEUR|A cabin that goes up and down in a building so you can avoid the stairs. A lift (elevator).|
ASCÈSE|An effort of self-discipline, by going without, to grow spiritually or morally.|
ASIE|The largest and most populated of the continents, from Turkey to Japan. Asia.|
ASPERGE|A vegetable shaped like a long stem with a tip, white, green or purple, eaten in spring. Asparagus.|
ASPIRATEUR|A household device that sucks dust and crumbs from the floor, with a motor and a bag or bin. A vacuum cleaner.|
ASSEMBLÉE|A meeting of people to debate. The Assemblée nationale is the chamber of deputies.|
ASSIDU|Regular and hard-working, who is never absent: a diligent pupil.|
ASSIETTE|A flat or deep dish where you put food to eat it. A plate.|
ASSIGNATION|A legal paper given by a bailiff to call someone to a trial. We also say "assignation à résidence" (house arrest).|
ASTÉRIX|A small Gaulish warrior with a moustache, hero of Goscinny and Uderzo's comics, who resists the Romans thanks to a magic potion.|
ASTÉROÏDE|A small rocky body that goes around the Sun, mostly between Mars and Jupiter. An asteroid is thought to have wiped out the dinosaurs.|
ASTHME|A long-term illness of the airways that causes attacks of breathing trouble, with wheezing. It is treated with an inhaler. Asthma.|
ASTROLABE|An old tool to measure how high stars are in the sky. It helps you find your way, the time or the latitude. It came before the sextant.|
ASTRONAUTE|A person trained to travel in space. Called a cosmonaut in Russia, a "spationaute" in France. An astronaut.|
ASYMPTOTE|A line that a curve gets closer and closer to, but never touches.|The curve of 1/x gets close to the axes but never reaches them. They are its asymptotes.
ATACAMA|A desert in northern Chile and one of the driest in the world. Some places almost never get rain. Its clear sky attracts big observatories.|
ATAVISME|When a trait of far-off ancestors shows up again in someone. Figuratively: a behaviour inherited from the past.|
ATHÈNES|The capital of Greece, an ancient city where democracy was born, with the Acropolis and the Parthenon. The city of Pericles. Athens.|
ATLAS|A Titan of Greek myth who carried the sky on his shoulders. Also: a book of maps, and a mountain range in Morocco.|
ATMOSPHÈRE|The layer of gas around the Earth that protects us. Also: the mood of a place.|
ATOLL|A ring-shaped coral island around a lagoon. Common in the Pacific and Indian oceans.|
ATOME|The smallest particle of a chemical element: a nucleus (protons, neutrons) with electrons moving around it.|
ATRIUM|In a Roman house, a central courtyard with rooms around it, open to the sky. Today: a large glass hall in a building.|
ATTAQUANT|A player in a football, rugby or hockey team whose job is to score. A forward.|
AUBE|The time when day breaks, with the first light. Also: a priest's white garment, or a blade of a water wheel. Dawn.|
AUBERGINE|A dark purple, shiny vegetable with spongy white flesh, used in ratatouille or moussaka. Slang: a traffic warden. An aubergine.|
AUDACE|Boldness, the courage to try risky or new things. "It takes audacity".|
AUDIENCE|A court session where cases are argued. Also: the number of people watching a show, or a meeting granted by a leader.|
AUJOURD'HUI|The present day, the one we are in. A compound of "au jour d'hui", where the old word "hui" meant "this day". Today.|
AURÉOLE|A circle of light around the head of saints in religious art. Figuratively: prestige.|
AURORE|The first light of day, before sunrise. A polar aurora (northern or southern) is coloured light in the sky near the poles.|
AUSTÈRE|Severe, with no comfort or decoration: an austere way of life, an austere place.|
AUSTRALIE|A country-continent in the southern hemisphere, famous for its kangaroos, its koalas and the Sydney Opera House. Capital: Canberra. Australia.|
AUTARCIE|When a country or a group has all it needs and does not trade with the outside.|
AUTEUR|A person who wrote a book, a play or a song. Also: the one who is behind something. An author.|
AUTOBUS|A big motor vehicle that carries passengers in a town on a regular line. We usually say "bus".|
AUTOMNE|The season between summer and winter, from September to December: leaves fall. Time of the grape harvest. Autumn.|
AUTOROUTE|A fast road with several lanes, no crossings or lights, often with a toll. A motorway.|
AUTRICHE|A country in central Europe, land of the Alps and Mozart. Its capital is Vienna.|
AUTRUCHE|The biggest bird in the world (up to 2.5 m), which runs very fast (70 km/h) but does not fly. Myth: it hides its head in the sand. An ostrich.|
AVALANCHE|A mass of snow that suddenly breaks loose and rushes down a mountain slope. Figuratively: a large quantity.|
AVANT-GARDE|A new artistic or intellectual movement that is ahead of its time. In the military sense: troops marching in front.|
AVANT-PROPOS|A text at the start of a book where the author presents the work. A synonym of preface.|
AVANT-SCÈNE|The part of the stage in front of the curtain, near the audience. Also some theatre boxes.|
AVATAR|A character or picture that stands for a player or user online. In Hinduism, the incarnation of a god.|
AVENTURE|An unexpected and risky experience, full of events. Also: a story about such experiences. An adventure.|
AVIDITÉ|A burning, excessive desire to own or get something: money, food or power.|
AVIGNON|A town in Vaucluse, seat of the popes in the 14th century, with its palace and Pont Saint-Bénézet, famous for its theatre festival.|
AVION|A machine with wings and an engine that flies in the air and carries passengers or freight. A plane.|
AVOCAT|A legal professional who advises and defends clients in court. Also: a fruit with green, creamy flesh. A lawyer, or an avocado.|
AXIOME|A starting principle, accepted without proof, on which reasoning is built, especially in mathematics.|
AZOTE|A gas making up about 78% of the air, symbol N. It is used in fertilisers. Nitrogen.|
BABORD|The left side of a ship when you look forward (the right side is starboard). Its colour on charts is red. Port.|
BABOUIN|A large African monkey with a dog-like long snout, living in troops on the ground. A baboon.|
BACTÉRIE|A microscopic living thing with one cell and no nucleus. Some cause diseases, many are useful, like those in yoghurt. Bacteria.|
BAGAGE|Suitcases, bags and other things you take on a trip. Also: all your knowledge (intellectual baggage). Luggage.|
BAGDAD|The capital of Iraq, on the Tigris, founded in the 8th century and famous in the time of the Arabian Nights. Baghdad.|
BAGUE|A ring worn on the finger. The engagement ring is given as a promise of marriage.|
BAGUETTE|A long, thin loaf of bread, an emblem of France. Also: a small stick (a magic wand, a conductor's baton) or chopsticks.|
BAKOU|The capital of Azerbaijan, a port on the Caspian Sea and a big oil city.|
BALAI|A tool with a handle and bristles, to clean the floor by pushing dust. In tales, it is the witches' means of transport. A broom.|
BALANÇOIRE|A seat hung by ropes or chains that swings back and forth. Also: a seesaw plank. A swing.|
BALAYETTE|A small brush with a short handle, used with a dustpan to pick up dust. Also: a judo move that trips the opponent.|
BALCON|A platform sticking out of the front of a building, closed by a railing. In a theatre, a high gallery. A balcony.|
BALEINE|The biggest animal in the world, a sea mammal that breathes through blowholes. The blue whale is up to 30 m long. A whale.|
BALI|An island of Indonesia, nicknamed "the Island of the Gods", known for its beaches, temples and rice fields.|
BALISTE|An ancient war machine: a kind of huge crossbow that shot arrows or stones.|
BALLADE|A medieval poem with a fixed form, or a story song. Also: a romantic piece of music (Chopin's Ballades). Not the same as "balade", a walk.|
BALLON|A large ball filled with air, for playing (football, basketball, volleyball). Also: a hot-air balloon, a round wine glass. A ball, a balloon.|
BALZAC|Honoré de Balzac (1799-1850), French novelist, author of La Comédie humaine, a huge set of novels about the society of his time.|
BAMBOU|A giant plant of the grass family, with a hollow, very strong stem, which grows very fast. It is the panda's food.|
BANAL|Without originality, ordinary, found everywhere.|
BANANE|A long yellow fruit with thick skin, rich in potassium, that grows in bunches on banana trees. A banana.|
BANDIT|An outlaw who lives from theft and violence, often outside society.|
BANGKOK|The capital of Thailand, a busy big city, known for its Buddhist temples and floating markets.|
BANQUE|An institution that keeps customers' money, gives loans and manages accounts. Also: a reserve (blood bank). A bank.|
BANQUET|A big meal for a party or ceremony, with many guests.|
BANQUISE|A layer of ice formed by sea water freezing in polar regions. Pack ice.|
BAR|A sea fish with fine flesh, also called "loup". Also: a place where you drink, a counter. A unit of pressure. A sea bass, a bar.|
BARBACANE|A fortified work in front of a castle gate, to defend it better.|
BAROMÈTRE|A tool that measures air pressure and helps forecast the weather. Figuratively: a sign of public opinion.|
BAROQUE|An artistic style of the 17th century, rich in decoration, curves and movement. Figuratively: extravagant.|
BARRACUDA|A large tropical sea fish with a slim body and very sharp teeth.|
BARREAU|All the lawyers of a town, or the lawyer's profession. Also: a bar of a gate.|
BAS-FOND|An area of the sea or a river where the water is shallow. In the plural: poor, bad areas of a city.|
BAS-RELIEF|A carving that stands out a little from a flat background, like on a temple frieze.|
BASALTE|A hard, black volcanic rock from cooled lava, like the basalt columns.|
BASE|A substance that cancels acids, like soda or baking soda. Also: a foundation, or a military camp.|
BASILIC|A herb with a strong scent, an ingredient of pistou and pesto, much used in Italian and Provençal cooking. Basil.|
BASKET|A team sport where you throw a ball into a basket hung at 3.05 m. Also: a sports shoe. Basketball.|
BASSE-COUR|The part of a farm where poultry and rabbits are raised: hens, ducks, geese. A farmyard.|
BASSE-FOSSE|A deep, dark cell dug under a castle, where prisoners were locked up.|
BASSINE|A large, round, shallow basin, for washing or cooking (jam).|
BASSON|A woodwind instrument with a double reed and a deep sound, like a big tube folded in two. A bassoon.|
BASTILLE|A fortress-prison in Paris, taken by the people on 14 July 1789, the event that symbolises the Revolution and Bastille Day.|
BASTINGAGE|A railing around the deck of a ship, so that people do not fall into the water.|The passengers lean on the rail to see the port.
BASTION|A fortification that sticks out from a wall. Figuratively: something that strongly defends a cause.|
BATAILLE|A large-scale fight between two armies. Also: a fierce struggle, like a pillow fight. A battle.|
BATEAU|A vehicle that floats and travels on water: sailing boat, ferry, barge. A boat.|
BATTERIE|A device that stores electric energy to give it back later. In music: the drums of a band.|
BAUDELAIRE|Charles Baudelaire (1821-1867), French poet, author of The Flowers of Evil. He influenced all modern poetry.|
BAUXITE|A red rock from which aluminium is made. Its name comes from Les Baux-de-Provence, where it was found.|
BAYONNE|A town in the French Basque Country, known for its ham, its chocolate and its festivals. The bayonet was invented there.|
BEAU-FRÈRE|The husband of your sister, or the brother of your spouse. Also said of the husband of your spouse's sister. A brother-in-law.|
BÉCASSE|A forest bird with a very long straight beak, shy and nocturnal, sought by hunters. A woodcock.|
BÊCHE|A garden tool with a flat blade and a straight handle, pushed into the soil with the foot to turn it. A spade.|
BEFFROI|A town tower (mostly in northern France and Belgium) that held the alarm bell and a lookout. It shows the freedom of medieval towns. Several are UNESCO sites.|
BÉGONIA|An ornamental plant with uneven leaves and coloured flowers, grown in pots.|
BEIGNET|A piece of batter, often filled (fruit, vegetables), dropped in hot oil. The carnival fritter is sweet.|
BELETTE|A small meat-eating animal with a very long body and brown and white fur. It hunts voles.|
BELGIQUE|A country in north-west Europe, next to France. Capital: Brussels, also the seat of the European Union. Belgium.|
BELGRADE|The capital of Serbia, where the Sava and the Danube meet.|
BÉLIER|The male sheep, with big spiral horns. Also: a war machine to break down doors, and a zodiac sign. A ram.|
BELOTE|A very popular French card game, played two against two with 32 cards. "Belote-rebelote" rewards the king and queen of trumps.|
BÉRET|A round, flat hat with no brim, of felt or wool. Typical of the Basque Country and a traditional symbol of the Frenchman. A beret.|
BERNE|The federal capital of Switzerland, a medieval town on the Aare, with a bear pit. Bern.|
BÉRYL|A mineral (beryllium aluminium silicate). The emerald and the aquamarine are kinds of beryl.|
BESANÇON|The main town of the Doubs, in Franche-Comté, birthplace of Victor Hugo and the Lumière brothers, a watchmaking city.|
BESTIAIRE|A medieval book that describes animals, real or imaginary, and their moral meaning.|
BÉTON|A building material that mixes cement, sand, gravel and water, and hardens as it dries. Concrete.|
BETTERAVE|A red or yellow root with a sweet taste. It is eaten in salads and also used to make sugar. A beetroot.|
BEURRE|A yellow fat taken from milk cream by churning. You spread it or melt it in cooking. Butter.|
BEYROUTH|The capital of Lebanon, a big Mediterranean port.|
BIARRITZ|A seaside resort in the Basque Country, on the Atlantic, known for surfing and its beaches.|
BIBELOT|A small decorative object put on a piece of furniture, not worth much.|
BIBLIOTHÈQUE|A place where you can read or borrow books. Also: a piece of furniture with shelves for them.|
BIENFAIT|An act that helps someone, or a positive effect of something: the benefits of sport.|
BIÈRE|An alcoholic drink made by fermenting grain (barley) flavoured with hops. Beer.|
BIJOU|A precious ornament: a ring, a necklace, a bracelet. A "bijou" also means something very well done. A jewel.|
BILAN|An accounting document that sums up a company's position (what it owns and owes). Also: the result of a period or event. A balance sheet.|
BILLARD|A game where you hit balls with a cue on a table covered with green cloth, with six pockets (pool) or none. Billiards.|
BILLET|A ticket that gives the right to travel or enter (train ticket, cinema ticket). Also: paper money, or a short message. A ticket, a banknote.|
BINAIRE|A number system with only two digits, 0 and 1. It is the basic language of computers.|
BIOGRAPHIE|The story of a person's life, written by someone else. When the person writes it, it is an autobiography. A biography.|
BIOLOGIE|The science of living things: the study of living beings, how they work and how they evolve. Biology.|
BIOMASSE|All living matter, or waste of plant or animal origin, used to make energy.|
BIRMANIE|A country in Southeast Asia, also called Myanmar, between India and Thailand.|
BISCUIT|A dry, crunchy cake that keeps well. Also: unglazed porcelain. A biscuit.|
BISON|A big wild bovine with hunched shoulders and a massive head, which lived in herds on the American prairies.|
BLAIREAU|A stocky night animal with a black and white striped face that lives in a burrow. Also: a shaving brush. In English: a badger.|
BLÂME|A strong reproach. Also: a disciplinary penalty.|
BLANC|The colour of snow and milk. Also: an empty space in a text. White.|
BLASON|A set of signs and shapes that make up the coat of arms of a family or a town, drawn on a shield.|
BLEU|The colour of the sky on a clear day and of the sea. Also: a bruise (avoir un bleu). Blue.|
BLEUET|A blue flower of wheat fields, in the heart of the plain. In France, a symbol of remembrance for veterans on 11 November. A cornflower.|
BLOCUS|Surrounding a country or a city to cut off all supplies. Napoleon ordered the "Continental Blockade" against England.|
BLOUSON|A short, loose jacket, tight at the waist, often of leather or thick cloth.|
BOCAL|A glass container with a wide opening and a lid, to keep food or fish. A jar.|
BOGOTA|The capital of Colombia, more than 2,600 m high in the Andes.|
BOIS|The hard material from the trunk and branches of trees. Also: a small forest. Wood.|
BOISSON|A liquid you swallow to quench your thirst: water, juice, soda, tea, wine. A drink.|
BOLCHEVIK|A Russian revolutionary from Lenin's group, who took power in 1917. The word means "majority" in Russian.|
BOLIVIE|A South American country with no coast, in the Andes, where La Paz is the seat of government.|
BONBON|A small sweet treat, hard, soft or jelly, that you suck or chew. A sweet (candy).|
BONHEUR|A state of deep satisfaction, lasting joy. Also: luck ("porter bonheur", to bring luck). Happiness.|
BONNE FOI|Sincerity, no intention to deceive. "De bonne foi" means sincerely believing you are in the right.|
BONNET|A wool or cloth cap that covers the head and sometimes the ears, against cold. Also: part of a bra. A woolly hat.|
BORDEAUX|A big river port in the Gironde, on the Garonne. Called "the Port of the Moon" because of the river's shape, it is the capital of wine.|
BORE|Chemical element number 5 (symbol B). It is found in boric acid, heat-proof glass and some fertilisers.|
BORNÉO|The third largest island in the world, shared by Indonesia, Malaysia and Brunei. It has rainforest and orangutans.|
BOSS|In a video game, a powerful enemy you must beat at the end of a level. Also: the chief.|
BOTSWANA|A country in southern Africa with no coast, famous for the Okavango delta and its elephants. Its capital is Gaborone.|
BOTTE|A high shoe that covers the foot and leg, often of rubber or leather. Also: a bunch of flowers or vegetables. A boot.|
BOUCHE|The opening of the face, with teeth and tongue, used to eat, speak and breathe. A mouth.|
BOUCHER|A shopkeeper who prepares and sells meat. A butcher.|
BOUCLE|A ring to fasten a belt or shoes. Also: a curl of hair, or a curve closed on itself. A buckle, or a loop.|
BOUCLIER|A defensive weapon held in front of you to block blows. Figuratively: something that protects. A shield.|
BOUGIE|A cylinder of wax with a wick, which gives light as it burns. Also: a part of a petrol engine that lights the mix. A candle.|
BOUILLOIRE|A container with a spout, used to heat water for tea, coffee or herbal tea. A kettle.|
BOUILLON|A liquid made by cooking meat or vegetables in water. Also: the bubbles of a boiling liquid. Broth.|
BOULANGER|A craftsman who makes and sells bread, baguettes and pastries. A baker.|
BOULEAU|A tree with white bark that peels in thin strips, with light, trembling leaves. A birch.|
BOUQUETIN|A wild mountain goat, the male with big curved horns, seen in the Alps. An ibex.|
BOURDON|A big hairy insect close to the bee. Also: a big, deep-sounding bell, or a printing error (a missing word). A bumblebee.|
BOURGADE|A small town, a big village or a small country town.|
BOURGEOIS|In the Middle Ages, a town dweller who lives from trade; today, a well-off person with traditional values.|
BOURGEOISIE|The social class of town people who live from trade, industry or professions. It gained importance after the French Revolution.|
BOURRASQUE|A sudden, strong gust of wind, often with rain, that does not last long.|
BOURSE|A market where shares and financial securities are bought and sold. Also: a small purse, or financial help for students. The stock exchange, a grant.|
BOUSSOLE|A tool with a magnetic needle that always points to magnetic north, for finding your way. A compass.|
BOUTEILLE|A container with a narrow neck (glass or plastic) that holds drinks. A bottle.|
BOUTON D'OR|A small wild meadow flower with bright, shiny yellow petals that grows in spring. It is poisonous to cattle. A buttercup.|
BOUTON|A small round piece used to fasten a garment. Also: a pimple, a flower bud, or a control on a device. A button.|
BOUVREUIL|A small woodland bird, with a bright red belly in the male and a black cap.|
BOXE|A combat sport where two opponents hit each other with their fists, in gloves, over rounds. Boxing.|
BRAS|The limb of the body that goes from the shoulder to the hand, with the elbow in the middle. An arm.|
BREBIS|The female sheep, which gives wool, milk and lambs. Sheep cheese: Roquefort. A ewe.|
BRÉSIL|The largest country in South America, the only one where Portuguese is spoken. Rio Carnival; capital: Brasília. Brazil.|
BREST|A big port in Finistère, in Brittany, a base of the French navy, at the western end of France. Rebuilt after the war.|
BRETAGNE|A region in western France, famous for its coasts, menhirs, crêpes and Celtic culture. Brittany.|
BRETELLE|An elastic strap over the shoulders that holds up trousers. Also: a road section that links two roads.|
BRIÈVETÉ|The quality of being short, in time or in words.|
BRIGANTIN|An old two-masted sailing ship, fast and easy to steer, used by pirates among others.|
BRIOCHE|A soft, sweet pastry made of risen dough, eggs and butter.|
BRISE|A light, soft wind, like the one that blows from the sea to the land during the day. A breeze.|
BROCHET|A large freshwater fish, a hunter, with a long duck-bill snout and many teeth. It is fished in rivers. A pike.|
BROCHETTE|A small stick on which you thread pieces of meat or vegetables to grill them. A skewer.|
BROCOLI|A green vegetable that looks like a small tree, from the cabbage family. Rich in vitamins. Broccoli.|
BRONCHE|A tube that brings air from the windpipe to each lung, and splits into finer tubes. Bronchitis is its swelling.|
BRONZE|An alloy of copper and tin, which gave its name to the Bronze Age. Used for statues and bells.|
BROSSE|A tool with bristles to clean, comb or paint: toothbrush, hairbrush. A brush.|
BROUETTE|A small cart with one wheel and two handles, pushed to carry earth or materials. A wheelbarrow.|
BROUILLARD|A very low cloud made of fine water droplets, which reduces visibility. Fog.|
BRUGES|A town in Flanders (Belgium) with canals and medieval fronts, nicknamed "the Venice of the North".|
BRUIT|An unpleasant or loud sound that bothers. Also: a rumour going round. Noise.|
BRUXELLES|The capital of Belgium and seat of the European Union, in the middle of the country. Famous for its Manneken Pis and its waffles. Brussels.|
BRUYÈRE|A small bush of moors with little pink or purple flowers. A "bruyère" pipe is made from its root.|
BUCOLIQUE|About the quiet country life of shepherds.|A pastoral landscape of fields and streams.
BUDAPEST|The capital of Hungary, formed by Buda and Pest, on each side of the Danube.|
BUDGET|A forecast of the income and spending of a household, company or state over a period. A budget.|
BUFF|In a video game, a short bonus or an upgrade for a character. The opposite is nerf.|
BUFFLE|A massive bovine of Asia or Africa, with curved horns, sometimes used for field work. Mozzarella is made from its milk. A buffalo.|
BUG|A flaw in a program that makes it work badly. The English word means "insect".|
BUISSON|A clump of close shrubs, sometimes thorny, like brambles. A bush.|
BULGARIE|A Balkan country on the Black Sea. Its capital is Sofia.|
BUS|A big motor vehicle that carries many passengers on a regular line in a town. Short for "autobus".|
BUSARD|A bird of prey of plains and marshes. It flies low and hunts small rodents and birds.|
BUSTE|A sculpture of the head and upper chest. Also: a woman's chest. A bust.|
BUT|An aim you target. In sport, a point scored by sending the ball into the goal. Also: the goal itself. A goal.|
BYZANCE|An ancient Greek city that became Constantinople and then Istanbul. It gave its name to the Byzantine Empire, heir of the eastern Roman Empire.|
CABESTAN|A winch with an upright axis, used on a ship to lift the anchor or pull heavy ropes.|
CACAHUÈTE|The seed of a plant that grows underground, sold roasted and salted, snacked on with drinks. Also: peanut butter. A peanut.|
CACHALOT|A large whale with a square head that dives very deep to hunt squid. It has teeth on its lower jaw.|
CACTUS|A fleshy plant of dry regions, covered with spines, which stores water in its stem.|
CADASTRE|A public register that describes each piece of land in a town (map, size, owner). It is used to work out the land tax.|
CADEAU|An object you give someone to please them, at Christmas, for a birthday... A gift.|
CAEN|A town in Normandy where William the Conqueror lived and had an abbey built. It has the Peace Memorial.|
CAFARD|A flat brown insect with a shiny body, living in dark, damp places, and invading kitchens. Slang: "avoir le cafard" means to feel sad. A cockroach.|
CAFÉ CRÈME|A hot drink made of coffee and milk, served in a tall glass or a cup.|
CAFÉ NOIR|Coffee served with no milk or cream, with or without sugar. Black coffee.|
CAFÉ|A hot, bitter drink made from roasted seeds of the coffee plant. Also: a place where you drink. Coffee, a café.|
CAFETIÈRE|A device that makes coffee by passing hot water through ground coffee. Also: a container for serving coffee. A coffee maker.|
CAHIER|Sheets bound in a cover, for writing or drawing, mostly at school. A notebook.|
CAILLE|A small, stocky bird of the partridge family, raised for its meat and eggs. "Mignonne comme une caille" means very cute. A quail.|
CAIMAN|A reptile close to the crocodile, from Central and South America.|
CALAMAR|A long sea mollusc with ten arms with suckers, eaten in fried rings or stuffed. Also spelled "calmar". Squid.|
CALAME|A reed cut to a point, used as a pen in ancient times and in the East to write with ink.|
CALCAIRE|A rock made of calcium carbonate, often white. It leaves limescale in kettles. Limestone.|
CALCITE|A mineral made of calcium carbonate, the main part of limestone and marble.|
CALCIUM|A mineral essential to bones and teeth, plentiful in milk and dairy products.|
CALCUL|An operation on numbers: addition, subtraction, multiplication, division. Also: a stone formed in an organ (kidney stone). A calculation.|
CALE|The lower part of a boat, where cargo is stored. Also: a wedge slipped under something to steady it.|
CALLIGRAMME|A poem whose letters are placed to form a picture linked to its subject (a tower, rain...). Apollinaire made them famous.|
CALME|No agitation or noise. Also: cool-headedness, self-control. Calm.|
CALORIE|A unit of energy supplied by food. An excess of unused calories is stored as fat.|
CAMBODGE|A country in Southeast Asia where the temples of Angkor stand. Capital: Phnom Penh. Cambodia.|
CAMÉE|A fine stone with several coloured layers, cut in relief: the picture stands out in light colour on a dark background. Used for brooches and jewels.|
CAMÉLÉON|A reptile with moving eyes that can change colour and catches prey with its tongue. Figuratively: a person who changes opinion with the situation. A chameleon.|
CAMÉLIA|A bush with lovely pink, red or white flowers, blooming in winter or spring. "La Dame aux camélias" is a novel by Dumas fils.|
CAMÉRA|A device that records moving pictures: in cinema, on TV, for surveillance, or on a phone. A camera.|
CAMILLE|Camille Claudel (1864-1943), a French sculptor, student and partner of Rodin, and then an artist in her own right.|
CAMION|A big motor vehicle to carry heavy goods. A lorry (truck).|
CAMPER|In a shooting game, staying hidden in the same place to surprise opponents instead of moving.|
CAMUS|Albert Camus (1913-1960), French writer, author of The Stranger and The Plague. Nobel Prize in Literature in 1957.|
CANADA|The second largest country in the world, in North America. Its maple leaf is its emblem. Capital: Ottawa.|
CANAPÉ|A long, comfortable seat for several people. Also: a small topped toast served as a nibble. A sofa.|
CANARD|A bird with a flat bill and webbed feet, which swims and quacks. Also: a false news story, or a sugar lump dipped in coffee. A duck.|
CANARI|A small ornamental bird with yellow feathers, raised for its song, from the Canary Islands. A canary.|
CANDEUR|A purity of soul that makes someone naive and sincere, who does not suspect evil.|
CANICULE|A period of very strong heat, lasting several days, day and night. The word comes from Canicula, the "little dog", Latin name of the star Sirius. A heatwave.|
CANNELLE|A brown spice from the bark of a tree, sold in sticks or powder. It flavours pastries and mulled wine. Cinnamon.|
CANNES|A town on the Riviera, famous for its film festival, with the Palme d'Or, each May.|
CANTATE|A piece of music for one or more voices with an orchestra, often religious. Bach wrote more than two hundred.|
CANYON|A deep valley with steep sides, cut by a river into a plateau. The Grand Canyon is in the United States.|
CAP|A point of land that sticks out into the sea. Also: the direction followed by a boat, or a vocational diploma (CAP). A cape.|
CAPITAL|A sum of money invested or lent, which earns interest. Also: very important, or the main city (capitale).|
CAPITALISME|An economic system based on private ownership of businesses and the search for profit, where prices are set by the market.|
CAPRICE|A sudden, short wish, often without reason. Also: a child throwing a tantrum, and a free-form piece of music. A whim.|
CAPTEUR|A device that measures a quantity (temperature, light, movement) and turns it into an electric signal. Your phone has several. A sensor.|
CAPUCINE|An orange, yellow or red flower whose leaves and flowers are eaten in salads, with a peppery taste. A nasturtium.|
CARACAS|The capital of Venezuela, surrounded by mountains.|
CARAFE|A glass container with a narrow neck and no handle, for serving water or wine at the table. A jug.|
CARAMEL|Sugar heated until golden and brown, used to coat desserts. Also: a soft sweet.|
CARAVELLE|A light, fast sailing ship of the 15th century, used by great explorers like Christopher Columbus.|
CARBONE|A chemical element, symbol C, found in all living things. Diamond and graphite are pure forms of it. Carbon.|
CARBURANT|A fuel that feeds an engine: petrol, diesel, ethanol, hydrogen.|
CARCASSONNE|A town in the Aude, famous for its fortified medieval city, a UNESCO World Heritage site.|
CARDIFF|The capital of Wales, a port on the Irish Sea.|
CARDIOLOGUE|A doctor who specialises in the heart and blood vessels.|
CARÈNE|The part of a boat's hull under water. To "careen" a boat is to clean and repair it.|
CARILLON|A set of tuned bells that play tunes. Also: a clock that strikes the hours with a tune.|
CAROTTE|A crunchy orange root, rich in vitamin A, eaten raw or cooked. Rabbits love it. A carrot.|
CARPE|A freshwater fish living in ponds or rivers, with golden scales. "Muet comme une carpe" means very silent. A carp.|
CARRÉ|A shape with four equal sides and four right angles. In maths, the square of a number is that number times itself. A square.|
CARREFOUR|A place where several roads cross. Figuratively: a meeting point. A crossroads.|
CARTABLE|A rigid or soft bag carried by schoolchildren for their books and notebooks. A school bag.|
CARTHAGE|An ancient city founded by the Phoenicians near today's Tunis, a great rival of Rome. Rome destroyed it in 146 BC.|
CARTOUCHE|A decorated frame around a text. In ancient Egypt, an oval around a pharaoh's name. Another meaning: a case for ammunition.|
CASABLANCA|The biggest city in Morocco, an Atlantic port, with a huge mosque, Hassan II's. Also the title of a famous film.|
CASCADE|A natural waterfall, when a stream drops from a height. Figuratively: a quick series of events.|
CASQUE|A hard head covering that protects the head (motorbike, building site, bike). Also: a device with earphones for listening to music. A helmet, headphones.|
CASQUETTE|A cap with a peak, of soft cloth, to protect from the sun. A cap.|
CASSATION|The highest court in France. The Court of Cassation does not judge the facts again; it checks that the law was applied correctly.|
CASSE-CROÛTE|A light, quick meal eaten on the go. Originally, something to "break the crust" of the bread.|
CASSE-PIEDS|A boring, annoying person who disturbs you. Also said of a tiring situation. A pain in the neck.|
CASSE-TÊTE|A very hard problem to solve; a puzzle or logic game. Literally, a weapon.|
CASSEROLE|A round, deep kitchen pot with a handle, for cooking food in water or a sauce. A saucepan.|
CASSIOPÉE|A W-shaped or M-shaped constellation in the northern sky. In myth, a proud queen of Ethiopia.|
CASSOULET|A slow-cooked dish of white beans, Toulouse sausage, duck confit and pork. A speciality of the south-west.|
CASTOR|A water rodent with a flat tail that builds dams by cutting down trees with its teeth. Also: a star in Gemini. A beaver.|
CATACOMBES|Underground tunnels where the dead were buried, like in Rome or Paris.|
CATALYSEUR|A substance that speeds up a chemical reaction without being used up. Figuratively: something that starts or speeds up a change.|
CATAPULTE|An ancient war machine that threw heavy objects. Also: a device that launches a plane from an aircraft carrier. A catapult.|
CATHARSIS|A cleansing of emotions (fear, pity) that a tragedy brings to the audience, according to Aristotle. Today: emotional relief.|
CATHODE|The negative electrode of a device, where current leaves.|
CAUCASE|A mountain range between the Black Sea and the Caspian Sea, which traditionally separates Europe and Asia.|
CAUSTIQUE|Criticising with irony and bite. In chemistry: able to burn or eat away.|
CAUTION|A guarantee given by someone who promises to pay in place of another person if they do not. Also: a deposit left as a guarantee, like for a flat.|
CAVE|A room under a house, in the basement, where you keep bottles or supplies. A cellar.|
CAVERNE|A large natural hollow in rock, open to the outside. Prehistoric people took shelter in it. A cave.|
CÈDRE|A large, majestic conifer with scented, very resistant wood. The cedar of Lebanon is the country's symbol.|
CEINTURE|A band of leather or cloth tightened at the waist. In judo, a coloured band that shows the level. A belt.|
CÉLERI|A vegetable whose stalks (celery) or root (celeriac) are eaten, with an aniseed taste.|
CÉLÉRITÉ|Great speed in acting or doing something.|
CELLULE|The smallest living unit: every living thing is made of cells. Also: a small room in a prison, a monastery or a hive.|
CELLULOSE|A substance that forms the wall of plant cells. It is the main part of wood, cotton and paper.|
CENDRIER|A small container where you put ashes and cigarette butts. An ashtray.|
CÉNOTAPHE|A tomb built in memory of a dead person, but without the body inside.|
CENTRALE|A plant that produces electricity: nuclear, thermal, hydro or solar. A power station.|
CERBÈRE|A monstrous three-headed dog that guarded the entrance of the Underworld in Greek myth. By extension: a strict guard.|
CERCLE|A closed curved line whose points are all at the same distance from the centre. Also: a group of people. A circle.|
CERF-VOLANT|A toy made of cloth stretched on a frame, held by a string and flown by the wind. Also: a big insect with long jaws. A kite, a stag beetle.|
CERF|A large forest mammal whose male has antlers that fall and grow back each year. The female is the doe. A deer.|
CERISE|A small red stone fruit with a long stalk, from the cherry tree, ripe in summer. A cherry.|
CERVANTÈS|Miguel de Cervantes (1547-1616), Spanish writer, author of Don Quixote.|
CERVEAU|An organ protected by the skull, which controls the body and lets us think, feel and remember. The brain.|
CÉSAR|Julius Caesar (100-44 BC), Roman general and politician, who conquered Gaul. He was killed on the Ides of March (15 March). Also: a French film award.|
CÉVENNES|Mountains in the south-east of the Massif Central, with narrow valleys, famous for the Camisard war and for Stevenson.|
CEYLAN|The old name of Sri Lanka, the island south of India. It gave its name to a famous tea.|
CÉZANNE|Paul Cézanne (1839-1906), French painter from Provence, a forerunner of cubism, famous for still lifes and Mont Sainte-Victoire.|
CHACAL|A wild animal close to the wolf, which eats prey and dead animals, from Africa and Asia. A jackal.|
CHAISE|A seat with a back and no arms, for one person. A chair.|
CHALEUR|Energy that raises temperature, or the feeling of hot. Figuratively: warmth, enthusiasm. Heat.|
CHALUTIER|A fishing boat that drags a large bag-shaped net, the trawl, along the bottom or in mid-water. A trawler.|
CHAMBELLAN|A court officer in charge of the king's room, and later of rules and ceremonies.|
CHAMBÉRY|A town in Savoy, old capital of the dukes of Savoy, at the gates of the Alps.|
CHAMBRANLE|The frame around a door, a window or a fireplace.|
CHAMEAU|A large desert animal with two humps (the dromedary has only one), which can go a long time without drinking. A camel.|
CHAMOIS|A nimble mountain antelope with small curved horns, living in the Alps and Pyrenees. Also: a soft leather for wiping.|
CHAMP|Land that is farmed or meant for farming. Also: a field of activity (research field). A field.|
CHAMPAGNE|A sparkling white wine made in Champagne, in north-east France, served at parties. Only wine from this region has the name.|
CHAMPIGNON|A living thing that is neither a plant nor an animal, like the porcini or the chanterelle. Careful: some are deadly, never pick them without an expert.|
CHAMPION|The winner of a sports competition. Also: an outstanding person in a field. A champion.|
CHANCE|A lucky event: being in the right place at the right time without looking for it. Synonym: luck.|
CHANCELIER|A high official, a minister. In Germany and Austria, the head of government.|
CHANDELIER|A holder with several arms for candles. Also: a candle maker.|
CHANOINE|A priest who is a member of the "chapter" that helps the bishop of a cathedral.|
CHANT|A melody made with the voice. Also: a way of singing, or a bird's call. Singing, song.|
CHANTEUR|A person who sings, as a job or for pleasure. A singer.|
CHANTILLY|Sweetened whipped cream, which tops cakes and strawberries. Also a town in the Oise, famous for its castle.|
CHAPEAU|A head covering with or without a brim, worn on the head. Figuratively: "Chapeau!" means well done. A hat.|
CHAPITRE|Each of the main parts of a book, often numbered and titled. Figuratively: a period of life. A chapter.|
CHARBON|A black, burnable rock from fossilised plants, used as energy. Also: charcoal for the barbecue. Coal.|
CHARCUTERIE|All the products made from pork: ham, sausage, pâté, rillettes. Also: the shop that sells them. Cold meats.|
CHARENTE|A river in western France that flows into the Atlantic. It gives its name to two départements and to the cognac region.|
CHARLEMAGNE|A king of the Franks who became emperor of the West, crowned in Rome in the year 800. He founded schools and reformed the administration.|
CHARME|A tree of our forests with toothed leaves and a ridged trunk, close to the hazel. Also the French word for "charm".|
CHARNIÈRE|A metal part with two joined sections, which lets a door or a lid turn. Figuratively: a time of change. A hinge.|
CHARTE|A basic text that sets rights or rules, like the rules of a forum. In the Middle Ages, a written deed that grants rights. A charter.|
CHARTRES|A town in Eure-et-Loir, famous for its Gothic cathedral and blue stained glass. A labyrinth is drawn on the floor of the nave.|
CHAT BOTTÉ|A tale by Charles Perrault where a clever cat in boots makes the fortune of his young master, a miller's son. Puss in Boots.|
CHAT|A small house cat that purrs, hunts mice and stretches in the sun. Its young is the kitten. A cat.|
CHÂTAIGNIER|A large tree that gives sweet chestnuts. Not the same as the horse chestnut, whose conkers cannot be eaten.|
CHÂTEAU|A large fortified home in the Middle Ages, a lord's residence, or later a large palace (Versailles). "Château de cartes" means fragile. A castle.|
CHÂTELAIN|A lord who owned a castle in the Middle Ages, or the owner of a castle.|
CHAUFFEUR|A person who drives a vehicle, like a bus or taxi. Also: a person employed to drive a car. A driver.|
CHAUSSETTE|A garment that covers the foot and lower leg, worn inside shoes. A sock.|
CHAUSSURE|A piece of clothing worn on the feet: trainer, boot, loafer, sandal. A shoe.|
CHEMISE|An upper-body garment with sleeves and a collar, buttoned at the front. A shirt.|
CHÊNE|A large tree with hard wood, lobed leaves and acorns. It sometimes lives more than 500 years. An oak.|
CHENILLE|The larva of a butterfly, with a soft body in rings, which later becomes a chrysalis. Also: a soft fabric, or a vehicle with tracks. A caterpillar.|
CHEVAL|A large animal with a mane and hooves, tamed long ago for riding, pulling and racing. Its female is the mare. A horse.|
CHEVALET|A three-legged stand on which the painter rests his canvas. Also: the part of a violin that holds up the strings. An easel.|
CHEVALIER|A medieval nobleman, a soldier on horseback who followed a code of honour: chivalry. Also: a member of an order (knight of the Legion of Honour). A knight.|
CHEVEU|A hair that grows on a human head. We have about 100,000.|
CHÈVRE|A farm animal that gives milk used to make cheese. The male is the billy goat, its young the kid. A goat.|
CHEVREUIL|A small deer of our forests, with red or brown fur, whose male has small antlers. Its young is the fawn. A roe deer.|
CHEZ-SOI|The place where you live, your own home, which you see as yours. "To feel at home".|
CHIEN|A pet that barks, descended from the wolf. It is called "man's best friend". There are hundreds of breeds. A dog.|
CHIFFRE|A sign used to write numbers: 0, 1, 2, 3, 4, 5, 6, 7, 8, 9. Also: an amount. A digit.|
CHILI|A South American country, very long and narrow, between the Andes and the Pacific Ocean. Capital: Santiago. Not the same as the spicy dish "chili". Chile.|
CHIMÈRE|A monster from myth, a mix of lion, goat and snake. Figuratively: an impossible dream, an illusion.|
CHIMÉRISME|When one person has cells or tissues with different genetic origins, for example after a transplant.|
CHIMIE|The science that studies what matter is made of and how it changes, the reactions between substances. Chemistry.|
CHIMPANZÉ|A large African ape very close to humans (98% of genes in common), which can use tools.|
CHINCHILLA|A small rodent of the Andes with extremely soft, thick fur.|
CHINE|The most populated country in Asia with 1.4 billion people, home of the Great Wall. Capital: Beijing. China.|
CHIPS|Thin slices of potato, fried and salted, to snack on. An English word meaning "shavings". Crisps.|
CHIRURGIE|Care that involves operating on the body with instruments: removing, repairing or replacing an organ. Surgery.|
CHLORE|A greenish, very reactive gas, symbol Cl. It disinfects pool water and is part of table salt (sodium chloride). Chlorine.|
CHOCOLAT|A food made from ground, sweetened cocoa beans, as a bar or a drink. Chocolate.|
CHOLESTÉROL|A fat found in the blood, useful in small amounts. Too much can block the arteries. Cholesterol.|
CHÔMAGE|The situation of people with no job who are looking for work. Also: the benefit paid to the unemployed. Unemployment.|
CHORALE|A group of people who sing together, often in several voices.|
CHORIZO|A Spanish sausage spiced with paprika, orange-red.|
CHOU-FLEUR|A vegetable with a big white head made of small florets, from the cabbage family. Cooked as a gratin, purée or steamed. Cauliflower.|
CHOU|A vegetable with leaves packed in a ball (white cabbage, red cabbage, Brussels sprout). Also: a pet name ("mon chou"), or a pastry (cream puff). A cabbage.|
CHOUCAS|A small grey and black crow that nests in chimneys, cliffs or bell towers.|
CHOUCROUTE|White cabbage cut thin and fermented in salt water, served hot with cold meats. An Alsatian speciality. Sauerkraut.|
CHOUETTE|A small night bird of prey, with round, fixed eyes and no ear tufts (unlike the eagle owl). Slang: great. An owl.|
CHROMOSOME|A small rod in the nucleus of cells, made of coiled DNA, that carries genes. Humans have 46, or 23 pairs.|
CHRONOMÈTRE|A very precise watch. In the 18th century, sea chronometers helped sailors find their longitude, by keeping the time of the port they left.|
CHYPRE|An island in the eastern Mediterranean, split between a Greek part and a Turkish part. Cyprus.|
CIBORIUM|A stone or wooden canopy over an altar. Also the vessel that holds the communion hosts.|
CIBOULETTE|A herb with thin hollow green stems and a mild onion taste. It is cut over omelettes and salads. Chives.|
CIDRE|A sparkling alcoholic drink made by fermenting apple juice. A speciality of Brittany and Normandy. Cider.|
CIGALE|An insect with clear wings whose male makes a shrill song in summer. In the fable, she sings all summer instead of storing food. A cicada.|
CIGOGNE|A large wading bird with a red beak, nesting on roofs and church towers in Alsace. In stories, it brings babies. A stork.|
CIMENT|A grey powder that, mixed with water, sand and gravel, hardens into concrete. Cement.|
CINABRE|A bright red mercury ore, once used as a pigment (vermilion).|
CINÉMA|The art of filming stories in moving pictures. Also: a hall where you see films on a big screen. Cinema.|
CINTRE|A shoulder-shaped support to hang a garment in a wardrobe. Also: the curve of an arch. A coat hanger.|
CIPRÈS|A slim, flame-shaped conifer, common in hot countries and cemeteries. A cypress.|
CIRCUIT|A closed path that electric current follows. Also: the route of a car race, or a tourist trip.|
CITOYEN|A person who has rights and duties in their country (voting, paying taxes). Originally, a city dweller. A citizen.|
CITOYENNETÉ|The status of a person who has rights (to vote, to be protected) and duties (to obey the law, to pay tax) in their country.|
CITRON|A yellow citrus fruit, very sour, rich in vitamin C. Also: a bright yellow colour. A lemon.|
CITROUILLE|A big orange squash with soft flesh, the symbol of Halloween. In the tale, Cinderella uses it as a coach. A pumpkin.|
CLAIRVOYANT|Who understands what is going on and foresees what will happen, who sees things as they are. Also: who sees the future.|
CLAN|A group of players united in an online game. Originally, a group of Scottish or Irish families under one chief.|
CLAP|A hinged board snapped at the start of a take to match sound and picture. Also called a clapperboard. The end cry: "That's a wrap!".|
CLARINETTE|A woodwind instrument with a single reed, with a warm, round sound, used in jazz and classical music. A clarinet.|
CLASSE|A group of students who study together; the room where they study. Also: a category or level (social class, first class). A class.|
CLAUSE|A specific condition of a contract or treaty, which sets a rule.|
CLAVECIN|A keyboard instrument, ancestor of the piano, whose strings are plucked and not hit. Much used in the Baroque era. A harpsichord.|
CLAVICULE|A long, thin bone linking the breastbone to the shoulder. It is the bone often broken in a bike fall.|
CLAVIER|A set of keys on a computer, piano or synthesiser, that you press to write or play. A keyboard.|
CLÉ|A small metal object used to open or close a lock. Also: a solution (the key to a mystery), or a music sign. A key.|
CLÉMATITE|A climbing plant with big flowers, often planted on walls and trellises.|
CLÉMENCE|The mercy of a judge or a leader who forgives or softens a punishment.|
CLÉOPÂTRE|The last queen of ancient Egypt (69-30 BC), an ally of Julius Caesar and then of Mark Antony.|
CLEPSYDRE|A water clock, which measures time by a liquid flowing out at a steady rate.|
CLERMONT|Means Clermont-Ferrand, a big city in Auvergne built at the foot of the Chaîne des Puys (volcanoes), home of Michelin. Other towns are also called Clermont.|
CLIC|The act of pressing a mouse button. Also: a short, light sound. A click.|
CLIMAT|The weather conditions (temperature, rain, wind) of a region over long periods. Not the same as today's weather. Climate.|
CLOCHE|A metal instrument shaped like an upside-down cup, which rings when struck. Also: a domed lid that keeps a dish warm. A bell.|
CLOÎTRE|A covered walkway around an inner courtyard in a monastery. By extension: the monastery.|
CLOU|A small pointed metal rod driven with a hammer to fix something. "Le clou du spectacle" is the highlight. A nail.|
CLOVIS|A king of the Franks (466-511), who was baptised around 496 and founded the Frankish kingdom. He was the first Christian king of the Franks.|
COBALT|A bluish metal, number 27, used in batteries, alloys and cobalt blue, a pigment.|
COCCINELLE|A small round insect, red or yellow with black dots, that eats aphids. Also called "bête à bon Dieu". A ladybird.|
COCCYX|A small bone at the end of the spine. It is what remains of the tail of our far ancestors.|
COCHON|A farm animal raised for its meat (ham, sausage). A synonym of pig. It has a corkscrew tail.|
COCOTTE|A cast-iron pot with a lid, for slow-cooked dishes. Also: a child's folded paper toy.|
CODE|A set of rules or symbols: highway code, secret code. In computing, a series of instructions that make a program.|
COEFFICIENT|A number that multiplies a quantity in an expression or an equation. At school: the weight of a mark in the average.|In 3x, the coefficient is 3.
COEUR|A muscle organ that pumps blood around the body by beating. Also: the seat of feelings, or a symbol of love. A heart.|
COHÉRENT|Whose parts agree logically, with no contradiction: a coherent speech.|
COIFFEUR|A professional who cuts, washes and styles hair. A hairdresser.|
COLBERT|A minister of Louis XIV (1619-1683) who organised the economy and the navy. He developed the kingdom's factories.|
COLÈRE|A sharp reaction of irritation and rage at something you find unjust or annoying. Anger.|
COLETTE|Colette (1873-1954), French novelist, author of Gigi, Chéri and the Claudine series.|
COLIBRI|A tiny American bird that beats its wings so fast it can hover to feed on flowers. A hummingbird.|
COLLANT|A thin, stretchy garment covering the legs up to the waist. Figuratively: clingy, annoying. Tights.|
COLLE|A substance used to make two things stick together. Slang: a hard question, or detention at school. Glue.|
COLLIER|A jewel or a band put around the neck, for a human or an animal. A necklace or a collar.|
COLLINE|A small rounded rise in the ground, lower than a mountain. A hill.|
COLMAR|A town in Alsace known for its colourful half-timbered houses and its "Little Venice" district.|
COLOGNE|A German city on the Rhine, famous for its Gothic cathedral, the most visited in the country, and its eau de Cologne.|
COLOMBIE|A South American country in the north, famous for its coffee and emeralds. Capital: Bogotá. Colombia.|
COLONIE|A territory occupied and ruled by a foreign country, the mother country. Also: a group of animals living together, or a holiday camp. A colony.|
COLONNADE|A row of columns that holds up or decorates a building, like the one at the Louvre.|
COLONNE|A round vertical pillar that holds up or decorates a building. The spine is the bony axis of the back. Also: a line of people, or a column of figures. A column.|
COLOSSE|A giant statue, like the Colossus of Rhodes. Figuratively: a huge or powerful person.|
COMBUSTIBLE|A material that burns to give heat or energy: wood, coal, oil, gas.|
COMBUSTION|A chemical reaction that gives off heat and often light: a burning candle, a running engine.|
COMÉDIE|A play or film that makes people laugh, with a happy ending. "La comédie humaine" is a work by Balzac. A comedy.|
COMÈTE|An icy body that grows a long glowing tail near the Sun. Halley's comet comes back every 76 years.|
COMMODE|A low piece of furniture with drawers, to keep linen and clothes. Also: handy, which makes life easier. A chest of drawers.|
COMMUNE|The smallest administrative division in France, run by a mayor. It covers a village or town. There are about 35,000.|
COMPAS|A tool with two hinged arms, one with a dry point and one a pencil, for drawing circles. Also: an instrument that shows north. A compass.|
COMPILATEUR|A program that turns code written by a person (C, Rust...) into instructions the processor can run.|The compiler shows an error on line 12.
COMPOTE|A dessert of fruit cooked into a purée with sugar, like apple compote.|
COMPTEUR|A device that measures and shows use or speed: electricity meter, water meter, mileometer.|
CONCERT|A show where musicians or singers play for an audience. "De concert" means in agreement.|
CONCERTO|A piece of music for a solo instrument and an orchestra, which talk to each other. It often has three movements.|
CONCIS|Short and exact: saying the main thing in few words. Concise.|
CONCOMBRE|A long green, refreshing vegetable, mostly water, eaten in salad or in tzatziki. A cucumber.|
CONCORDAT|An agreement between a state and the pope about the place of the Catholic Church in the country. Napoleon signed one in 1801.|
CONCORDE|Agreement, good understanding between people. Place de la Concorde in Paris. Also: the famous supersonic plane.|
CONDUCTEUR|A material that lets electric current or heat pass, like metals. Also: the person who drives a vehicle.|
CONFITURE|Fruit cooked with sugar, spread on bread or toast. Jam.|
CONGÉLATEUR|A device that keeps food at a very low temperature, around −18 °C. A freezer.|
CONGO|The second longest river in Africa, which crosses the equatorial forest. It gives its name to two countries: the Republic of the Congo and the Democratic Republic of the Congo.|
CONGRÈS|A big meeting of people in the same field, or an assembly of lawmakers: in France, the joint meeting of the Assembly and the Senate at Versailles.|
CONJECTURE|An opinion based on signs but not proved. In mathematics: a statement believed true but not yet proved.|
CONJONCTION|A word that never changes and links two words or two clauses: "and", "but", "because". Also: the apparent meeting of two stars.|
CONJUGAISON|All the forms of a verb according to tense, mood and person: I sing, we will sing. Conjugation.|
CONQUÊTE|The taking of a territory by arms, or gaining something with effort (the conquest of space).|
CONSCIENCE|Knowing yourself and the world. Also: a sense of right and wrong, the "inner voice". "Avoir bonne conscience" means to have a clear conscience.|
CONSEIL|Advice given to guide someone. Also: an assembly that debates (town council). A council.|
CONSOLE|A device you plug into the TV to play video games: PlayStation, Xbox, Switch. Also: a small piece of furniture. A console.|
CONSONNE|A letter or sound that is not a vowel: b, c, d, f, g... It is said by blocking the passage of air. A consonant.|
CONSUL|In ancient Rome, one of the two top magistrates elected for one year. Today, a diplomat who helps his fellow citizens abroad.|
CONTE|A short story of imaginary adventures, often magical, like those of Perrault or Andersen. A tale.|
CONTINGENT|Something that may or may not happen, not necessary. As a noun: a group of people supplied under a quota.|
CONTRAT|A written agreement between two or more people who promise to respect conditions. A contract.|
CONTRE-COUP|An indirect, later effect of an event, a shock or an action.|
CONTRE-JOUR|Lighting where the light comes from behind the subject. Photographing against the light gives dark shapes.|
CONTRE-PIED|The opposite direction to what was expected or to an opinion. "Prendre le contre-pied" means to take the opposite stance.|
CONTRE-TEMPS|An unexpected event that delays or disturbs. In music: a note played on a weak beat.|
CONTREBASSE|The largest and lowest of the bowed string instruments of the orchestra. You play it standing or sitting on a stool. A double bass.|
CONVICTION|Deep certainty, a strong belief about a subject. Also: proof that leads to a guilty verdict (pièce à conviction, evidence).|
COPENHAGUE|The capital of Denmark, home of the Little Mermaid statue.|
COQUELICOT|A bright red wild flower with paper-thin petals, growing in wheat fields. A symbol of remembrance in the United Kingdom. A poppy.|
CORAIL|A hard material built by tiny sea animals (polyps), which make coloured reefs in warm seas. Also: a red jewel. Coral.|
CORBEAU|A big black bird with a strong beak and a harsh cry (a caw). In La Fontaine's fable, he lets the fox flatter him and loses his cheese.|
CORBEILLE|A basket of wicker or metal. On a computer, the folder where deleted files go. Also: a theatre balcony. A bin.|
CORDE|A thick, flexible bundle of braided threads, used to tie or climb. Also: the string of a musical instrument. A rope.|
CORÉE|A peninsula in East Asia, split since 1953 into two states: North Korea and South Korea. Korea.|
CORINDON|A very hard aluminium oxide mineral. The ruby (red) and the sapphire (blue) are kinds of corundum.|
CORMORAN|A big black sea bird that dives to catch fish and dries its wings spread out.|
CORNÉE|The clear, curved layer at the front of the eye. It lets light in and focuses it. It is the "window" of the eye.|
CORNEILLE|Pierre Corneille (1606-1684), author of 17th-century tragedies, including Le Cid and Horace. Also: a small black crow, "la corneille".|
CORNICHE|A moulding at the top of a wall. Also: a coastal road along a cliff.|
CORNICHON|A small cucumber kept in vinegar, eaten with cold meats or raclette. A gherkin.|
CORROSION|The slow destruction of a metal by a chemical reaction with air or water. Rust is the corrosion of iron.|
CORRUPTION|Buying or selling favours for money, abusing one's position. Also: decay, rot.|
CORSE|A French island in the Mediterranean, nicknamed "the Island of Beauty", Napoleon's birthplace. Capital: Ajaccio. Corsica.|
COSINUS|In trigonometry, the ratio of the side next to an angle to the hypotenuse, in a right triangle.|
COSTUME|A matching jacket and trousers. Also: a special outfit for dress-up or theatre. A suit.|
CÔTE|The seaside, the shore. Also: a bone of the rib cage, or a slope (climbing a hill). A coast, a rib.|
CÔTELETTE|A piece of meat (pork, lamb, veal) cut with a rib bone. A chop.|
COTISATION|Money paid regularly to a body (union, insurance, club, pension fund) to join it or pay for its services.|
COUCOU|A bird whose call gave it its name, which lays its eggs in other birds' nests. Also: a clock, or a casual greeting. A cuckoo.|
COUDE|The joint in the middle of the arm, which lets you bend it. The elbow.|
COUETTE|A large thick cover filled with down, feathers or fibres, which replaces sheets and blankets. A duvet.|
COULISSES|The space hidden from the public, behind the stage of a theatre. Figuratively: what happens in secret, out of sight. "Behind the scenes of power". Backstage.|
COULOIR|A long, narrow passage that serves several rooms. Also: a lane for certain vehicles. A corridor.|
COUP D'ÉTAT|Taking power by force, illegally, by a group, often military. Also called a "putsch".|
COUP DE MAIN|A one-off help given to someone. Also: a quick, surprise military attack. A helping hand.|
COUPE-FILE|A card or permit that lets you skip the queue or use a reserved lane.|
COUPE-GORGE|A remote place with a bad reputation, where you may be attacked.|
COUPE-PAPIER|A flat blade used to open envelopes or to cut the pages of a book.|
COURAGE|Strength of spirit that lets you face fear, danger or difficulty.|
COURANT D'AIR|A movement of air through a room when two openings are open. It slams doors. A draught.|
COURGETTE|A long green vegetable of the squash family, eaten cooked: gratin, ratatouille. A courgette.|
COURONNE|A circle of gold or precious stones worn on the head, a symbol of a king or queen's power. Also: a ring of flowers or bread. A crown.|
COURRIEL|The French word for "e-mail": an electronic message sent over the internet.|
COURS|A lesson given by a teacher. Also: the flow of a river (cours d'eau), the price of a share on the stock market. A class.|
COURSE|A speed contest between competitors. Also: a trip, or food shopping (faire les courses). A race.|
COUSCOUS|A dish from the Maghreb made of wheat semolina, with vegetables, meat and a spicy broth.|
COUSSIN|A small padded bag put on a seat or a bed to lean on or to decorate. A cushion.|
COUTEAU|A cutting tool made of a blade and a handle, to cut food or carve. A knife.|
COUTUME|An old custom, handed down by word of mouth, that ends up having the force of a rule. In the Middle Ages, it served as law.|
COYOTE|A wild animal close to the wolf, from North America, which howls at night.|
CRABE|A crustacean with a flat shell and two claws, which moves sideways. A crab.|
CRAIE|A stick of soft white rock used to write on the board. It is also a limestone rock. Chalk.|
CRAMPON|A spike fixed under a sole for better grip on ice, snow or grass (rugby, football, mountaineering).|
CRÂNE|The bone of the head that surrounds and protects the brain. Also a symbol of death (skull). A skull.|
CRAPAUD|An amphibian with warty skin and short legs, more land-living than the frog. In tales, it may become a prince. A toad.|
CRATÈRE|A bowl-shaped hollow at the top of a volcano, or dug in the ground by a meteorite impact. A crater.|
CRAVATE|A strip of cloth tied around the neck, under the shirt collar. The word comes from Croatia. A tie.|
CRAYON|A tool for writing or drawing, made of a lead (graphite or colour) in wood. A pencil.|
CRÉANCE|A sum of money you have the right to ask someone for. The one who owes is the debtor, the one who is owed is the creditor.|
CRÉDULE|Who believes too easily what is said, without checking.|
CRÈME BRÛLÉE|A dessert of egg custard topped with a thin sugar crust caramelised with a torch or grill.|
CRÈME|The fatty part of milk. Also: a dessert, a skin care product, or the best (la crème de la crème). Cream.|
CRÉNEAU|A tooth-shaped gap at the top of a rampart, used to shoot. Also: a manoeuvre to park a car between two others, or a time slot.|
CRÊPE|A thin pancake of batter made of flour, eggs and milk, cooked in a pan. Eaten on Candlemas, 2 February.|
CRESCENDO|In music, a gradual rise in loudness. Figuratively: a slow build-up.|
CRÈTE|The largest Greek island, ruled by Minos, where the Labyrinth stood. Also: a ridge of a relief, or a tuft of feathers (a cock's crest). Crete.|
CREVASSE|A deep crack in a glacier or snowfield. It can be hidden under snow, which is a danger in the mountains.|
CREVETTE|A small sea crustacean with long antennae, pink once cooked. Eaten in cocktails or salads. A shrimp.|
CRIME|A very serious offence, like murder, tried in the assize court. In everyday speech, any guilty act. A crime.|
CRIQUET|A jumping insect close to the grasshopper, which can form swarms that ruin crops. A locust.|
CRISTAL|A solid whose atoms are arranged in an orderly way, like salt or sugar. Also: very clear, shiny glass. A crystal.|
CROCODILE|A large water reptile with strong jaws and many teeth, living in rivers of hot regions.|
CROISADE|A Christian military expedition, between the 11th and 13th centuries, to take Jerusalem back from Muslims.|
CROISÉ|A Christian fighter of the Crusades, who wore a cross on his clothes. Also: said of two things that cross.|
CROISSANT|A flaky buttery pastry shaped like a crescent moon. Also: the shape of the Moon at its start. A croissant.|
CROIX-ROUGE|An international humanitarian organisation, founded in 1863 by Henri Dunant, which helps victims of wars and disasters. The Red Cross.|
CROMLECH|A circle of menhirs (tall standing stones) from prehistory. The word comes from Breton.|
CROMWELL|Oliver Cromwell (1599-1658), leader of the English Parliament's army. He had King Charles I executed and ruled England as Lord Protector.|
CROQUIS|A quick freehand drawing that catches the main point of a subject, landscape or object. A sketch.|
CRUDITÉ|A raw vegetable eaten as a starter, like grated carrot or cucumber. Also: the raw or coarse nature of a remark.|
CRYPTE|An underground room under a church, often used as a burial place.|
CUBA|A Caribbean island whose capital is Havana, famous for its old cars, cigars and music.|
CUBE|A solid with six identical square faces, like a die. In maths, the cube of a number is that number multiplied three times by itself.|
CUBISME|An art movement of the early 20th century that breaks objects into geometric shapes seen from several angles. Picasso and Braque started it.|
CUILLÈRE|A hollow piece of cutlery with a long handle, for eating liquids, soups and desserts. A spoon.|
CUISINE|The room where meals are made. Also: the art of cooking. A kitchen.|
CUISINIER|A person whose job is to prepare meals, in a restaurant or canteen. A cook.|
CUIVRE|A reddish metal that conducts heat and electricity well, found in electric wires and pans.|
CULÉE|A block of masonry at the end of a bridge, which holds the arch and resists its push.|
CUMULUS|A big white cloud with clear outlines, like a cauliflower or cotton wool.|
CUPIDITÉ|A too strong desire for money and wealth.|
CURSEUR|A small arrow or line that shows the position on a screen. Also: a moving part that slides along a ruler. A cursor.|
CUVETTE|A wide, shallow container for washing yourself or laundry. Also: the bowl of a toilet, or a dip in the land. A basin.|
CYCLAMEN|A house or garden plant with pink, red or white flowers whose petals point up.|
CYCLE|A series of stages that repeats: the seasons, the water cycle. Also: a bicycle, or a washing programme.|
CYCLONE|A tropical storm made of violent winds spinning around a calm centre, the eye. Also called hurricane or typhoon.|
CYGNE|A large white bird with a graceful long neck, swimming on lakes and ponds. In Andersen's tale, an ugly duckling becomes a swan.|
CYMBALES|Two metal discs hit against each other or with a stick. They punctuate the orchestra with a loud crash. Cymbals.|
CYNIQUE|Who mocks morals and good manners, without shame. Originally, a Greek philosopher like Diogenes, who lived in a barrel.|
CYPRÈS|A slim conifer with dark leaves, typical of Mediterranean landscapes and cemeteries. Van Gogh painted it.|
DAHLIA|A garden flower with many petals, in bright colours, which blooms in summer and autumn.|
DAKAR|The capital of Senegal, a port on the Atlantic, at the tip of West Africa. Former finish of the Paris-Dakar rally.|
DAMAS|The capital of Syria, one of the oldest inhabited cities in the world. Damascus steel is famous for its blades.|
DAMES|A board game for two players with pieces on a board of 100 or 64 squares. The first to take all the other's pieces wins. Draughts (checkers).|
DANEMARK|A country in northern Europe, between the North Sea and the Baltic Sea. Its capital is Copenhagen. It is known for Lego. Denmark.|
DANSE|A series of body movements in rhythm, often to music. Waltz, tango and hip-hop are dances. Dance.|
DANTE|Dante Alighieri (1265-1321), Italian poet, author of The Divine Comedy, a journey through Hell, Purgatory and Paradise.|
DANUBE|The second longest river in Europe. It crosses ten countries, including Austria and Hungary, from Germany to the Black Sea.|
DAUPHIN|A clever, playful sea mammal that whistles and communicates with ultrasound. Also: the king of France's eldest son. A dolphin.|
DAURADE|A sea fish with fine flesh, a rounded forehead and a gold mark between the eyes. Also written "dorade". A sea bream.|
DÉCADENCE|The slow decline of a civilisation, an art or an empire after a period of greatness.|
DÉCIMAL|Written with a point or about powers of 10. The decimal system counts in tens.|
DÉCRET|A written decision taken by the head of state or the government. Also: the will of fate, a divine order.|
DÉDAIN|Proud contempt for someone or something thought unworthy of attention.|
DÉFAITE|Losing a battle, a match or an election. Opposite: victory. Defeat.|
DÉFENSEUR|A player who protects the goal from the other side's attacks. Also: someone who stands up for another. A defender.|
DÉFÉRENCE|Polite respect shown to someone because of their age, job or merit.|
DÉFI|A dare to do something hard, a test set for someone or for yourself. Like the challenge of the day.|
DÉFICIT|When spending exceeds income. Also: a lack, for example an attention deficit.|
DEGAS|Edgar Degas (1834-1917), French painter and sculptor, famous for his Opera dancers.|
DÉLICATESSE|Fineness, tact, the quality of someone who avoids hurting others. Also: a fine, refined dish. Delicacy.|
DÉLIT|An offence of medium seriousness, judged by the criminal court. Less serious than a crime, more serious than a minor offence.|
DELTA|The mouth of a river that splits into several arms, in a triangle shape (like the Greek letter Δ). The Nile's is famous.|
DÉLUGE|Torrential rain. In the Bible, a flood that covers the Earth, hence Noah and his ark.|
DÉMESURE|Excess, lack of measure: what goes beyond normal limits.|
DEMI-LUNE|A half-circle shape. Also a phase of the Moon, or a curved lawn.|
DEMI-MESURE|A way of doing something that does not go all the way and does not really solve the problem.|
DEMI-TOUR|A change of direction by 180°, to go back the other way. Figuratively: a U-turn.|
DÉMOCRATIE|A political system where power belongs to the people, who choose their leaders by voting. The word comes from Greek "demos" (people) and "kratos" (power). Democracy.|
DÉMOLITION|The destruction of a building or structure, for example with a digger or explosives.|
DENSITÉ|The ratio between the mass of an object and its volume: something dense is heavy for its size. Lead is denser than wood.|
DENT|A hard organ in the mouth, used to bite and chew. An adult has 32. A tooth.|
DENTIFRICE|A paste or gel you put on the toothbrush to clean teeth and freshen breath. Toothpaste.|
DENTISTE|A doctor who treats teeth: cavities, cleaning, braces. A dentist.|
DÉPIT|A mix of anger and disappointment after a failure or an injustice. "En dépit de" means "despite".|
DÉPRESSION|An area of low air pressure, which often brings rain and wind. Also: a state of deep sadness, an illness.|
DÉPUTÉ|An elected person who represents citizens in the National Assembly and votes laws. There are 577 in France. A member of parliament.|
DÉRIVE|The unwanted drift of a boat or object pushed by wind or current. Also: a move away from a normal path. On a sailboat, a moving keel.|
DESCARTES|A French philosopher and mathematician of the 17th century. He started from doubt to find one sure thing: "I think, therefore I am". "Cartesian" coordinates come from him.|
DÉSERT|A dry region with few people, where it rarely rains. There are hot ones (Sahara) and cold ones (Antarctica). A desert.|
DÉSINVOLTE|Acting with a little too much ease, not caring about manners or results.|
DESPOTE|A ruler who governs in an absolute and arbitrary way, without respecting any law. Figuratively: a very bossy person.|
DESSIN ANIMÉ|A film made of successive drawings that give the illusion of movement. Snow White and Toy Story are some. A cartoon.|
DESTIN|A series of events said to be fixed in advance, which nothing can change.|
DÉTECTIVE|A person who investigates to find the truth. Sherlock Holmes is a fictional detective.|
DÉTERGENT|A product that removes dirt, like laundry powder or washing-up liquid.|
DÉTERMINANT|A word placed before a noun to make it clear: article (the, a), possessive (my), demonstrative (this)... In mathematics: a number linked to a matrix.|
DÉVOUEMENT|Giving yourself entirely to others, to the service of a cause or a person, sometimes by sacrificing yourself. Devotion.|
DIABÈTE|An illness where blood sugar is too high, because the body does not make or use insulin well. Diabetes.|
DIAGNOSTIC|A doctor's identification of an illness from symptoms and tests. Also: an analysis of a situation. A diagnosis.|
DIAGONALE|A line that joins two corners of a polygon that are not next to each other. Also: a slanting line. A diagonal.|
DIALECTIQUE|The art of reasoning by putting opposite ideas against each other (thesis, antithesis) to reach a richer idea (synthesis).|
DIALOGUE|An exchange of words between two or more people, in life or in a book or play. A dialogue.|
DIAMANT|A clear precious stone made of pure crystallised carbon: the hardest natural material. Also: a tool to cut glass. A diamond.|
DIAMÈTRE|A segment that goes through the centre of a circle and joins two of its points: the longest chord, equal to two radii. A diameter.|
DIAPASON|A small steel fork that vibrates and always gives the same note, A, to tune instruments. "To be in tune" means to be in harmony with others.|
DICKENS|Charles Dickens (1812-1870), English novelist, author of Oliver Twist, David Copperfield and A Christmas Carol.|
DICTATEUR|A leader who holds all the powers, with no control or free election. In Rome, a magistrate with full powers named for six months in a crisis.|
DICTATURE|A political system where one man or group holds all power, with no control or free election. A dictatorship.|
DIDEROT|Denis Diderot (1713-1784), a writer and philosopher of the Enlightenment. He led the Encyclopédie with d'Alembert.|
DIFFAMATION|Words or writing that harm someone's honour by publicly accusing them of a precise fact. It is an offence.|
DIFFRACTION|The spreading of a wave (light, sound, water) when it meets an obstacle or goes through a very small opening.|
DIGESTION|The breaking down of food in the digestive tube into substances the body can absorb.|
DIJON|A town in Burgundy, famous for its mustard, its wines and its dukes of Burgundy.|
DILEMME|A situation where you must choose between two solutions that each have a drawback.|
DINDE|A large bird, the female of the turkey cock, traditional at Christmas meals. Slang: a not very smart woman. A turkey.|
DÎNER|The evening meal. In Quebec and Belgium, it is the midday meal. Also a verb: to eat this meal. Dinner.|
DINOSAURE|A large reptile of the past that ruled the Earth for over 150 million years and died out 66 million years ago. Birds come from them. A dinosaur.|
DIPHTONGUE|A vowel whose sound changes inside one syllable, as in the English word "bike". It is rare in French.|
DIPLOMATE|A person who negotiates and represents their country to others. Figuratively: someone who knows how to handle people.|
DIPLÔME|An official document that proves you passed an exam or finished studies: baccalauréat, degree. A diploma.|
DISSIMULER|To hide your feelings or intentions; not to show something.|
DIVIDENDE|A share of a company's profit paid to its shareholders. In mathematics: the number you divide.|
DIVISION|An operation that shares a number into equal parts. Also: a split, or a disagreement.|
DOGME|A point of teaching held to be true without discussion. Figuratively: an opinion that cannot be questioned.|
DOIGT|Each of the five moving parts at the end of the hand: thumb, index, middle, ring, little. Also toes for the foot. A finger.|
DOLÉANCE|A complaint or protest about an injustice. The "cahiers de doléances" of 1789 gathered the people's complaints.|
DOLMEN|A prehistoric stone monument: a large slab laid on upright stones, often a tomb. Many are found in Brittany.|
DOLOMIE|A rock made of calcium and magnesium carbonate, close to limestone. It gave its name to the Dolomites.|
DOMINO|A rectangular tile divided into two parts marked with dots, used in a game where you line up the tiles. Also: a masked-ball costume.|
DONJON|The main tower of a castle, the last refuge in an attack. In a video game: an underground place full of monsters.|
DORDOGNE|A river and département of Périgord, famous for its castles, prehistory (Lascaux) and foie gras.|
DORÉ|Having the colour or shine of gold. Also: covered with a thin layer of gold. Golden.|
DOS|The back part of the human body, between the neck and the waist. Also: the back of a document, the rear of an object. The back.|
DOSAGE|Working out the exact amount of a medicine or an ingredient to use. Dosage.|
DOUANE|The administration that checks what passes at borders and collects taxes. Also: the office where you go through it. Customs.|
DOUCHE|A jet of water you take to wash, or the installation that makes it. Figuratively: "douche froide" means a disappointment. A shower.|
DOUVE|A ditch filled with water that surrounds a castle to protect it from attack. A moat.|
DRAGON|A fantastic winged monster that breathes fire and guards treasure in legends. In China, a symbol of luck. A dragon.|
DRAMATURGE|A writer of plays. Molière, Racine and Shakespeare are some.|
DRAME|A play or film on a serious, sad subject. Also: a tragic event. A drama.|
DREYFUS|Alfred Dreyfus, a Jewish French officer, wrongly accused of treason in 1894. The "Dreyfus affair" divided France until his innocence was recognised in 1906.|
DROIT|All the rules that organise life in society. Also: an adjective (not curved), or a right (the right to vote). Law.|
DROMADAIRE|A camel with only one hump, very resistant to heat, living in the deserts of Africa and Asia.|
DRONE|A small aircraft with no pilot on board, controlled from a distance. Also: the male bee, which does not work.|
DUBLIN|The capital of Ireland, on the Irish Sea, home of Guinness and James Joyce.|
DUCHÉ|A territory ruled by a duke or a duchess. Brittany and Normandy were duchies.|
DUMAS|Alexandre Dumas (1802-1870), French novelist, author of The Three Musketeers and The Count of Monte Cristo.|
DUNE|A hill of sand formed by wind in a desert or on a beach. The Dune du Pilat is the highest in Europe.|
DUNKERQUE|A port in the North, on the North Sea. In 1940, over 330,000 Allied soldiers were evacuated from there to England. Dunkirk.|
DÜRER|Albrecht Dürer (1471-1528), German painter and engraver of the Renaissance, famous for prints like Melencolia I.|
DYNAMO|A small generator that turns movement into electricity, like the one that lights a bike lamp.|
DYNASTIE|A series of rulers from the same family: the Capetians, the Bourbons, pharaohs of one line.|
EAU DE ROSE|Scented water from distilling rose petals, used in eastern pastry. "À l'eau de rose" means sugary and sentimental.|
EAU|A clear liquid with no taste, vital for life, which makes up 60% of our body. Its formula is H2O. Water.|
ÉBOULIS|A pile of stones and blocks that fell from a rock wall and gathered at the foot of a mountain.|
ÉBULLITION|When a liquid turns to vapour, with bubbles throughout. Water does it at 100 °C at sea level.|
ÉCHALOTE|A small bulb with a mild taste, finer than onion, often used in sauces and dressings. A shallot.|
ÉCHARPE|A long strip of cloth worn around the neck to protect you from the cold. A scarf.|
ÉCHAUGUETTE|A small lookout tower sticking out at the corner of a rampart or a castle.|
ÉCHÉANCE|The deadline by which a sum must be paid or a task finished.|
ÉCHECS|A board game for two players on a board of 64 squares, with 16 pieces each, including the king to protect from "mate". Chess.|
ÉCHELLE|A portable set of rungs for climbing higher. Also: the ratio between a map and reality. A ladder, a scale.|
ÉCHEVIN|A town magistrate before the French Revolution. In Belgium it is still the title of a deputy mayor.|
ÉCLAIR|A bright light made by the electric discharge of lightning in a storm. Also: a long cake filled with cream.|
ÉCLAIRCIE|A moment when the sky clears between two showers or two cloudy periods, letting the sun through.|
ÉCLECTIQUE|Choosing varied elements from different authors or styles, not just one: with very different tastes.|
ÉCLIPSE|When one star hides another. In a solar eclipse, the Moon passes in front of the Sun. In a lunar eclipse, the Earth puts the Moon in its shadow.|
ÉCLUSE|A device on a canal that lets a boat pass from one water level to another, with gates and a basin that is filled or emptied. A lock.|
ÉCOLE|A place where children learn to read, write and count. Also: an art movement (the Impressionist school). A school.|
ÉCOSYSTÈME|A whole made of a place (pond, forest...) and all the living things that live and interact there.|
ÉCRAN|A surface on which pictures appear: TV, computer, phone. Also: something that protects (sunscreen). A screen.|
ÉCRIVAIN|A person who writes books, novels, poems, essays. Victor Hugo is a great writer.|
ÉCUMOIRE|A big flat spoon with holes, used to skim a broth or to lift food out of a liquid.|
ÉCUREUIL|A small rodent with a long bushy tail that climbs trees and stores nuts and acorns for winter. A squirrel.|
ÉCUYER|In the past, a young noble serving a knight. Today: a person who rides or teaches horse riding.|
EDELWEISS|A small high-mountain flower, white and covered with woolly down. A symbol of the Alps.|
EDIMBOURG|The capital of Scotland, overlooked by its castle on a rock. Also written "Édimbourg".|
ÉDIT|A decision or rule published by a king or an emperor in the past. The Edict of Nantes (1598) gave Protestants freedom of worship.|
ÉDITEUR|A person or company that publishes and distributes books, after choosing and making them. A publisher.|
ÉGIDE|Protection or sponsorship. Originally, the shield of Zeus and Athena.|A campaign organised under the aegis of the UN.
ÉGLANTINE|The flower of the dog rose, a pale pink wild rose. The Fête de l'Églantine is linked to a literary prize.|
ÉGLISE|A building where Christians meet to pray and worship. Also: all Christians. A church.|
ÉGOÏSME|The attitude of someone who thinks of himself first and cares little for others. Selfishness.|
ÉGYPTE|A country in north-east Africa, crossed by the Nile, with its pyramids. Capital: Cairo. Egypt.|
ÉLAN|A large deer of northern Europe, Asia and America, with wide flat antlers. Also: a run-up for a jump, or a surge of feeling. A moose.|
ELBE|A river in central Europe that starts in Czechia and crosses Germany to Hamburg, before the North Sea.|
ÉLECTION|The choice of representatives by citizens' votes: presidential, municipal, legislative. An election.|
ÉLECTRICIEN|A craftsman who installs, maintains and repairs electrical circuits and appliances. An electrician.|
ÉLECTRICITÉ|Energy made by the movement of electric charges (electrons). It powers our lamps and devices.|
ÉLECTRODE|A conducting part that brings or collects current in a liquid, a gas or a battery.|
ÉLECTRON|A tiny particle with a negative charge that moves around the nucleus of an atom. An electric current is a flow of electrons.|
ÉLÉGIE|A lyric poem of sorrow and sadness, first written to mourn a dead person.|
ÉLÉMENT|A simple substance that cannot be broken down chemically, like gold or oxygen. Mendeleev's periodic table sorts them.|
ÉLÉPHANT|The biggest land animal, with big ears, long tusks and a trunk, living in herds. An elephant.|
ÉLÈVE|A person who is taught at school. A pupil.|
ELFE|An imaginary being of Nordic legends and fantasy, often slim, immortal, living in forests and gifted with magic. An elf.|
ELLIPSE|A closed curve shaped like a long oval, like a planet's orbit. In grammar: leaving out a word that is understood.|
ÉLOQUENCE|The art of speaking well and persuading, with strength and ease. Cicero is a famous orator.|
ÉMANCIPER|To set free, to release from dependence or from an authority.|
ÉMERAUDE|A precious stone of intense green, a kind of beryl. Also: a green colour. An emerald.|
ÉMIGRATION|Leaving your country to live in another. From the point of view of the country you arrive in, we say immigration.|
ÉMIR|A title for a leader, prince or governor in the Arab world. Qatar is ruled by an emir.|
EMPEREUR|The supreme ruler of an empire, like Napoleon or Charlemagne. An emperor.|
EMPIRE|A large territory with several peoples, ruled by an emperor: the Roman Empire, Napoleon's Empire.|
ÉMULATEUR|Software that imitates another machine, so its games or programs run on a different computer.|
ÉMULATION|A feeling that pushes you to equal or beat others without envy, in a motivating way.|
ÉMULSION|A mix of two liquids that do not mix naturally, like oil and vinegar, with tiny drops of one in the other. Mayonnaise is one.|
ENCHÈRE|A higher price offered during a public sale. The one who offers the most wins the item. A bid.|
ENCRE|A coloured liquid used for writing or printing. The cuttlefish and the octopus squirt a black one. Ink.|
ÉNÉIDE|An epic poem by Virgil about Aeneas, a Trojan hero, after the fall of Troy, until the founding of Rome.|
ÉNERGIE|The ability to do work or give heat, or a person's drive. It exists in several forms: heat, light, movement, electricity. Energy.|
ENFANT|A young human between birth and the teenage years. Also: someone's son or daughter, at any age. A child.|
ENGRENAGE|A set of toothed wheels that drive each other to pass on a movement. Figuratively: a chain of events hard to stop. Gears.|
ÉNIGME|A question to solve, hard to guess. The Sphinx of Greek legend asked travellers some. A riddle.|
ENQUÊTE|A search for information to establish facts: the police's about a crime, or a journalist's about a subject.|
ENTABLEMENT|The horizontal part resting on the columns of a Greek temple: architrave, frieze and cornice.|
ENTIER|A number with no decimal point, positive or negative: 0, 1, 2, −3. Also: whole, with nothing missing. An integer.|
ENTRAÎNEUR|A person in charge of preparing athletes for competition and leading the team. A coach.|
ENTRE-DEUX|A space or position between two things.|
ENTRE-TEMPS|During the time between two events. Meanwhile.|
ENTROPIE|A measure of disorder in a system. In an isolated system it can only grow. That is why a broken cup does not fix itself.|
ENZYME|A protein that speeds up a chemical reaction in a living thing. For example, lactase digests the lactose in milk.|
ÉOLIENNE|A machine that turns wind force into electricity, with big spinning blades. It gives renewable energy. A wind turbine.|
ÉPARGNE|Money you put aside instead of spending it, in a savings book or account. Savings.|
ÉPÉE|A blade weapon with a long, straight, pointed blade. The one of d'Artagnan and the musketeers is famous. A sword.|
ÉPERLAN|A small silver fish of the sea and estuaries, eaten fried.|
ÉPERON|A metal point on a rider's heel, used to prick the horse's sides. Also: a rocky spur, or a ship's bow.|
ÉPERVIER|A small, fast bird of prey that hunts small birds in woods and gardens. A sparrowhawk.|
ÉPHÉMÈRE|Lasting only a moment, short-lived. The mayfly is also an adult insect that lives only a day.|
ÉPICÉA|A conifer with sharp needles, often chosen as a Christmas tree. A spruce.|
ÉPICURIEN|Someone who enjoys the simple pleasures of life. The word comes from the Greek philosopher Epicurus.|
ÉPIDÉMIE|A contagious illness that spreads fast in a region. If it hits the whole world, it is a pandemic. An epidemic.|
ÉPIDERME|The outer layer of the skin, the one we see, which is always renewing itself.|
ÉPIGRAPHE|A quote placed at the start of a book or a chapter to set its tone. Also: writing carved on a monument.|
ÉPILOGUE|The ending of a work, telling what happens after the main story. Figuratively: the last part of an affair.|
ÉPINARD|A green vegetable with tender leaves, cooked as a purée or eaten in salad. Popeye eats it to get strong. Spinach.|
ÉPIQUE|About the epic: telling heroic deeds. By extension: spectacular, extraordinary.|
ÉPITAPHE|Text carved on a tomb to honour the dead person (name, dates, sometimes a few words).|
ÉPONGE|A soft material that soaks up water and is used for cleaning. The natural sponge is a sea animal. Also: terry cloth. A sponge.|
ÉPOPÉE|A long poem that tells the great deeds of a hero or a people.|The Iliad and the Odyssey are epics.
ÉQUATEUR|An imaginary circle at an equal distance from both poles, which separates the northern and southern hemispheres. Also: a South American country. The equator.|
ÉQUATION|A mathematical equality with an unknown that you try to find.|In 2x = 10, the unknown x is 5.
ÉQUERRE|A tool shaped like a right angle, to draw or check angles of 90°. A set square.|
ÉQUINOXE|A time of year when day and night last the same, in spring (about 20 March) and autumn (about 22 September).|
ÉQUIPAGE|All the people who run a ship, a plane or a spacecraft. A crew.|
ÉQUIPE|A group of people who work or play together: a football team, a rescue team. A team.|
ÉQUITATION|The art and sport of horse riding. It includes show jumping, dressage and eventing. Horse riding.|
ÉQUITÉ|Justice based on fairness and a sense of what is right for each person, beyond the letter of the law.|
ÉQUIVOQUE|Possible to understand in several ways, or leaving some doubt.|
ÉRABLE|A tree whose lobed leaf is on the Canadian flag. Its sap is used to make maple syrup. A maple.|
ÉROSION|The slow wearing away of the land by water, wind or ice, which carries off soil and rock.|
ÉRUDIT|A person with wide and deep knowledge, especially in literature and history.|
ESCALE|A stop of a ship or plane at a port or airport during a trip. A stopover.|
ESCALIER|A series of steps to go up or down from one level to another. Stairs.|
ESCALOPE|A thin slice of meat (veal, chicken, turkey) cooked in a pan, often breaded.|
ESCARGOT|A land mollusc with a spiral shell that moves by crawling on a slimy foot. It is eaten in Burgundy with parsley butter. A snail.|
ESCARPIN|A light, low-cut shoe with a heel, often for women. Originally a dancing shoe. A court shoe.|
ESCHYLE|The first great Greek tragic poet, in the 5th century BC: The Persians, the Oresteia.|
ESCIENT|A word you see almost only in "à bon escient": knowing what you do, with good judgement.|
ESCLAVAGE|A system where human beings are owned as property and forced to work. Abolished in France in 1848. Slavery.|
ESCRIME|A combat sport where two opponents touch each other with a blade: épée, foil or sabre.|
ESPAGNE|A country in south-west Europe, on the Iberian Peninsula. Capital: Madrid. Spain.|
ESPRESSO|A short, strong Italian coffee, made by forcing hot water under pressure through ground coffee.|
ESPRIT|The seat of thought and intelligence. Also: a supernatural being, a ghost. "Avoir de l'esprit" means to be witty.|
ESQUISSE|A first quick drawing that prepares a work. Figuratively: a start, a rough draft. A sketch.|
ESSAI|A work of personal thought on a subject (Montaigne). Also: an attempt, and in rugby points scored. An essay, a try.|
ESSUIE-GLACE|A device with a hinged arm that wipes a car's windscreen when it rains. A windscreen wiper.|
ESTAMPE|A picture printed from an engraved plate, like a woodcut or a copper engraving. Japanese prints are famous.|
ESTUAIRE|The wide mouth of a river, open to the sea and moved by tides, where fresh water mixes with salt water.|The Seine estuary flows into the English Channel.
ESTURGEON|A large sea fish that swims up rivers to lay eggs. Its eggs are caviar.|
ÉTAGÈRE|A board fixed to the wall or a piece of furniture with several boards, to put objects or books on. A shelf.|
ÉTANG|A small stretch of calm, shallow water, natural or man-made, where fish and frogs live. A pond.|
ÉTAT|A territory organised with a government, laws and a population. Also: the condition of a thing (in good state), or a unit of a federation (the United States). A state.|
ÉTÉ|The hottest season, from June to September: long days and holidays. Summer.|
ÉTENDARD|A war flag, or a flag used as a rallying sign. Figuratively: the symbol of a cause.|
ÉTHIOPIE|A country in the Horn of Africa, never colonised. Its capital is Addis Ababa.|
ÉTHIQUE|Thinking about morals: what is right and wrong. Also: the code of conduct of a group or a profession.|
ÉTINCELLE|A small glowing particle or a short, bright electric discharge. Figuratively: what starts an explosion. A spark.|
ETNA|The biggest active volcano in Europe (about 3,300 m), in Sicily, closely watched. Etna.|
ÉTOILE DE MER|A sea animal shaped like a five-armed star, which lives on the seabed and moves slowly. A starfish.|
ÉTOILE|A body that shines with its own light, like the Sun. Also: a five-pointed figure, or a celebrity. A star.|
ÉTOURNEAU|A black, spotted, very social bird. In autumn it forms huge clouds with moving shapes. A starling.|
ÉTUDE|A piece of music made to practise a technical difficulty. Also: learning work, or an in-depth analysis. A study.|
ÉTUDIANT|A person who follows higher studies at university or in a school. A student.|
ÉTYMOLOGIE|The origin of a word and how its meaning changed over time.|The French word "salaire" comes from Latin "sal", salt.
EUCALYPTUS|A large Australian tree with scented leaves, which koalas love. Its oil helps a blocked nose.|
EUPHÉMISME|A softer way to say something hard or shocking.|Saying "he has left us" instead of "he died" is a euphemism.
EUPHORIE|A feeling of great well-being and strong joy, sometimes too much.|
EUPHRATE|A river of Mesopotamia, with the Tigris: it fed the first great civilisations.|
EURIPIDE|A Greek tragic poet of the 5th century BC, known for his heroines: Medea, The Trojan Women, The Bacchae.|
EUROPE|A continent west of Asia, sometimes called the "old continent". Also: the European Union.|
ÉVAPORATION|The slow change of a liquid into gas at its surface, without boiling. This is how washing dries.|
EVEREST|The highest mountain in the world, 8,849 m, in the Himalayas, between Nepal and China.|
ÉVIER|A large kitchen basin with a tap, for washing dishes. A sink.|
ÉVOLUTION|The slow change of living species over generations, explained by Darwin with natural selection.|
EXALTATION|Great excitement of the mind, strong enthusiasm. Also: praising highly.|
EXAMEN|A test used to measure knowledge. Also: a careful check, like a medical examination. An exam.|
EXHORTER|To urge someone strongly to do something.|The coach urges the team not to give up.
EXIGU|Very small, too narrow: lacking space.|A tiny studio flat.
EXIL|Being forced to leave your homeland, or living far from it. Victor Hugo lived nineteen years in exile.|
EXPÉRIENCE|Knowledge gained by doing. Also: a scientific test to check an idea, or points that make a game character stronger.|
EXPOSITION|A showing of works of art or objects to the public. Also: the way a house faces the sun. An exhibition.|
EXTRA-MUROS|A Latin expression meaning "outside the walls": outside the town.|
FABLE|A short story in verse or prose, with animals, that ends with a moral. La Fontaine's are famous.|
FAÇADE|The front or main face of a building. Figuratively: a misleading appearance. A façade.|
FACTEUR|A person who delivers mail and parcels. Also: an element that contributes to a result, or a number you multiply. A postman, a factor.|
FAILLITE|When a company can no longer pay its debts and must stop. Figuratively: a complete failure.|
FAISAN|A game bird with long coloured feathers, especially the male, living in woods and plains. A pheasant.|
FAIT-DIVERS|An everyday event (accident, theft) reported in a newspaper, with no political or economic importance. A news item.|
FALAISE|A vertical rock wall at the seaside, like at Étretat. A cliff.|
FALAISES|Walls of chalk or rock along the sea. The ones at Étretat, in Normandy, are famous. Cliffs.|
FALLACIEUX|Misleading while looking true.|A misleading argument.
FAMILLE|All the parents and children, and their relatives. Also: a group of close species in biology. A family.|
FANFARE|A brass and percussion band that plays in parades. Also: a loud noise.|
FANTÔME|The spirit of a dead person who, according to beliefs, comes back to haunt the living, often shown under a white sheet. A ghost.|
FAON|The young of a deer, fallow deer or roe deer, with a white-spotted coat.|
FARINE|A fine powder made by grinding cereals, mostly wheat, for bread, cakes and pasta. Flour.|
FASTE|Great luxury and show at a ceremony or a party. In the plural, official records.|
FATALISME|The attitude of someone who thinks everything is written in advance and nothing can change fate.|
FATIGUE|A state of tiredness of body or mind after effort or lack of sleep.|
FAUCON|A fast bird of prey with pointed wings, trained for hunting (falconry). The peregrine falcon is the fastest animal in a dive.|
FAUCONNIER|A person who trains birds of prey, like falcons, for hunting.|
FAUNE|All the animal species of a region. In Roman myth, a god of the forests. Fauna.|
FAUTEUIL|A comfortable seat with a back and arms. Also: a theatre seat, or a post as a deputy. An armchair.|
FAUVETTE|A small insect-eating bird with a sweet song, like the blackcap.|
FAUVISME|A painting movement born in 1905: pure, bright and bold colours. Matisse and Derain are the main names. A critic spoke of a "cage of wild beasts".|
FAUX PAS|A mistake in social behaviour, a word or gesture out of place. Literally: a wrong step.|
FÉE|An imaginary female being with magic powers, in tales, like Cinderella's godmother. A fairy.|
FELDSPATH|A family of minerals very common in the Earth's crust, found in granite. Used in ceramics and glass.|
FÉLICITÉ|Great, calm and deep happiness.|
FÉMININ|The grammatical gender of words like "table" or "fleur", as opposed to masculine. Also: about women. Feminine.|
FÉMUR|The thigh bone, the longest and strongest bone in the human body.|
FENÊTRE|An opening in a wall, closed with glass, that lets in light and air. Also: an area of a computer screen. A window.|
FENIL|A place where hay is piled up, a hay barn.|
FENOUIL|A vegetable with a white bulb and an aniseed taste, eaten raw or cooked. Its seeds flavour dishes.|
FÉODALITÉ|The social system of the Middle Ages: a lord gives land (a fief) to a vassal in return for loyalty and military help.|
FER|A very common grey metal, symbol Fe, that rusts in damp. Mixed with carbon, it gives steel. Iron.|
FERMENT|A micro-organism (yeast, bacteria) or substance that causes fermentation, like that of wine or bread.|
FÊTE|A day of celebration, religious or civil, like Christmas or 14 July. Also: a party among friends.|
FEU ROUGE|A light signal that makes vehicles stop, at a crossing. If it is green you go; if it is amber you slow down. A red light.|
FEUILLE|The green part of a plant that catches light to make its food (photosynthesis). Also: a sheet of paper. A leaf.|
FEUILLETON|A story published in episodes in a newspaper or on television. Figuratively: a long affair with many twists.|
FIBRE|A thin thread: a textile fibre (cotton), glass fibre, or the dietary fibre in vegetables. Also: a talent, like "having an artistic streak".|
FIBULE|An ancient brooch, a kind of safety pin used to close a cloak.|
FICHIER|A set of information saved under a name on a computer: text, image, music. Also: a box of index cards. A file.|
FIDÉLITÉ|The quality of someone who stays loyal to a person or to their commitments. Also: accuracy (the fidelity of a copy). Loyalty.|
FIEF|Land that a lord gave to his vassal in the Middle Ages in return for loyalty. Figuratively: a stronghold.|
FIÈVRE|Body temperature above 38 °C, often a sign of infection: the body is fighting. Fever.|
FIGURANT|An actor who plays a silent or minor role in the background of a film or play.|
FILET|A network of meshes of string or thread, used to catch (fishing), to separate (tennis, volleyball) or to hold (shopping net). Also: a cut of meat or fish. A net, a fillet.|
FILM|A cinema work: a story in moving pictures with sound. Also: a thin layer (cling film). A film.|
FILTRE|A device that holds back impurities from a liquid, gas or light (coffee filter, photo filter). A filter.|
FINLANDE|A country in northern Europe, with thousands of lakes and forests, where Santa Claus is said to live. Capital: Helsinki. Finland.|
FISCALITÉ|All the rules that set up the taxes of a country.|
FJORD|A valley cut by a glacier and then filled by the sea: a long cut with steep sides. Typical of Norway.|
FLAMANT|A large pink wading bird with a long curved neck, living in groups in lagoons. It is pink because of its food. A flamingo.|
FLAN|A baked dessert made of eggs, milk and sugar; or a custard tart. Also: a metal disc before it becomes a coin.|
FLAUBERT|Gustave Flaubert (1821-1880), French novelist, author of Madame Bovary and Sentimental Education. He is famous for searching for the exact right word.|
FLÈCHE|A long, thin, pointed missile shot with a bow. Also: a sign that shows a direction. An arrow.|
FLÉCHETTES|A game where you throw small darts at a round board divided into numbered sectors. Darts.|
FLEGME|Calm that nothing disturbs, not showing emotion. People say the English have flegme.|
FLEUR|The coloured part of a plant, which becomes a fruit after fertilisation. We give them as a bouquet. A flower.|
FLEUVE|A large watercourse that flows into the sea or ocean, unlike a river (rivière) that flows into another watercourse. A river.|
FLORE|All the plant species of a region. Also: the Roman goddess of flowers. Flora.|
FLORENCE|A city in Tuscany, Italy, the cradle of the Renaissance, ruled by the Medici. It has the Duomo and the Uffizi.|
FLOTTILLE|A group of small boats sailing together.|
FLUOR|A very reactive gas (number 9) used in toothpaste to strengthen tooth enamel.|
FLUORINE|A mineral made of calcium fluoride, often coloured, which can glow. Also called fluorite.|
FLÛTE|A wind instrument with a mouthpiece, shaped like a tube, that you blow into. Also: a long, thin bread, or a champagne glass. A flute.|
FOIE|A big organ under the ribs, on the right, which filters blood and makes bile. Foie gras is from a goose or duck. The liver.|
FONCTION|In mathematics, a relation that gives each number x exactly one number y. Also: the role of a person or a thing.|The function f(x) = 2x doubles every number.
FONDUE|A dish of melted cheese (Savoyard fondue) in which you dip bread. There is also fondue bourguignonne (meat dipped in oil).|
FOOTBALL|A sport where two teams of eleven players fight over a round ball kicked with the foot, to score goals. The most popular sport in the world.|
FORCE|The ability to act, push or resist, physical or moral. In physics, what can change the movement of a body. Strength.|
FORÊT|A large area covered with trees. It is an ecosystem home to many animals and plants. A forest.|
FORGE|A workshop where metal is heated to be hammered and shaped, with a fire and an anvil. The blacksmith works there.|
FORME|The outer look of an object or shape. Also: good physical condition ("être en forme"). A shape.|
FORMULE|A way of writing that sums up a maths rule or the make-up of a molecule (H2O). Also: a set phrase, or a type of subscription.|
FORUM|A discussion space on the internet, where anyone can post messages. In ancient Rome, the central public square.|
FOSSILE|The remains or trace of an ancient living thing kept in rock: a bone, a shell, a print.|
FOUDRE|An electric discharge between a cloud and the ground. It can hit trees or buildings. Lightning.|
FOUGÈRE|A plant with no flowers and large cut leaves (fronds), growing in damp undergrowth. A fern.|
FOULARD|A square of light cloth, often silk, tied around the neck or on the head.|
FOULQUE|A black water bird with a white beak and forehead, which swims on ponds. Also called a coot.|
FOUR|A closed kitchen device that heats to cook food. Also: the failure of a show (faire un four). An oven.|
FOURCHETTE|A piece of cutlery with prongs (usually four) to stick food and bring it to the mouth. A fork.|
FOURMI|A small social insect that lives in colonies in an anthill and works without rest, like in the fable. An ant.|
FOURMILIER|A South American mammal with a long toothless snout and a sticky tongue, which eats ants and termites. An anteater.|
FRACTION|A way of writing a number as the quotient of two numbers: 1/2, 3/4. Also: a small part.|
FRACTURE|A break of a bone, caused by a blow or a fall. It is treated with a cast or an operation. A fracture.|
FRAG|In a shooting game, killing an opponent. The word comes from "fragmentation".|
FRAISE|A small, sweet, scented red fruit whose seeds are on the outside. Grows in spring. A strawberry.|
FRAMBOISE|A small, fragile red berry made of little juicy grains, growing on a raspberry bush. A raspberry.|
FRAMERATE|The number of images shown each second, measured in FPS. Around 60 looks smooth. Under 30 it looks jerky.|My framerate drops to 20 FPS when there are too many enemies.
FRANCE|A country in western Europe whose capital is Paris and whose anthem is the Marseillaise.|
FRANCFORT|A big German city, a financial centre, home of the European Central Bank. Frankfurt.|
FRANCHISE|Honesty of someone who says what they think. Also: the part of costs the insured person pays, or the right to use a brand.|
FRÉGATE|A fast warship with sails, in the past; today, an escort ship. Also a large tropical sea bird.|
FREIN|A device that lets you slow down or stop a vehicle. Figuratively: what holds you back. A brake.|
FRELON|A big wasp with yellow and brown colours, whose sting hurts. The Asian hornet is an invader.|
FRÊNE|A large tree with leaves made of many leaflets, with flexible, strong wood used for tool handles. An ash.|
FRÉQUENCE|The number of times something repeats in one second (measured in hertz); or how often it happens in general.|
FRÈRE|A boy who has the same parents as another child. Also: a monk, or a close friend. A brother.|
FRESQUE|A painting made on a wall while the plaster is still wet, so the colour sticks. The Sistine Chapel is an example.|
FRICTION|Two surfaces rubbing against each other. Figuratively: tension between people.|
FRIGO|A casual short form of "réfrigérateur": a device that keeps food cool. A fridge.|
FROID|A low temperature, the opposite of hot. Also: a feeling of distance (a cold welcome). Cold.|
FROMAGE|A food made of curdled milk, like camembert, brie or emmental. France has over a thousand. Cheese.|
FRONDE|A revolt of judges and great lords against minister Mazarin and the regent Anne of Austria, from 1648 to 1653, when Louis XIV was a child.|
FRONT|The part of the face between the eyebrows and the hair. Also: the fighting line of an army. The forehead.|
FRONTIÈRE|A line that separates two countries or regions, sometimes marked by a fence or a river. A border.|
FRONTON|The triangle above the entrance of a temple or building. Also: the wall used in Basque pelota.|
FRUGAL|Happy with little, especially in food: simple and not much.|
FRUIT|The part of a plant that holds the seeds, often sweet and edible: apple, orange, cherry.|
FUGUE|A piece of music where several voices take up the same theme in turn. Bach is the master. Another meaning: leaving home suddenly.|
FUJI|The highest volcano in Japan (3,776 m), sacred, with a perfect cone shape, often snowy. Mount Fuji.|
FUSAIN|A stick of charcoal used for drawing. Also: a kind of shrub.|
FUSÉE|A vehicle pushed by a jet engine that rises into space. Also: a firework that shoots up. A rocket.|
FUSIBLE|A thin wire that melts if there is too much current, to cut the power and protect the circuit. A fuse.|
FUSION|When a solid turns into a liquid. In nuclear physics: two light nuclei joining and releasing energy, as in the Sun.|
FUTILE|Not important or not interesting: with no value or use.|
GALAXIE|A huge group of stars, gas and dust. Ours is called the Milky Way.|
GALÈNE|A lead ore, shiny metallic grey (lead sulphide).|
GALÈRE|A warship with oars and sails, rowed by slaves or convicts. Figuratively: a hard situation. A galley.|
GALERIE|A place where works of art are shown and sold. Also: a long corridor, an underground passage. A gallery.|
GAMBIT|In chess, an opening where you give up a pawn (or a piece) on purpose to get a better position later.|The Queen's Gambit is a famous opening.
GANGE|A sacred river of India that starts in the Himalayas and flows into the Bay of Bengal. Hindus bathe in it to purify themselves. The Ganges.|
GANT|A garment that covers the hand, with a space for each finger, against cold or for protection. A glove.|
GARAGE|A place where you keep a car. Also: a car repair shop.|
GARDE-FOU|A barrier or railing that stops you falling into the void. Figuratively: something that protects against excess.|
GARDE-MANGER|A cupboard or small airy cabinet where food is kept, safe from insects.|
GARDE-ROBE|All the clothes of a person. Originally, a room where dresses and clothes were kept. A wardrobe.|
GARDIEN|The player who defends the goal and may use his hands. Also: a person who watches over a place or protects. A goalkeeper, a guard.|
GARE|A stopping place for trains where travellers get on and off. A station.|
GARGOUILLE|A stone gutter that throws rainwater away from the wall, often carved as a monster on cathedrals.|
GARONNE|A river in south-west France that starts in the Pyrenees, flows through Toulouse and Bordeaux, and forms the Gironde estuary.|
GASTON|Gaston Lagaffe, a comic character by Franquin, a lazy, clumsy office worker who invents absurd machines.|
GÂTEAU|A sweet baked pastry, eaten as dessert or for a birthday. A cake.|
GAUFRE|A pastry cooked in a grid mould, crisp, eaten sweet, often with icing sugar or whipped cream. A waffle.|
GAUGUIN|Paul Gauguin (1848-1903), French painter who moved to Tahiti and painted bright-coloured scenes.|
GAULE|The ancient land of the Gauls, mostly today's France and Belgium. Vercingetorix defended it against Julius Caesar. Gaul.|
GAULOIS|An inhabitant of Gaul, an ancient Celtic people who lived in France before the Roman conquest. Asterix is a Gaul.|
GAZ|A state of matter with no shape or volume of its own, which fills all the space available, like air. Also: a fuel used at home. Gas.|
GAZELLE|A small, graceful, fast antelope with big eyes, living in savannas and deserts.|
GÉANT|A being of huge size, in tales and legends. Figuratively: a very big company, or an exceptional person. A giant.|
GÉLÉE|A light frost in the early morning that leaves a thin layer of white ice on the grass. Also: a jelly made from fruit juice.|
GÉLINOTTE|A forest bird close to the grouse, with spotted feathers, hunted as game.|
GENDARME|A police officer of the gendarmerie, which is part of the army and patrols mostly outside big cities. Also said of a police officer in general.|
GÈNE|A piece of DNA with an instruction to make a protein. This is how some traits, like eye colour, are passed on.|
GÉNÉRATEUR|A device that produces electricity or any other kind of energy. Also: what gives rise to something.|
GÉNÉRIQUE|A list of the names of those who took part in a film or show, at the start or end. Also: a copy of a brand drug. The credits.|
GÉNÉROSITÉ|The quality of someone who gives without counting, money, time or heart. Also: greatness of soul. Generosity.|
GÊNES|A big Italian port in Liguria, birthplace of Christopher Columbus. Genoa.|
GÉNÉTIQUE|The science of heredity: it studies genes and how they pass traits from one generation to the next.|
GENETTE|A small meat-eating animal, slim, spotted, with a long ringed tail. It lives mostly in Africa and southern Europe, and hunts at night.|
GENÈVE|A Swiss city on Lake Geneva, home of the European UN office and the Red Cross. It is also the capital of watchmaking. Geneva.|
GÉNIE|In tales, a supernatural spirit that grants wishes, like Aladdin's lamp genie. Also: great creative intelligence, or a technical field (génie civil). A genie, genius.|
GÉNOME|The complete set of genes (DNA) of a living thing. The human genome was sequenced in 2003.|
GENOU|The joint between the thigh and the leg, which lets you bend your leg. The knee.|
GENTIANE|A mountain plant with blue or yellow flowers, whose bitter root is used to make a liqueur.|
GÉOLOGIE|The science that studies the Earth: its rocks, its history, its volcanoes, its earthquakes.|
GÉOMÉTRIE|A branch of mathematics that studies shapes (points, lines, circles, solids), their forms and measures. Geometry.|
GÉRANIUM|A plant with red, pink or white flowers, very common on balconies and window ledges.|
GEYSER|A hot spring that shoots out now and then in a strong jet of steam. The word comes from an Icelandic geyser, Geysir.|
GHANA|A West African country on the Gulf of Guinea. Its capital is Accra.|
GIDE|André Gide (1869-1951), French writer, author of The Immoralist and The Counterfeiters. Nobel Prize in Literature in 1947.|
GIGOT|A leg of lamb or mutton, roasted in the oven, a traditional Easter dish.|
GILET|A sleeveless garment buttoned or zipped at the front, worn under a jacket. A life jacket, a yellow vest.|
GINGEMBRE|A thick root with a hot, lemony taste, used in cooking, in tea and in gingerbread. Ginger.|
GIONO|Jean Giono (1895-1970), a writer from Provence, author of Regain, Colline and Le Hussard sur le toit.|
GIOTTO|A painter and architect from Florence (around 1267-1337), seen as a forerunner of the Renaissance. His figures have volume and feelings.|
GIRAFE|An African animal with a very long neck, the tallest land animal, which eats acacia leaves. A giraffe.|
GLACE|Water in solid form, which forms at 0 °C. Also: ice cream, or a mirror. Ice.|
GLACIER|A big mass of ice that slowly flows down a mountain valley. Also: an ice-cream seller.|
GLANDE|An organ that makes and releases a substance: the thyroid, sweat glands, salivary glands. A gland.|
GLASGOW|The largest city in Scotland, once a great industrial port on the Clyde.|
GLORIOLE|A small vanity, pride about things that do not matter.|
GLOSSAIRE|An alphabetical list of hard words with their definitions, often at the end of a book.|
GLUCOSE|A simple sugar, the main source of energy for cells. It flows in the blood: it is the level measured in blood sugar tests.|
GLYCÉMIE|The level of sugar (glucose) in the blood. It is often measured in people with diabetes.|
GLYCINE|A climbing plant with sweet-smelling bunches of mauve flowers, often seen on house fronts. Wisteria.|
GOBELET|A small cup with no handle, of metal, plastic or cardboard, for drinking. Also: a dice cup.|
GOBI|A large desert in Asia, between Mongolia and China, with very cold winters.|
GOÉLAND|A big sea bird with strong wings and a shrill cry, which nests on coasts and follows boats. A seagull.|
GOLF|A sport where you hit a small ball with clubs to put it into holes in as few strokes as possible.|
GOMME|A small rubber object used to erase pencil marks. Also: a sticky material from trees. An eraser, gum.|
GONFALON|A medieval banner, mostly in Italy, carried in processions or in war.|
GORGE|A narrow, deep valley with sides very close together. Also: part of the neck, or someone's throat.|
GORILLE|The largest of the primates, living in African forest, in groups led by a silverback male. Also: a bodyguard. A gorilla.|
GOTHIQUE|A medieval building style, with ribbed vaults and tall stained-glass windows, like Notre-Dame de Paris.|
GOUACHE|A thick, opaque water-based paint that gives bright, matt colours. Also: a picture made with it.|
GOUDRON|A black, sticky substance from oil or coal, used to cover roads. Also: tar from tobacco.|
GOUFFRE|A very deep natural hole in the ground or the sea, with steep sides. Figuratively: a huge expense, an abyss.|
GOUJON|A small freshwater fish, eaten fried. Also: a small peg of wood or metal.|
GOUTTIÈRE|A channel at the edge of a roof that collects rainwater and sends it to a pipe. A gutter.|
GOUVERNAIL|A hinged plate at the back of a boat, moved by the tiller, used to steer it. Figuratively: the leadership of a business.|
GOYA|Francisco de Goya (1746-1828), a Spanish painter, author of The Disasters of War and The Third of May.|
GRAMMAIRE|All the rules that explain how words combine to form correct sentences in a language. Grammar.|
GRANIT|A very hard rock, grey or pink, made of crystals of quartz, mica and feldspar. Found in Brittany and the Vosges. Granite.|
GRAPHIQUE|A visual representation of data by points, curves or bars. Also: about drawing or writing. A graph.|
GRAPHITE|A form of carbon, black and soft, that leaves a mark: it is the "lead" in pencils.|
GRATIN|A dish covered with a golden crust in the oven, of cheese or breadcrumbs. "Le gratin" means the elite.|
GRATTE-CIEL|A very tall building with many floors, which seems to "scrape the sky". The first ones appeared in Chicago and New York. A skyscraper.|
GRAVITÉ|The force that pulls bodies toward each other. On Earth it keeps us on the ground and makes things fall.|
GRAVURE|The art of cutting patterns into a wooden or metal plate that, once inked, is used for printing. Also: the image obtained. Engraving.|
GRÈCE|A country in south-east Europe, birthplace of democracy and the Olympic Games. Capital: Athens. Greece.|
GREFFE|The transplant of an organ, tissue or plant part onto another. We graft a kidney, skin or a fruit tree.|
GRÊLE|Rain of hard ice grains, hailstones, formed in storm clouds. It damages crops. Hail.|
GRENIER|A room under the roof of a house, for storage. In the past, a place where grain was stored. An attic.|
GRENOBLE|A town at the foot of the Alps, in Isère, surrounded by mountains, a big university and science centre.|
GRENOUILLE|A small amphibian with smooth skin and strong back legs that croaks and jumps. Its young is the tadpole. A frog.|
GRÈVE|A collective stop of work to get something from the employer. Also: a beach of pebbles or sand. A strike.|
GRIFFON|An imaginary animal, half lion, half eagle. Also: a breed of dog with a rough coat.|
GRILLADE|Meat or fish cooked on embers or on a grill.|
GRILLE-PAIN|An electric device that toasts slices of bread. A toaster.|
GRIND|In a video game, repeating long and boring actions to earn experience or items.|
GRIS|A colour between white and black, like ash or storm clouds. Grey.|
GRIVE|A small songbird that eats berries, especially grapes. "Drunk as a thrush" means very drunk.|
GROENLAND|The largest island in the world, covered with ice, north-east of Canada. A self-governing Danish territory. Capital: Nuuk. Greenland.|
GROTTE|A natural hollow cut in rock, in the mountains or on the coast. A cave.|
GRUE|A large site machine that lifts and moves heavy loads. Also: a big migrating bird with long legs. A crane.|
GUADELOUPE|An archipelago of the French West Indies shaped like a butterfly, an overseas département. Its main town is Basse-Terre.|
GUÉPARD|A very slim spotted cat, the fastest land animal in the world (over 100 km/h over short distances). A cheetah.|
GUÊPE|An insect striped yellow and black, with a sting, which stings and builds a paper nest. "Taille de guêpe" means a very slim waist. A wasp.|
GUÉRITE|A small hut where a guard shelters while watching an entrance.|
GUERRE|An armed conflict between countries, groups or peoples. Also: a struggle (price war). The two world wars were in 1914-18 and 1939-45. War.|
GUILDE|A group of merchants or craftsmen in the Middle Ages, which defended its interests and its trade rules. Also: a team of players in an online game.|
GUILLOTINE|A machine for cutting off heads, adopted in France in 1792 as a more humane way of execution. Used until 1977, abolished in 1981.|
GUIMAUVE|A soft white or pink sweet made of sugar and egg white. Originally, a plant whose root was used to make it. Marshmallow.|
GUITARE|A plucked or strummed string instrument with a figure-eight body and a long neck, usually six strings. A guitar.|
GUTENBERG|Johannes Gutenberg (about 1400-1468), the German inventor of printing with movable type in Europe, around 1450. He printed the Bible.|
GYPSE|A soft white rock that, when heated, gives plaster.|
GYROSCOPE|A device with a wheel that spins very fast and keeps its direction. It helps keep ships and planes steady, and it is inside phones.|
HAIKU|A very short Japanese poem of three lines (traditionally 5, 7 and 5 syllables), about one moment in nature.|
HAINE|A feeling of violent dislike toward someone, with the wish to harm them. The opposite of love. Hatred.|
HAÏTI|A Caribbean country on the west of the island of Hispaniola, the first independent Black republic (1804). Its capital is Port-au-Prince.|
HALLEBARDE|A weapon on a long pole, with an axe blade and a point. Swiss guards still carry them.|
HAMAC|A bed of cloth or net hung between two points, which swings. Invented by South American peoples. A hammock.|
HAMBURGER|A sandwich made of a round bun and a minced beef patty, with lettuce, cheese and sauce.|
HAMSTER|A small stocky rodent with stretchy cheeks, kept as a pet. It runs in its wheel at night.|
HANDBALL|A team sport where you score by throwing the ball by hand into a goal, on a court with a goalkeeper area. Played by seven.|
HANNIBAL|A Carthaginian general (247-183 BC) who crossed the Alps with his elephants to attack Rome in the Second Punic War.|
HANOÏ|The capital of Vietnam, in the north of the country.|
HARANGUE|A solemn and strong speech to a crowd or to soldiers, to convince or motivate them.|
HARENG|A silver sea fish that lives in shoals. It is eaten fresh, smoked or pickled. A herring.|
HARICOT|A legume plant whose seeds (white, red beans) or pods (green beans) are eaten. A bean.|
HARMONICA|A small instrument with metal reeds that you hold to your mouth and blow or draw air through. Typical of blues and country.|
HARPE|A large instrument with vertical strings plucked by the fingers. In pictures, angels play it. A harp.|
HASARD|What happens without a known cause or will: rolling a die, for example.|
HAUBERT|A long coat of chain mail that protected a knight's body.|
HAUT-DE-FORME|A stiff, tall, cylindrical man's hat made of silk, worn at ceremonies. The magician pulls a rabbit out of it.|
HAUT-PARLEUR|A device that turns an electric signal into sound and plays it: the speaker of a hi-fi, of a phone. A loudspeaker.|
HAUTBOIS|A woodwind instrument with a double reed and a clear, high sound. It gives the A to the orchestra. An oboe.|
HAVANE|The capital of Cuba, with its old American cars and its colonial district. Havana.|
HAWAÏ|An American archipelago in the Pacific, in the middle of the ocean, with volcanoes, surf beaches and the capital Honolulu. Hawaii.|
HÉDONISME|A belief or attitude that makes pleasure the goal of life.|
HÉGÉMONIE|The domination of one country, group or idea over the others.|
HÉLICE|A set of blades that turn around an axis to push a boat or a plane. Also: a spiral shape, like DNA. A propeller.|
HÉLIUM|A gas lighter than air that does not burn, symbol He. It makes balloons float and makes your voice high. Helium.|
HELSINKI|The capital of Finland, a port on the Baltic Sea.|
HÉMATITE|A red iron ore (iron oxide), one of the main sources of iron.|
HEMINGWAY|Ernest Hemingway (1899-1961), American writer, author of The Old Man and the Sea. Nobel Prize in 1954.|
HÉMISPHÈRE|Half of the Earth: North and South, or East and West. Also: half of the brain.|
HÉMISTICHE|Half a line of verse, split from the other half by a pause (the caesura). The alexandrine has two halves of six syllables.|
HÉMOGLOBINE|The red protein in red blood cells that carries oxygen in the blood.|
HÉPATITE|Swelling of the liver, caused by a virus (A, B, C), alcohol or drugs.|
HÉRALDIQUE|About coats of arms, or the study of them: their colours, shapes and rules of description.|
HÉRAUT|A medieval officer who carried messages, announced ceremonies and knew coats of arms. Figuratively: someone who announces.|
HERBE|A low green plant that covers the ground in meadows and lawns. Also: a scented or medicinal plant. Grass.|
HERCULE|A hero of Roman myth (Heracles for the Greeks), famous for his strength and his twelve labours.|
HÉRÉSIE|A teaching that differs from the official teaching of a religion. Figuratively: an opinion that shocks accepted ideas.|
HÉRISSON|A small night animal with a back covered in spines. When in danger, it rolls into a ball. It eats insects and slugs. A hedgehog.|
HÉRITIER|A person who receives an inheritance or takes over from someone. Figuratively: a continuer. An heir.|
HERMINE|A small animal with brown fur in summer and white in winter. Its white fur decorated kings' coats. A symbol of Brittany.|
HERMITAGE|A huge museum in Saint Petersburg, in the former Winter Palace of the tsars, with millions of works.|
HÉROÏNE|The main female character of a story. Also: a dangerous drug (mind the spelling). A heroine.|
HÉRON|A large wading bird with a long neck and long beak, which fishes standing still at the water's edge. A heron.|
HÉROS|The main character of a story. Also: a person who shows great courage. Feminine: heroine. A hero.|
HÊTRE|A large forest tree with smooth grey bark, which gives beechnuts. A beech.|
HEURE|A period of 60 minutes, one twenty-fourth of a day. Also: a precise moment of the day. An hour.|
HEXAGONE|A flat shape with six sides. By extension, a nickname for mainland France, whose shape resembles it. A hexagon.|
HIBISCUS|A tropical flower with big coloured petals. Some kinds make a red tea, bissap.|
HIBOU|A night bird of prey with big round eyes and tufts on its head (the "ears"). It flies silently. An owl.|
HIÉROGLYPHE|A sign of ancient Egyptian writing: a picture that stands for a sound, an idea or an object. Champollion read them in 1822.|
HIMALAYA|The highest mountain range in the world, in Asia, with Everest (8,849 m). Its name means "home of the snows".|
HIPPOCAMPE|A small fish whose head looks like a horse's and whose tail curls up. The male carries the eggs. A seahorse.|
HIPPOPOTAME|A big African mammal that spends the day in river water. The word means "river horse". A hippopotamus.|
HIRONDELLE|A small migrating bird with a forked tail, which comes back in spring. It builds its mud nest under roofs. "One swallow does not make a summer."|
HITBOX|An invisible zone around a video game character. It decides if a hit or a bullet touches you, not the picture on the screen.|His hitbox is smaller than his sprite, so the hit looks real but misses.
HIVER|The coldest season of the year, from December to March in the north: snow, short days. Winter.|
HOMARD|A big sea crustacean with large claws, dark blue when alive, which turns red when cooked. A lobster.|
HOMÉLIE|A simple talk by the priest at mass, to comment on the readings.|
HOMÈRE|A Greek poet of ancient times. He is said to have written the Iliad (the Trojan War) and the Odyssey (Ulysses' return). We know almost nothing about him, and some doubt he existed.|
HOMONYME|A word that is spelled or pronounced like another but has a different meaning.|"Vert", "verre" and "ver" are homonyms in French.
HONGRIE|A country in central Europe crossed by the Danube. Its capital is Budapest.|
HONNEUR|The feeling of your own dignity and keeping your promises. "Parole d'honneur" is a sacred promise.|
HÔPITAL|A place where the sick and injured are treated, with doctors, nurses and beds. A hospital.|
HOPLITE|A heavily armed soldier in ancient Greece (helmet, round shield, spear). He fought in tight lines called a phalanx.|
HORACE|A Latin poet of the 1st century BC, author of the Odes and the Art of Poetry. Also a hero in a play by Corneille.|
HORIZON|The far-off line where the sky seems to touch the land or sea. Figuratively: prospects for the future.|
HORLOGE|A large device that shows the time, fixed or placed: with a pendulum, with a dial. "Biological clock" is the natural rhythm of the body.|
HORMONE|A substance made by a gland and carried by the blood, which controls some body functions: growth, sleep, stress.|
HORTENSIA|A shrub with big balls of blue, pink or white flowers, depending on the soil's acidity. A hydrangea.|
HUBLOT|A small, round, thick window of a ship or a plane. Also: the glass door of a washing machine. A porthole.|
HUDSON|A river in New York State that flows into the Atlantic at New York.|
HUGO|Victor Hugo (1802-1885), French writer: Les Misérables, The Hunchback of Notre-Dame, and poems too.|
HUISSIER|A court officer who delivers summonses, records facts and has court decisions carried out.|
HUÎTRE|A shellfish that lives fixed to rocks, eaten raw. Some make pearls. An oyster.|
HUMÉRUS|The bone of the upper arm, between the shoulder and the elbow.|
HUMIDITÉ|The amount of water vapour in the air or in a material. Also: damp on the walls of a house. Humidity.|
HUMILITÉ|Real modesty, not thinking yourself better than others and knowing your limits. Humility.|
HUMUS|A dark, rich layer of soil made by the rotting of leaves and dead plants. It feeds plants.|
HUPPE|A bird with orange-brown, black and white feathers and a crest it can raise. The word also means this crest.|
HYDRAULIQUE|Working by the pressure of a liquid, like a car brake or a jack. Also: the science of how water flows.|
HYDROGÈNE|The lightest of all elements, symbol H. With oxygen it makes water. It is the fuel of stars.|
HYÈNE|A scavenger meat-eating mammal of Africa, whose cry sounds like a laugh. A hyena.|
HYGROMÈTRE|A tool that measures how wet the air is. The simplest ones use a hair, which gets longer when the air is humid.|
HYPERBOLE|A deliberate exaggeration to make an impact.|"I'm dying of hunger" is a hyperbole.
HYPOCAUSTE|The Roman heating system: hot air flowed under the floor and inside the walls.|
HYPOCRISIE|Pretending to have feelings, qualities or virtues that you do not have.|
HYPOTÉNUSE|The longest side of a right triangle, opposite the right angle. Pythagoras' theorem links it to the other two sides.|
HYPOTHÉNUSE|The longest side of a right triangle, opposite the right angle. The modern spelling is "hypoténuse". Pythagoras' theorem links it to the other two sides.|
HYPOTHÈQUE|A guarantee a bank takes on a property when it lends money. If the borrower does not repay, the bank can have it sold.|
HYPOTHÈSE|A guess made to explain something, which must be checked. A step in science. A hypothesis.|
IBIS|A large wading bird with a long beak curved downward. It was sacred in ancient Egypt.|
IBIZA|An island in the Balearics, in Spain, famous for its beaches and its club nights.|
IDÉAL|A model of perfection you wish to reach. Also: perfect, very suitable. Ideal.|
IDÉE|A thought, a picture in the mind, a plan you imagined. "Avoir une idée" means to find a solution. An idea.|
IDÉFIX|Obelix's little white dog in the Asterix comics. He cries when a tree is cut down. Dogmatix.|
IDÉOLOGIE|A set of ideas and beliefs of a group or party, which guides its action.|
IGUANE|A large American lizard, often green, with a saw-toothed crest on its back. An iguana.|
ÎLE|Land surrounded by water on all sides, in the sea, a lake or a river. An island.|
ILIADE|A poem by Homer about one part of the Trojan War, especially the anger of Achilles.|
ILLUSION|A misleading view of reality, like a mirage, an optical illusion. Also: a hope with no basis.|
IMAGE|A representation of an object by drawing, photo, cinema or mirror. Also: the idea you have of someone. A picture.|
IMMUNITÉ|The body's ability to resist germs and viruses, thanks to its defences. A vaccine strengthens it.|
IMPASSE|A street with no way out. Figuratively, a blocked situation with no possible solution. A dead end.|
IMPAVIDE|Not trembling before danger, without fear. A literary word.|
IMPERMÉABLE|Not letting water through. Also the name of a coat for rain. A raincoat.|
IMPERTINENT|Lacking respect, especially in a cheeky way, or speaking rudely without shame.|
IMPLUVIUM|A basin in the centre of the atrium of a Roman house, which caught rainwater from the roof.|
IMPÔT|Money citizens pay to the state to fund public services: schools, hospitals, roads. A tax.|
IMPRIMANTE|A machine linked to a computer that prints text or images on paper. A printer.|
INDE|A very populated country of South Asia, with the Taj Mahal and the Ganges. Capital: New Delhi. India.|
INDICE|A sign that helps you find something, as in an investigation or crosswords. Also: a figure used as a reference (price index). A clue.|
INDOLENT|Lacking energy, acting in a soft and lazy way.|
INDUS|A great river of Asia that crosses Pakistan. It gave its name to India.|
INÉLUCTABLE|Impossible to escape: it will certainly happen.|
INERTIE|The tendency of a body to keep moving or to stay at rest. Figuratively: a lack of reaction.|
INEXORABLE|Impossible to move or stop, relentless.|
INFAILLIBLE|Unable to be wrong or fail. For Catholics, the pope is on some questions of faith.|
INFARCTUS|The death of part of an organ because blood does not reach it. A myocardial infarction hits the heart.|
INFINITIF|The verb form that is not conjugated, the one in the dictionary: to eat, to finish, to take.|
INFIRMIÈRE|A health professional who cares for the sick under a doctor's orders: injections, dressings, monitoring. Masculine: infirmier. A nurse.|
INFLATION|A general, lasting rise in prices that lowers the value of money.|
INGÉNIERIE|All the work of designing and building technical systems: bridges, machines, software. Engineering.|
INGÉNIEUR|A specialist trained to design and lead technical projects: bridges, machines, software. An engineer.|
INGÉNU|Naive and sincere, saying things with simple honesty, like a child.|
INIQUE|Deeply unjust, against fairness.|
INQUISITION|A court of the Catholic Church that, in the Middle Ages and later, hunted heretics. It used torture.|
INSOLENCE|A disrespectful, provoking attitude or word that offends.|
INSULINE|A hormone made by the pancreas, which lowers blood sugar. People with diabetes lack it or resist it.|
INTÉGRALE|In mathematics, a tool that measures the area under a curve. In everyday use, the complete set of a work.|
INTÉGRITÉ|Complete honesty, the quality of someone who cannot be bribed. Also: the state of being whole.|
INTERNET|A worldwide network of computers linked together, which allows people to exchange information. The web is a part of it.|
INTESTIN|A long coiled tube in the belly, between the stomach and the anus, where digestion ends. It splits into the small and large intestine.|
INTRIGUE|The chain of events of a story, play or film. Also: a secret scheme to gain an advantage. A plot.|
INTUITION|Immediate knowledge of something without reasoning; a feeling in advance. "A good hunch". Intuition.|
IODE|Chemical element number 53, needed by the thyroid. Its tincture is used as an antiseptic.|
IONISATION|Turning atoms or molecules into ions by taking away or adding electrons.|
IRAK|A Middle Eastern country, cradle of Mesopotamia between the Tigris and the Euphrates. Its capital is Baghdad. Iraq.|
IRAN|A Middle Eastern country, formerly Persia, between the Caspian Sea and the Persian Gulf. Its capital is Tehran.|
IRIS|A flower with three upright petals and three drooping ones, often blue-violet. Also: the coloured part of the eye, and the messenger of the gods.|
IRLANDE|An island west of Great Britain, and a country whose capital is Dublin. Nicknamed "the Emerald Isle". Ireland.|
IRONIE|A way of mocking by saying the opposite of what you think, or an absurd situation that contradicts what was expected. Irony.|Saying "What lovely weather!" in the rain.
ISARD|The name for the chamois in the Pyrenees: a kind of mountain goat with horns curved like hooks.|
ISLANDE|A volcanic island in the North Atlantic, land of geysers and glaciers. Its capital is Reykjavik.|
ISOCÈLE|Said of a triangle with two sides of the same length. It also has two equal angles at the base.|
ISOLANT|A material that does not let electric current, heat or sound pass easily, like plastic or glass wool. An insulator.|
ISOTOPE|A kind of the same chemical element: the same number of protons but a different number of neutrons. Carbon 14, for example, is used to date old objects.|
ISRAËL|A Middle Eastern state created in 1948, on the Mediterranean. Its capital is Jerusalem; Tel Aviv is its biggest economic city. Israel.|
ISTANBUL|The biggest city in Turkey, across Europe and Asia, on the Bosphorus. Formerly Byzantium and then Constantinople.|
ISTHME|A narrow strip of land that links two larger lands and separates two seas.|The Isthmus of Panama joins North America and South America.
ITALIE|A country in southern Europe shaped like a boot, with Rome as its capital, birthplace of the Roman Empire and the Renaissance. Italy.|
JACINTHE|A spring flower in a cluster, very fragrant, growing from a bulb. A hyacinth.|
JACOBIN|A member of a political club in the French Revolution, in favour of a strong, central state. Today: a supporter of centralisation.|
JACTANCE|The attitude of someone who boasts in a proud way.|
JADE|A fine stone of deep green, much valued in China and among pre-Columbian peoples, cut into jewels or small statues.|
JAGUAR|A large spotted cat of South America, stockier than the leopard and a great swimmer.|
JAKARTA|The capital of Indonesia, on the island of Java, one of the biggest cities in the world.|
JAMAÏQUE|A Caribbean island, home of reggae and Bob Marley, and of the sprinter Usain Bolt.|
JAMBE|The limb of the body that carries its weight and is used to walk, from the hip to the foot. A leg.|
JAMBON|A salted, dried or cooked pork leg. White ham is cooked, the raw kind is dried. Ham.|
JAMBONNEAU|A small cut of pork from the knuckle or shoulder, salted or cooked, eaten on the bone.|
JAPON|An archipelago in East Asia, off the coast of China. Capital: Tokyo. It is called the "Land of the Rising Sun". Japan.|
JARDIN|A piece of land where you grow flowers, vegetables or trees, for pleasure or food. A garden.|
JARGON|Technical language of a job or a group, hard for others to understand.|
JASMIN|A shrub with small, very fragrant white flowers, used in perfume and to flavour tea. Jasmine.|
JASPE|An opaque rock rich in silica, red, yellow or green, used in jewellery and decoration.|
JAUNE|The colour of lemon, the sun and sunflowers. Between orange and green. Yellow.|
JAVA|An island of Indonesia, the most populated in the world, home of Jakarta. Also: a programming language, and a popular dance.|
JEANNE D'ARC|A young peasant girl from Lorraine (1412-1431) who helped Charles VII drive out the English. Burned at Rouen, made a saint in 1920. Joan of Arc.|
JEANNE|Joan of Arc (1412-1431), a young peasant girl from Lorraine who helped Charles VII drive out the English in the Hundred Years' War. Burned at Rouen, she is a saint.|
JÉRUSALEM|A holy city of Judaism, Christianity and Islam, in the Middle East. Jerusalem.|
JEU|An activity you do for fun, alone or with others: a board game, a video game. Also: a pack of cards. A game.|
JOIE|A strong feeling of happiness and pleasure, shown by smiling or laughing. Joy.|
JONQUILLE|A yellow spring flower with a long trumpet-shaped centre, close to the narcissus. A daffodil.|
JORDANIE|A Middle Eastern country, famous for the ancient city of Petra, cut into the rock. Its capital is Amman.|
JOUE|The fleshy, rounded part on each side of the face, under the eyes. "Tendre l'autre joue" means to forgive. A cheek.|
JOUEUR|A person who takes part in a game or a sport. Also: a person who likes to gamble. A player.|
JOULE|A unit of energy, symbol J, named after the English physicist James Joule.|
JOUR|A period of 24 hours, the time the Earth takes to spin once. Also: the light period (the day dawns). A day.|
JOURDAIN|A small river of the Middle East, flowing into the Dead Sea. By tradition, Jesus was baptised in it.|
JOURNAL|A daily publication of news, or a notebook where you write your thoughts each day. Also: the TV news. A newspaper, a diary.|
JOUTE|A fight on horseback between two knights with lances, at a medieval tournament. Figuratively: a debate or contest between rivals.|
JOYSTICK|A lever controller you tilt to steer a character or a plane in a video game.|
JUBILATION|Great joy that is openly shown.|
JUDO|A Japanese martial art based on throws and holds, meaning "the gentle way".|
JUGE|A magistrate who delivers justice, settles a dispute or tries an accused person. Also: a referee in a contest. A judge.|
JUMENT|A female horse.|
JUPE|A women's garment that covers the body from the waist down, without separating the legs. A skirt.|
JUPITER|The biggest planet of the solar system, a gas giant with a Great Red Spot. King of the Roman gods.|
JURA|A mountain range between France and Switzerland. Also: a département and a geological period (the Jurassic) when dinosaurs lived.|
JURÉ|A citizen chosen by lot to take part in judging crimes in the assize court, with the judges. A juror.|
JURIDICTION|The power to give justice, or the court that does it. It also marks the area of a court.|
JUS|A liquid taken from a fruit or vegetable by pressing. Also: the sauce of cooked meat. Juice.|
JUSTICE|The principle that gives each person what they are due. Also: the institution that judges disputes (the courts).|
KABOUL|The capital of Afghanistan, in a mountain valley.|
KAFKA|Franz Kafka (1883-1924), a German-language writer born in Prague, author of The Trial and The Metamorphosis. "Kafkaesque" means absurd and scary.|
KALAHARI|A large semi-dry desert in southern Africa, covering part of Botswana and Namibia.|
KANGOUROU|An Australian marsupial that moves by hopping on its strong back legs. The female carries her young in a pouch. A kangaroo.|
KARATÉ|A Japanese martial art based on punches, kicks and elbow strikes. It means "empty hand".|
KEBAB|Meat grilled on a vertical spit, cut in thin slices and served in bread with raw vegetables and sauce.|
KELVIN|The unit of temperature in the international system. 0 kelvin is absolute zero, −273.15 °C.|
KENYA|An East African country, crossed by the equator, famous for its safaris. Capital: Nairobi.|
KETCHUP|A red sauce made of tomato and vinegar, put on chips and burgers.|
KIEV|The capital of Ukraine, on the Dnieper, a thousand-year-old city with golden-domed churches. Kyiv.|
KIWI|A fruit with brown, hairy skin and green flesh full of small black seeds, rich in vitamin C. Also: a bird of New Zealand.|
KLIMT|Gustav Klimt (1862-1918), an Austrian painter of symbolism and Art Nouveau, known for The Kiss and his gold.|
KOALA|A small Australian marsupial with grey fur, which lives in eucalyptus trees and sleeps most of the day.|
KRAKEN|A giant sea monster from Scandinavian legends that pulled ships down into the deep. It looks like a huge octopus.|
LABYRINTHE|A network of paths where it is easy to get lost. The most famous one, in Greek legend, held the Minotaur.|
LAC|A stretch of fresh water surrounded by land, bigger than a pond: Lake Geneva, Lake Annecy. A lake.|
LACET|A thin cord used to tighten and close a shoe. Also: a tight bend of a mountain road. A shoelace.|
LAFONTAINE|Jean de La Fontaine (1621-1695), French poet famous for his Fables: The Crow and the Fox, The Grasshopper and the Ant...|
LAG|The delay between a player's action and the game's answer in an online game, caused by a slow connection.|
LAGON|A calm, shallow stretch of water, sheltered from the sea by a coral reef or an atoll.|
LAGOS|The biggest city in Nigeria, on the Atlantic coast, and one of the most crowded in Africa.|
LAGUNE|A stretch of shallow salt water separated from the sea by a strip of sand. Venice is built on a lagoon.|
LAIT|A white liquid made by mammals to feed their young. We drink mostly cow's. Milk.|
LAMA|A mammal of the Andes close to the camel, used as a pack animal, which spits. Also: a Tibetan monk. A llama.|
LAMANTIN|A large plant-eating sea mammal with a round body and a paddle-shaped tail. Also called a "sea cow".|
LAMARTINE|Alphonse de Lamartine (1790-1869), French romantic poet, author of the Méditations poétiques ("Le Lac"), and a politician.|
LAMPE|A device that gives light, with a bulb, electric or oil. A lamp.|
LANGOUSTE|A large sea crustacean with no claws and long antennae, with very prized flesh. Not the same as a lobster.|
LANGUE|A moving organ of the mouth, used to taste, swallow and speak. Also: a people's system of words (French, English). A tongue, a language.|
LANTERNON|A small glass tower on top of a roof or a dome, which lets in light.|
LAPIN|A small mammal with long ears and a short tail, which digs burrows. It likes carrots. A rabbit.|
LAPIS-LAZULI|A stone of a deep blue colour. Ground up, it gave the very precious ultramarine pigment.|
LAPONIE|A region of northern Europe, beyond the Arctic Circle, shared by Norway, Sweden, Finland and Russia. By tradition, Santa Claus lives there. Lapland.|
LARYNX|An organ in the throat, between the pharynx and the windpipe. It holds the vocal cords and makes the voice.|
LASAGNE|An Italian dish of wide sheets of pasta layered with meat, tomato sauce and béchamel, baked with a gratin top. Lasagne.|
LASER|A beam of very concentrated light, of a single colour, used in surgery, in reading discs or in cutting. An English acronym.|
LASSITUDE|Tiredness of body or mind, together with a lack of will.|
LATENCE|The delay between an action and its answer, especially the time data takes on a network. In online games we say "lag".|
LATENT|Existing without showing, hidden but ready to appear.|A hidden conflict.
LATITUDE|The position of a place north or south of the equator, measured in degrees. The parallels mark it.|
LAUDATIF|Full of praise.|He wrote a glowing article about this film.
LAURIER|A shrub whose leaves flavour dishes and go in the bouquet garni. The Romans crowned winners with it. Bay.|
LAVABO|A fixed basin with a tap, in a bathroom, where you wash your hands and face. A washbasin.|
LAVANDE|A scented plant with purple flowers. Its fields colour Provence in summer. Lavender.|
LAVE-GLACE|A car device that sprays liquid on the windscreen to clean it. Also: the liquid itself.|
LAVE-LINGE|A machine that washes clothes, with a rotating drum. Also called "machine à laver". A washing machine.|
LAVE|Melted rock that flows out of an erupting volcano and hardens as it cools. Lava.|
LAVIS|A way of drawing or painting with ink or colour mixed with a lot of water. It gives clear shades and soft gradients.|
LAVOIR|A public basin where laundry was washed by hand in a village.|
LÉGENDE|A popular story mixing real facts and imagination, passed down through generations. Also: the text that explains the signs on a map.|
LÉGION|A large unit of the Roman army (up to about 5,000 soldiers). Today: the "Foreign Legion", a corps of the French army. Also: a great number.|
LÉGISLATEUR|The one(s) who make laws: in France, Parliament (the National Assembly and the Senate).|
LEGO|A game of small plastic bricks that you snap together to build all kinds of objects. A Danish brand born in 1932.|
LÉGUME|A garden plant whose leaves, stems, roots, flowers or fruit are eaten: carrot, spinach, courgette. A vegetable.|
LÉGUMINEUSE|A plant whose seeds grow in a pod: bean, lentil, pea. Rich in protein.|
LÉMURIEN|A small primate, like the ring-tailed lemur, that lives in Madagascar.|
LENTILLE|A small flat seed, brown or green, a legume rich in protein. Green lentils from Le Puy are well known. Also: an optical glass. A lentil, a lens.|
LENTILLES|Small flat seeds cooked in a savoury dish, notably with petit salé (pork). Rich in iron and protein. Lentils.|
LÉONARD|Leonardo da Vinci (1452-1519), an Italian painter, inventor and scholar of the Renaissance, author of the Mona Lisa and The Last Supper.|
LÉOPARD|A large spotted cat of Africa and Asia, which climbs trees and drags its prey up. The black panther is a variant.|
LESSIVE|A product to wash clothes. Also: the act of washing (faire la lessive). Laundry detergent.|
LÉTHARGIE|Deep, long sleep, or a state of numbness and complete inactivity.|
LETTRE|A sign of the alphabet (A, B, C...). Also: a written message sent by post. A letter.|
LEVIER|A stiff bar that turns around a point, to lift a load with less effort. Figuratively: a means of action. A lever.|
LEVRAUT|A young hare, before it is an adult.|
LEXIQUE|A small dictionary of a language or of a specific field. Also: all the words of a language.|
LÉZARD|A small reptile with four legs and a long tail, which warms itself in the sun. Its tail grows back if cut. A lizard.|
LIBAN|A Middle Eastern country on the Mediterranean, whose flag has a cedar. Its capital is Beirut. Lebanon.|
LIBELLULE|An insect with four big clear wings, which flies near water and hunts mosquitoes. A dragonfly.|
LIBERTÉ|The power to act and choose without constraint, while respecting others. "Liberté, égalité, fraternité" is the motto of France. Freedom.|
LIBRAIRE|A shopkeeper who sells books in a bookshop. A bookseller.|
LIBYE|A North African country on the Mediterranean, mostly desert. Its capital is Tripoli.|
LICORNE|A legendary animal like a white horse with a twisted horn on its forehead. A symbol of purity in legends. A unicorn.|
LIEN|A clickable element on a web page that leads to another page. Also: a relationship between two people or things. A link.|
LIERRE|An evergreen climbing plant that clings to walls and trees. Ivy.|
LIEU-DIT|A place in the countryside with its own name, often old, which is not a village.|
LIEU|A sea fish close to cod, like pollock, very common on our plates.|
LIÈVRE|A mammal like a big rabbit, with long ears and strong back legs, very fast. In the fable he loses to the tortoise. A hare.|
LIGAMENT|A strong band of tissue that links two bones and holds a joint. A sprain stretches or tears one.|
LIGNE|A continuous stroke, straight or curved. Also: a row of people or words, or a transport line. A line.|
LIGUE|A union of people, towns or countries to defend a common aim. Also: a sports league.|
LILAS|A shrub whose clusters of small mauve or white flowers, very fragrant, open in spring. A lilac.|
LILLE|The capital of French Flanders and of the North, a big city in northern France, known for its Braderie flea market.|
LIMA|The capital of Peru, on the Pacific coast.|
LIMOGES|A town in Limousin, famous all over the world for its porcelain.|
LIMON|The side piece of a staircase that holds the steps. Another meaning: fine mud left by a river.|
LINTEAU|A horizontal beam above a door or window that holds up the wall.|
LION|A large African cat with tawny fur, the male having a mane. It is called the "king of the animals". A lion.|
LIQUIDE|A state of matter that flows and takes the shape of its container, like water. Also: cash money. Liquid.|
LISBONNE|The capital of Portugal, built on seven hills by the Tagus, famous for its yellow trams. Lisbon.|
LIT|A piece of furniture where you sleep, made of a base, a mattress and sheets. Also: the bottom of a river. A bed.|
LITERIE|Everything that makes up a bed: base, mattress, sheets, duvets, pillows. Bedding.|
LITHIUM|The lightest metal, very reactive, used in phone and electric car batteries.|
LITIGE|A disagreement between two sides, which a court may have to decide.|
LITTÉRAIRE|About literature, letters. A literary person loves books. In schools: the literature stream (L).|
LIVERPOOL|A port in England, the birthplace of the Beatles, also famous for its football club.|
LIVRE|A set of printed, bound pages that you read. Also: an old currency (pound sterling). A book.|
LOBBY|In an online game, a waiting room where players meet before the match. Outside games: a pressure group.|
LOCATAIRE|A person who rents a home and pays rent to the owner. A tenant.|
LOGARITHME|A function that answers: "what power must I raise the base to, to get this number?" It turns multiplications into additions.|In base 10, the logarithm of 1,000 is 3, because 10 × 10 × 10 = 1,000.
LOGICIEL|A set of programs that lets a computer do a specific task: word processing, a game, a browser. Software.|
LOGIQUE|The art of reasoning correctly: linking ideas in a clear order, without contradiction.|If all cats are animals and Felix is a cat, then Felix is an animal.
LOI|A compulsory rule made by political power that everyone must follow. In France it is voted by Parliament. A law.|
LOIR|A small rodent with a long bushy tail. It sleeps all winter in a hole. In French, "sleep like a dormouse" means sleep very well.|
LOIRE|The longest river in France (1,006 km), lined with Renaissance castles: Chambord, Chenonceau...|
LONDRES|The capital of the United Kingdom, on the Thames, with Big Ben, Tower Bridge and Buckingham Palace. London.|
LONGITUDE|The position of a place east or west of the Greenwich meridian, measured in degrees.|
LONGUE-VUE|An optical tube to look far away, like the one sailors use.|
LOOT|In a video game, the prize left by a beaten enemy or found in a chest: weapons, money, gear.|
LOQUACE|Who likes to talk a lot, talkative.|
LORIENT|A Breton port in Morbihan, where the Festival Interceltique is held each summer. Its name comes from "l'Orient", the India Company.|
LOSANGE|A four-sided shape with four equal sides, like a tilted square. A rhombus or diamond.|
LOT|A river in south-west France, a tributary of the Garonne, that flows through Cahors. Also: a share of a set, as in a lottery.|
LOTTE|A sea or freshwater fish with a big head and a thin tail and firm flesh. Also called monkfish.|
LOTUS|An aquatic flower sacred in India and Egypt, which rises above the water. A symbol of purity.|
LOUCHE|A big deep spoon with a long handle, to serve soup or sauce. Also: suspicious or doubtful. A ladle, or shady.|
LOUIS XIV|King of France from 1643 to 1715, nicknamed the Sun King. He had Versailles built and reigned for 72 years, the longest reign in Europe.|
LOUIS|A first name of sixteen kings of France, from Louis I to Louis XVIII. Also: an old gold coin (louis d'or).|
LOUP|A wild animal close to the dog, living in packs in forests and howling at the moon. A wolf.|
LOUTRE|A water mammal with thick fur, a great swimmer, which eats fish. Once hunted a lot. An otter.|
LOUVETEAU|A wolf cub. Also: a young scout aged 8 to 11.|
LOUVRE|The largest art museum in the world, in Paris, a former palace of the kings of France, where you can see the Mona Lisa. Its glass pyramid dates from 1989.|
LOYER|The sum you pay regularly to rent a home or premises. Rent.|
LUCARNE|A small window built into a roof to light the attic.|
LUCIDITÉ|The ability to see things as they are, clearly, without illusions.|
LUCKY LUKE|A comic cowboy who "shoots faster than his shadow", created by Morris, a hero of the Wild West.|
LUMIÈRE|Radiation that makes things visible. It travels at about 300,000 km per second, the fastest thing known. Light.|
LUNE DE MIEL|A trip or a happy time after the wedding. Figuratively: a happy start of a relationship. Honeymoon.|
LUNE|The only natural satellite of the Earth. It takes about a month to go around us and changes shape with its phases. The Moon.|
LUNETTES|A pair of lenses in a frame, worn to correct your sight or protect your eyes from the sun. Glasses.|
LUTH|An old plucked string instrument with a round body shaped like half a pear and a bent neck. An ancestor of the guitar.|
LUXEMBOURG|A small country in western Europe (a grand duchy) between France, Belgium and Germany, and its capital. Also: a palace and garden in Paris.|
LYNX|A wild cat with spotted fur and ears ending in tufts of hair, shy and rare in Europe.|
LYON|A big city in the Rhône, between the Rhône and the Saône. Famous for its food, the Festival of Lights and its traboules, covered passages between two streets.|
LYRIQUE|Said of a poem or work that expresses strong personal feelings. Lyric art also means opera.|
MACARON|A small round biscuit, crisp outside, soft inside, made with almonds, filled with cream, ganache or jam.|
MACHICOULIS|A gallery sticking out at the top of a wall, with openings to drop stones and objects on attackers.|
MÂCHOIRE|Each of the two mouth bones that hold the teeth, one top, one bottom, allowing you to chew. A jaw.|
MAÇON|A worker who builds walls and buildings with bricks, stones and mortar. A mason.|
MADAGASCAR|A large island in the Indian Ocean, east of Africa, famous for its lemurs and baobabs.|
MADELEINE|A small soft cake shaped like a shell. In Proust, it brings back a whole world of childhood memories.|
MADRID|The capital of Spain, in the middle of the country, famous for the Prado museum and its football club, Real.|
MAFALDA|An Argentine girl, the heroine of a comic by Quino. She cares about politics and hates soup.|
MAGASIN|A place where products are sold to customers. A synonym of shop.|
MAGIE|The art of producing surprising, supernatural or seemingly impossible effects: spells, tricks. Also: charm. Magic.|
MAGISTRAT|A person who delivers justice (a judge) or acts for society (a prosecutor).|
MAGMA|Melted rock inside the Earth. When it comes out of a volcano, it is called lava.|
MAGNANIME|Generous and noble, especially when forgiving a beaten enemy.|
MAGNÉTISME|The property of some bodies to attract or push away iron, like a magnet. The Earth itself acts like a giant magnet.|
MAGNÉTITE|An iron ore that is naturally magnetic: the "lodestone".|
MAGNOLIA|A tree or bush with big white or pink flowers in spring.|
MAILLOT|A sports garment covering the upper body, in a team's colours. Also: a swimsuit, the yellow jersey of the Tour de France. A shirt, a jersey.|
MAIN|The end of the arm, with five fingers, used to touch, hold and grasp. A hand.|
MAIRE|An elected official who runs a commune, with the town council, for six years. A mayor.|
MAÏS|A cereal with big yellow cobs, which gives grain for food (popcorn, polenta) and for cattle. It comes from America. Corn.|
MAISON|A building where you live. Also: home, family, or a company (publishing house). A house.|
MAJORQUE|The largest of the Balearic Islands (Spain), in the Mediterranean, with many tourists. Its capital is Palma.|
MAL DE MER|Nausea and dizziness felt by some passengers because of a boat's movement. Seasickness.|
MAL-AIMÉ|Not valued as much as deserved, or not loved as one should be.|
MAL-ÊTRE|A feeling of unease, sadness or discomfort, moral or physical, with no clear cause.|
MALACHITE|A bright green, banded mineral made of copper. Used for decorative objects and as a pigment.|
MALI|A West African country with no coast, with the historic city of Timbuktu and the Niger river. Capital: Bamako.|
MALICE|A tendency to tease, light mischief. Also: intent to harm. "Sans malice" means with no bad intent.|
MALLARMÉ|Stéphane Mallarmé (1842-1898), French symbolist poet, author of L'Après-midi d'un faune and Un coup de dés jamais n'abolira le hasard.|
MALTE|A small island country in the Mediterranean, south of Sicily. Its capital is Valletta. The Knights of Malta lived there. Malta.|
MAMMOUTH|A prehistoric elephant covered in long hair, with big curved tusks, which died out about 4,000 years ago. A mammoth.|
MANDARINE|A small citrus fruit close to the orange, with thin skin that is easy to peel, sweet taste. A mandarin.|
MANDAT|The time during which an elected person holds office (five years for the president). Also: a payment document, or power given to someone. A term of office.|
MANDOLINE|A small plucked string instrument, born in Naples, with a lively, trembling sound. Also: a kitchen tool to slice thinly.|
MANDRAGORE|A plant whose root looks like a small human body. In legends it screamed a deadly scream when pulled out.|
MANET|Édouard Manet (1832-1883), French painter who opened the way to impressionism, author of Luncheon on the Grass and Olympia.|
MANETTE|A small box with buttons that you hold to control a video game or a console. Also: a hand-operated lever. A controller.|
MANGROVE|A forest of trees standing in water along tropical coasts, which protects the shore.|
MANIFESTE|A public text where a group sets out its principles or programme: the Communist Manifesto. Also: obvious.|
MANILLE|The capital of the Philippines. Manila.|
MANTEAU|A long, warm garment worn over others to protect from cold. A coat.|
MANUSCRIT|A text written by hand. Also: the text of a book before it is printed, sent by the author to a publisher.|
MAQUEREAU|A sea fish with a striped blue back and oily flesh, eaten grilled or tinned. A mackerel.|
MARAIS|Land covered with shallow standing water and full of reeds. Also: a district of Paris. A marsh.|
MARATHON|A 42.195 km foot race, in memory of a Greek soldier's run from Marathon to Athens. Figuratively: an endurance test.|
MARBRE|A hard limestone rock that can be polished, used for statues, floors and monuments. Carrara marble is famous. Marble.|
MARCHÉ|A public place where traders sell their goods, often outdoors. Also: all economic trade. A market.|
MARÉCAGE|Wet, muddy ground covered with standing water and plants. Synonym: marsh.|
MARÉCHAL|The highest rank in the French army, an honorary title. In the Middle Ages, he looked after the horses. A "maréchal-ferrant" shoes horses.|
MARÉE|The regular rise and fall of the sea level, caused by the pull of the Moon. About two high tides a day. The tide.|
MARGUERITE|A white flower with a yellow heart, found in meadows. You pull its petals saying "he loves me, he loves me not".|
MARIN|A person who works on a boat. Also: about the sea (sea breeze). A sailor.|
MARMELADE|A citrus jam, like orange, with pieces of fruit or peel. Or a very cooked fruit compote.|
MARMITE|A large cooking pot with two handles and a lid, for soups and stews.|
MARMOTTE|A big mountain rodent that lives in a family in a burrow and hibernates in winter. It whistles to warn of danger. A marmot.|
MARNE|A tributary of the Seine, flowing through Champagne. The Battle of the Marne stopped the German army in 1914.|
MAROC|A North African country, west of Algeria, known for Marrakech and Casablanca. Capital: Rabat. Morocco.|
MARRON|A brown colour, like a chestnut or chocolate. Also: the fruit of the horse chestnut tree.|
MARRONNIER|A large ornamental city tree, with big leaves and cone-shaped flowers. Its conkers cannot be eaten. A horse chestnut.|
MARSEILLE|The oldest city in France, a big Mediterranean port, founded by Greeks from Phocaea around 600 BC. It is called "the Phocaean city".|
MARTEAU|A tool made of a metal head on a handle, to hit things and drive nails. Also: one of the small bones in the ear. A hammer.|
MARTINIQUE|An island of the French West Indies, volcanic (Mount Pelée), an overseas département of France. Its capital is Fort-de-France.|
MARTYR|A person who suffers death or pain rather than give up their faith or ideas. The Greek word means "witness".|
MASSE|The amount of matter in a body, measured in kilograms. Not the same as weight, which depends on gravity. Also: a crowd, or a big hammer.|
MAT|In chess, when the king is attacked and cannot escape: the game is won. Also: not shiny, with no reflection.|
MATELAS|A big padded piece you sleep on, placed on the bed base. A mattress.|
MATHS|Short for "mathématiques": the science of numbers, shapes and logical reasoning. Maths.|
MATIÈRE|What bodies are made of: solid, liquid or gas. Also: a school subject, or a substance (fat content).|
MATIN|The start of the day, from dawn until noon. Morning.|
MATISSE|Henri Matisse (1869-1954), French painter, leader of fauvism, known for his pure colours and for The Dance.|
MATRICE|A table of numbers in rows and columns, used for calculation in mathematics and computing. Also: a mould from which copies are made.|
MATTERHORN|The German name of the Cervin, a pyramid-shaped mountain 4,478 m high, on the border of Switzerland and Italy.|
MAUPASSANT|Guy de Maupassant (1850-1893), French writer, master of the short story and author of the novel Bel-Ami.|
MAURICE|An island in the Indian Ocean, east of Madagascar, where the dodo, a now extinct bird, lived. Its capital is Port Louis.|
MAYONNAISE|A cold sauce made of egg and oil whisked together, flavoured with mustard and vinegar. It goes with hard-boiled eggs and chips.|
MAZARIN|An Italian-born cardinal, minister of Louis XIII, then main adviser to the regent Anne of Austria. He trained the young Louis XIV and faced the Fronde.|
MÉANDRE|A wide S-shaped curve made by a river in a plain. The word comes from a very winding river in Turkey.|
MÉCANIQUE|The science of movements and forces. Also: all the parts of a machine. Mechanics.|
MÉCRÉANT|Who does not believe in God or in the main religion. An old word.|
MÉDAILLE|A stamped piece of metal given as a prize (gold, silver, bronze), or in memory of an event or a saint. A medal.|
MÉDECIN|A health professional who treats the sick and prescribes treatments after long studies. A doctor.|
MÉDIANE|The value that splits a list of numbers into two equal halves. In geometry: a line from a corner to the middle of the opposite side.|
MÉDIÉVAL|About the Middle Ages, the period between 476 and about 1492. It brings to mind castles and knights. Medieval.|
MÉDIOCRE|Not above average, of rather low quality: a poor piece of work. Mediocre.|
MÉDUSE|A clear sea animal shaped like an umbrella, with stinging tentacles. In myth, a monster with snakes for hair. A jellyfish.|
MÉKONG|A great river of Southeast Asia, crossing China, Laos, Thailand, Cambodia and Vietnam.|
MÉLANCOLIE|A vague, gentle sadness, often with no clear cause, mixed with daydreaming. The Romantics praised it a lot.|
MELBA|A dessert made with peach, vanilla ice cream and raspberry sauce. It was created to honour the singer Nellie Melba.|
MÉLÈZE|A mountain conifer that loses its needles in winter. Its wood is strong.|
MÉLODIE|A series of notes that forms a tune you can sing or hum.|
MELON|A big round fruit with sweet, fragrant flesh, from the squash family. Also: a round hat.|
MEMBRANE|A thin, flexible wall around a cell or between parts, that lets only some substances through.|
MÉMOIRE|The brain's ability to record, keep and find information. In computing: a part that stores data.|
MÉMOIRES|A person's own account of their life and the events they saw. General de Gaulle's are famous. Memoirs.|
MÉNESTREL|In the Middle Ages, a musician and singer tied to a lord, or travelling from castle to castle.|
MENHIR|A long stone standing upright, put up in prehistoric times, often in Brittany, as at Carnac.|
MÉNISQUE|A small crescent-shaped piece of cartilage in the knee. It softens shocks between the thigh bone and the shin bone. Athletes often tear it.|
MENSONGE|A false statement made to deceive. The opposite of truth. A lie.|
MENTHE|A scented plant with fresh leaves, used in herbal tea, in syrup or in mint tea. Mint.|
MENUISIER|A craftsman who works wood to make doors, windows, furniture or stairs. A carpenter.|
MÉPRIS|The feeling of someone who judges a person or thing unworthy of respect or attention. Contempt.|
MER|A large area of salt water, smaller than an ocean: the Mediterranean, the North Sea. A sea.|
MERCENAIRE|A professional soldier who fights for money, not to defend a country or a cause.|
MERCURE|A metal that is liquid at room temperature, toxic, symbol Hg. Also: the planet closest to the Sun, and the Roman messenger god.|
MÉRIDIEN|An imaginary half-circle linking the two poles. The Greenwich meridian, the original one, passes through London.|
MERLE|A bird with black feathers and an orange-yellow beak in the male, which sings and whistles lovely tunes. A blackbird.|
MÉSANGE|A small lively bird with colourful feathers (the blue tit, the great tit), which eats insects and visits feeders in winter. A tit.|
MESSAGE|Information, written or spoken, passed to someone. Also: the main idea of a work.|
MÉTABOLISME|All the chemical changes in a living thing: making, changing and using energy.|His basal metabolism burns energy even at rest.
MÉTALLURGIE|The science and industry of taking metals from their ores and working them.|
MÉTAPHORE|A figure of speech that compares two things without using "like".|"This man is a lion" means he is brave.
MÉTÉORITE|A piece of rock or metal from space that fell on Earth. When it crosses the atmosphere it glows: it is a shooting star.|
MÉTRO|An underground train in big cities. Short for "chemin de fer métropolitain". The Paris metro dates from 1900.|
MÉTRONOME|A device that beats a steady, adjustable pulse, to play a piece at the right speed.|
METZ|A town in Lorraine, the main town of Moselle, with a big cathedral with huge stained-glass windows and a Centre Pompidou.|
MEURTRIÈRE|A narrow slit in a castle wall, to shoot an arrow or weapon without being hit. As a feminine noun: a woman who killed.|
MEUSE|A river in north-east France that flows through Belgium and the Netherlands. It runs by Verdun.|
MEXIQUE|A country in North America, the former land of the Aztecs and Mayas. Its capital is Mexico City. Mexico.|
MI-FIGUE|The expression "mi-figue, mi-raisin": neither good nor bad, half amused and half annoyed.|He welcomed me with a half-amused, half-annoyed smile.
MI-TEMPS|The break between the two halves of a match. Also: part-time work (à mi-temps). Half-time.|
MICA|A mineral that splits into thin, shiny, clear sheets. It is found in granite.|
MICHEL-ANGE|Michelangelo (1475-1564), Italian sculptor, painter and architect of the Renaissance: David, the ceiling of the Sistine Chapel.|
MICRO-ONDES|An oven that heats food fast using electromagnetic waves. Great for warming up. A microwave.|
MICRO|A device that picks up voice or sounds and turns them into an electric signal to amplify or record them. Short for microphone.|
MICROBE|A tiny living thing, visible only under a microscope, like a bacterium. Some cause diseases, many are useful.|
MICRON|One thousandth of a millimetre, written µm. A hair is about 70 microns thick.|
MICROSCOPE|An instrument that enlarges things too small to see with the naked eye, like cells or germs.|
MIEL|A sweet substance made by bees from flower nectar. Honey.|
MIGRAINE|A strong headache, often on one side, with nausea and sensitivity to light. A migraine.|
MIGRATION|The movement of a population or animals from one place to another. Swallows migrate every autumn.|
MILAN|A big city in northern Italy, the capital of fashion and football (Inter, AC Milan), with its Gothic cathedral and La Scala. Also: a bird of prey (a kite). Milan.|
MILICE|An armed group made of citizens, which is not part of the regular army. During the Occupation, an organisation that worked with the Nazis.|
MIMOSA|A shrub with small fluffy yellow balls, which flowers in winter in the south. Also: a cocktail of champagne and orange juice.|
MINERAI|A rock holding a metal in a quantity worth mining, which is taken from a mine and treated to get the metal.|
MINISTRE|A member of the government, in charge of a field (health, education). The Prime Minister leads the government. A minister.|
MINOTAURE|A monster from myth, half man and half bull, locked in the Labyrinth of Crete. Theseus killed it.|
MINUTE|A period of 60 seconds, one sixtieth of an hour. A minute.|
MIRABELLE|A small, sweet yellow plum from Lorraine, used for jam and a brandy.|
MIRADOR|A lookout tower from which you watch the surroundings, like in a camp or a prison.|
MIRAGE|An optical illusion in deserts where you think you see water far away. Figuratively: a misleading illusion.|
MIROIR|A polished surface that reflects images. Figuratively: something that shows something truly. A mirror.|
MISSISSIPPI|A great river of the United States that crosses the country from north to south to the Gulf of Mexico. It runs by New Orleans.|
MISTRAL|A violent, cold and dry wind that blows in the Rhône valley and Provence, from north to south.|
MITAINE|A glove that leaves the fingers bare, or has one space for the four fingers together.|
MITOSE|When one cell divides into two identical cells with the same number of chromosomes. This is how the body grows and heals.|
MODÉRATEUR|On a forum, a person who checks that the rules are followed and removes banned messages. More widely: someone who calms things.|
MODÉRATION|Staying within the right limits, avoiding excess, in your acts, words or opinions.|
MOELLE|Soft tissue in the centre of bones that makes blood cells. The spinal cord, though, is in the spine and carries messages from the brain.|
MOELLON|A rough or barely cut building stone, used to make walls.|
MOINEAU|A small brown and grey bird, very common in towns, living near houses and eating seeds and crumbs. A sparrow.|
MOIS|A period of one twelfth of a year: January, February... It lasts 28 to 31 days. A month.|
MÔLE|A big breakwater that protects a port. Also: a unit of amount of substance in chemistry.|
MOLÉCULE|A group of atoms joined together. Water is a molecule: two hydrogen atoms and one oxygen atom (H2O).|
MOLIÈRE|A great playwright of the 17th century (1622-1673), author of comedies like The Misanthrope, The Miser and Tartuffe.|
MOMIE|A human or animal body kept after death by embalming, as in ancient Egypt. A mummy.|
MONARCHIE|A political system led by a king or a queen, whose power usually passes down in the family.|
MONASTÈRE|A building where monks or nuns live, away from the world. The abbey of Mont-Saint-Michel is one. A monastery.|
MONET|Claude Monet (1840-1926), French impressionist painter, author of Impression, Sunrise, the Water Lilies and the Rouen cathedral series.|
MONGOLIE|A country in central Asia, between Russia and China, with huge steppes, home of Genghis Khan. Its capital is Ulaanbaatar.|
MONNAIE|Money in the form of coins or notes, used to pay. Also: what you get back after paying. Change.|
MONOLOGUE|A speech that a character gives alone, or aloud, with nobody to answer. In plays, it shows his thoughts.|
MONT-BLANC|The highest peak in the Alps and western Europe (4,805 m), between France and Italy. The roof of western Europe.|
MONTAGNE|A large natural rise in the ground, higher than a hill. A mountain.|
MONTAIGNE|Michel de Montaigne (1533-1592), a French Renaissance writer, author of the Essays, where he describes himself honestly.|
MONTPELLIER|A big city in the Hérault, in Languedoc, lively and full of students, by the Mediterranean.|
MONTRE|A small clock worn on the wrist. Also: the verb "montrer" conjugated (il montre). A watch.|
MONTRÉAL|The biggest French-speaking city in America, in Quebec, on an island in the Saint Lawrence. Montreal.|
MOQUETTE|A floor covering of thick cloth fixed over the whole surface of a room. A carpet.|
MORALE|The set of rules of conduct that tell good from bad. Also: the lesson of a story (the moral of the fable). Morals.|
MORSE|A large sea mammal of Arctic seas, with long tusks and whiskers. Morse code, though, comes from an inventor. A walrus.|
MORUE|A fish of the North Atlantic, eaten fresh or salted and dried. Brandade is made of cod.|
MOSAÏQUE|A decoration made of small pieces of stone, glass or ceramic put together to form a picture. Typical of ancient Rome.|
MOSCOU|The capital of Russia, with the Kremlin and Red Square. Moscow.|
MOSELLE|A river in north-east France that waters Metz, a tributary of the Rhine. It also gives its name to a département.|
MOT DE PASSE|A secret series of characters that gives access to an account or device. It is better if it is long and unique. A password.|
MOT|A set of letters or sounds that forms a unit of meaning in a language, like this word. A word.|
MOTEUR|A machine that turns an energy (petrol, electricity) into movement, to move a vehicle. Figuratively: what drives you to act. An engine.|
MOTO|A two-wheeled motor vehicle that you straddle, bigger than a scooter. Short for "motocyclette". A motorbike.|
MOUCHE|A small flying insect that buzzes and feeds on sweet or rotting matter. Also: a small beard under the lip. A fly.|
MOUETTE|A white and grey sea bird with a shrill cry, which follows fishing boats. Close to the gull. A seagull.|
MOUFLE|A thick glove whose four fingers are together in one compartment, with the thumb apart. A mitten.|
MOUFLON|A wild mountain sheep. The male has big curled horns. It lives in Corsica and Sardinia, among other places.|
MOULE|A small, long black shellfish that lives in clusters on rocks. Moules-frites is a typical dish of the North and Belgium. Also: a container for moulding. A mussel.|
MOULIN|A machine that grinds grain into flour, driven by wind or water. Also: a small kitchen tool (pepper mill) or a cabaret (Moulin Rouge). A mill.|
MOUSSAILLON|A young sailor, an apprentice on a ship. It is also used as a friendly way to call a child.|
MOUSSE|A small soft green plant that forms a carpet on stones, trunks and wet ground. Moss. Also: a light foam (of soap, of chocolate).|
MOUSSON|A seasonal wind in South and Southeast Asia that changes direction. It brings heavy rain in summer.|
MOUSTIQUE|A small flying insect. The female bites to feed on blood and can spread diseases (malaria, dengue). A mosquito.|
MOUTARDE|A hot condiment made of crushed mustard seeds with vinegar. Dijon is its capital. Mustard.|
MOUTON|A farm animal with a thick fleece, raised for wool, meat and milk. The female is the ewe, the young the lamb. A sheep.|
MOYENNE|The value you get by adding several numbers and dividing by how many there are. Also: the mark you need "to pass" (10/20). The average.|
MOZAMBIQUE|A country in eastern Africa, on the Indian Ocean. Its capital is Maputo.|
MOZZARELLA|A white, stringy Italian soft cheese, made from buffalo or cow milk, which tops pizzas.|
MUESLI|A mix of cereal flakes, dried fruit and seeds, eaten at breakfast with milk or yoghurt. Of Swiss origin.|
MUGUET|A small white flower with little bells and a delicate scent, given on 1 May as a lucky charm. The whole plant is poisonous. Lily of the valley.|
MULET|A sea or estuary fish with a long body. Another meaning: the offspring of a donkey and a mare (a mule).|
MULHOUSE|A town in Alsace, a big industrial centre, with the Cité de l'automobile, the largest car museum in the world.|
MULOT|A small rodent of fields and woods, bigger than a mouse, eating seeds. A field mouse.|
MULTIPLE|The result of multiplying a number by a whole number: 12 is a multiple of 3. Also: made of several parts.|
MUNCH|Edvard Munch (1863-1944), a Norwegian painter, author of The Scream.|
MUNICH|The capital of Bavaria, in Germany, known for its beer festival, Oktoberfest, and its football club.|
MUQUEUSE|A thin wet skin inside the nose, mouth or gut. It makes mucus to protect them.|
MUR|A vertical wall of stone, brick or concrete, which forms or separates rooms or surrounds land. A wall.|
MUSCLE|An organ made of fibres that contract to produce movement. There are about 600 muscles in the human body.|
MUSÉE|A place that keeps and shows works of art, historical or scientific objects to the public. The Louvre is one. A museum.|
MUSIQUE|The art of combining sounds (melody, rhythm, harmony). Also: a piece of music. Music.|
MUSSET|Alfred de Musset (1810-1857), French romantic poet and playwright, author of On ne badine pas avec l'amour and Lorenzaccio.|
MUTATION|An accidental change in the DNA of a living thing, which may change a trait. Also: a move to a new job post.|
MUTINERIE|A group revolt of soldiers or sailors against their leaders.|
MYRTILLE|A small dark blue berry of mountain woods, delicious in pie and jam. A bilberry or blueberry.|
MYSTÈRE|Something hard to explain or secret, which makes you curious.|
MYTHE|A fabulous story from ancient times with gods and heroes, which explains the world. Figuratively: a false but widespread belief. A myth.|
NAIN|A small being of legends, a miner and blacksmith. Also: a very short person, or a star (white dwarf). A dwarf.|
NAIROBI|The capital of Kenya, at the gate of national parks like Nairobi National Park.|
NAÏVETÉ|Too much simplicity in someone who believes all they are told, who does not suspect evil. Naivety.|
NAMIB|A coastal desert in Namibia, along the Atlantic Ocean. It is one of the oldest in the world and famous for its giant red dunes.|
NAMIBIE|A country in southern Africa, on the Atlantic, with few people, famous for its deserts. Its capital is Windhoek.|
NANCY|A town in Lorraine, famous for Place Stanislas, its golden gates and the École de Nancy art school (Art Nouveau).|
NANTES|A city in Loire-Atlantique, old capital of the dukes of Brittany. Jules Verne was born there.|
NAPLES|A big city in southern Italy, at the foot of Vesuvius, the birthplace of pizza.|
NAPOLÉON|Napoleon I (1769-1821), a Corsican general who became emperor of the French in 1804. Beaten at Waterloo in 1815, he died in exile on Saint Helena.|
NAPPE|A cloth spread on a table for eating. Also: a large sheet of liquid or gas (oil slick, water table). A tablecloth.|
NARCISSE|A yellow or white spring flower shaped like a trumpet. In myth, a young man in love with his reflection. Narcissus.|
NARRATEUR|The one who tells the story in a narrative. He can be a character or an outside voice. A narrator.|
NARTHEX|A covered entrance hall in an old church, first kept for people not yet baptised.|
NARVAL|An Arctic whale. The male has a long twisted tusk on his head. It inspired the legend of the sea unicorn.|
NATATION|The sport or activity of swimming in water. The strokes are: crawl, breaststroke, backstroke, butterfly. Swimming.|
NAUFRAGE|The loss of a ship that sinks or runs aground. Figuratively: a total failure. The Titanic was wrecked in 1912.|
NAVET|A white root with a purple top, put in pot-au-feu. Figuratively: a bad film or work. A turnip.|
NAVETTE|A vehicle that makes regular trips between two places. Also: a reusable spacecraft, or a weaver's tool. A shuttle.|
NAVIGATEUR|Software that lets you browse web pages: Firefox, Chrome, Edge. Also: a person who steers a boat or a plane. A browser.|
NÉBULEUSE|A huge cloud of gas and dust in space, where stars are often born.|
NÉCROPOLE|A large ancient cemetery, a "city of the dead".|
NEF|The large central hall of a church, where the people sit. An old word for a large ship.|
NÉFASTE|Bringing bad luck or harm, damaging.|
NÉGLIGENCE|A lack of care or attention in what you do; a blameworthy oversight. Negligence.|
NEIGE|Frozen water that falls in white flakes when it is very cold. Snow.|
NÉNUPHAR|A water plant with wide round floating leaves and lovely flowers. Monet painted it in his "Water Lilies".|
NÉOLITHIQUE|A period of prehistory, the "polished stone age". Humans became farmers, herders and settled in one place. They made pottery.|
NÉON|A rare gas that gives a red-orange light when an electric current passes through it. It lights up shop signs.|
NÉPAL|A Himalayan country between India and China, home to eight of the ten highest peaks in the world, including Everest. Capital: Kathmandu. Nepal.|
NEPTUNE|The eighth planet of the solar system, very far, blue. Also the Roman god of the sea.|
NERF|In a video game, when developers make a character or a weapon weaker. The opposite is buff.|
NÉRON|A Roman emperor from 54 to 68, famous for his cruelty. By legend, he played the lyre while Rome burned.|
NERVAL|Gérard de Nerval (1808-1855), French romantic poet and storyteller, author of Sylvie and Les Chimères.|
NEURONE|A nerve cell that sends electric signals. The human brain has about 86 billion. A neuron.|
NEUTRON|A particle in the nucleus of an atom, with no electric charge. It has a key role in nuclear fission.|
NEZ|The organ of smell, in the middle of the face, also used for breathing. A nose.|
NICE|A city on the Riviera, famous for its Promenade des Anglais, its carnival and its salade niçoise.|
NICKEL|A silver-white metal, hard and rust-resistant, used for coins and stainless steel. Figuratively: very clean.|
NICOSIE|The capital of Cyprus. It is the only capital in Europe still split in two by a dividing line.|
NID DE POULE|A hole made in the road by wear or frost, where a car can damage its wheel. A pothole.|
NIETZSCHE|A German philosopher of the 19th century. He attacked traditional morals, said "God is dead" and dreamed of a "superman" who creates his own values.|
NIGER|A big river of West Africa that crosses Mali and the country of Niger, among others, before reaching the Atlantic in Nigeria.|
NIGERIA|The most populated country in Africa, in the west of the continent, on the Gulf of Guinea. Capital: Abuja.|
NIL|A river of Africa, the longest in the world (about 6,650 km), crossing Egypt before the Mediterranean. It allowed the rise of Egyptian civilisation. The Nile.|
NÎMES|A town in the Gard, famous for its very well kept Roman arena and the Maison Carrée. Near the Pont du Gard. The word "denim" comes from "de Nîmes".|
NIVEAU|A height or floor. In a video game, a stage to pass. Also: a tool that measures if something is level, or a degree of skill. A level.|
NOBLESSE|A social class privileged by birth, with titles: duke, count, baron. Also: greatness of soul. Nobility.|
NOCTURNE|A dreamy piece of music about the night, especially for piano. Chopin wrote many. Also: happening at night.|
NOËL|A Christian feast on 25 December, which marks the birth of Jesus. Gifts are given and the tree is decorated. Christmas.|
NOIR|The colour of the night or ink, no light. Black.|
NOISETTE|A small round brown nut with a hard shell, from the hazel tree. Also: a small amount (une noisette de beurre). A hazelnut.|
NOIX|The fruit of the walnut tree, with a hard shell that splits in two. The nut can be eaten fresh or dry. "À la noix" means worthless. A walnut.|
NOMBRE|A quantity you count or measure: 1, 2, 3... Also: a grammar category (singular or plural). A number.|
NOOB|In online gaming slang, a clumsy beginner. It can be an insult or just a fact. It comes from English "newbie".|
NORMANDIE|A region in north-west France, famous for its camembert, its cliffs and the D-Day beaches of 6 June 1944.|
NORVÈGE|A Scandinavian country with famous fjords. Its capital is Oslo.|
NOSTALGIE|A regret mixed with tenderness for a past time or a far-off place. From Greek "nostos" (return) and "algos" (pain). Nostalgia.|
NOTAIRE|A public officer who writes and certifies important documents: sale of a house, will, marriage contract. A notary.|
NOTE|A number grade for school work. Also: a musical sound, or a short text written to remember. A mark, a note.|
NOUGAT|A sweet of honey, almonds or pistachios, egg white and sugar. A speciality of Montélimar.|
NOUILLE|A pasta in ribbons or strands, very common in Asia. Slang: a soft or slow person. A noodle.|
NOUVEAU-NÉ|A baby just born (up to about four weeks). A newborn.|
NOUVELLE|A short prose story, shorter than a novel. Also: recent information. A short story, news.|
NOYAU|The centre of a cell that holds the DNA, or the centre of an atom. Also: the hard seed of a fruit like a cherry. A nucleus, or a stone.|
NOYER|A large tree that gives walnuts. Its wood is also used to make furniture. A walnut tree.|
NU-PIEDS|Without shoes, barefoot. Sometimes also a kind of light sandal.|
NUAGE|A mass of tiny water drops or ice crystals floating in the sky. It gives rain. A cloud.|
NUCLÉAIRE|About the nucleus of the atom. Nuclear energy comes from the splitting of uranium nuclei. Also: the nuclear family (parents and children).|
NUIT|The period of darkness between sunset and sunrise. Night.|
OASIS|An area of plants and water in the middle of a desert, with palm trees. Figuratively: a place of calm.|
OBÉLISQUE|A tall four-sided stone that ends in a point, raised in Egypt. The one on Place de la Concorde in Paris comes from Luxor.|
OBÉLIX|A very strong Gaul, friend of Asterix, a menhir maker and deliverer, who fell into the potion cauldron as a child.|
OBLIGATION|A duty imposed by law or morals. In finance: a loan certificate issued by a company or a state. A bond.|
OBSÉQUIEUX|Too polite and servile, to please a powerful person.|
OBSIDIENNE|A black natural glass made when lava cools very fast. In prehistory it was used to make blades.|
OBSTINATION|Sticking to an idea or an action despite obstacles or advice.|
OCCUPATION|The presence of a foreign army in a territory. In France, the period 1940-1944. Also: an activity, a job.|
OCÉAN|A huge area of salt water covering more than 70% of the Earth. The five oceans: Atlantic, Pacific, Indian, Arctic, Southern.|
OCTAVE|An interval of eight notes between two notes of the same name, for example between one C and the next C. The second sound has twice the frequency.|
OCTET|A group of 8 bits, the basic unit for the size of data. A text character usually takes one byte.|
OCTOGONE|A flat shape with eight sides. The stop sign is an octagon.|
OCTOSYLLABE|A line of verse with eight syllables, often used in songs and simple poems.|
ODE|A lyric poem that celebrates someone or something, like the "Ode to Joy".|
ODYSSÉE|A poem by Homer about Ulysses' long way home after the Trojan War. By extension: a journey full of trials.|
OEIL|The organ of sight. Plural: "yeux". We have two eyes, each with a pupil, an iris and a retina. An eye.|
OEUF|An oval protected by a shell, laid by birds. A hen's can be eaten: fried, boiled, in an omelette. An egg.|
OGIVE|An arch made of two curves that meet in a point: the typical element of Gothic architecture. Also: the tip of a missile.|
OHM|The unit of electrical resistance, symbol Ω, named after the German physicist Georg Ohm.|
OIE|A large farmyard bird with a long neck and white or grey feathers. Its foie gras is liked. A goose.|
OIGNON|A bulb with layered skins and a strong taste. It makes you cry when you cut it, because of an irritating gas. An onion.|
OISE|A river in northern France, a tributary of the Seine.|
OISON|A baby goose.|
OLÉODUC|A long pipe, buried or on the ground, that carries crude oil over long distances.|
OLIGARCHIE|A system where power belongs to a small number of people (rich, a family, a party).|
OLIVE|A small green or black fruit of the olive tree, from which oil is made. Eaten with drinks.|
OLIVIER|A tree of the Mediterranean with silvery leaves, bearing the olives from which oil is made. The olive branch is a symbol of peace. An olive tree.|
OLYMPE|A mountain in Greece where, in myth, the gods lived, including Zeus.|
OMELETTE|A dish of beaten eggs cooked in a pan, plain or filled with cheese, ham or mushrooms. An omelette.|
OMOPLATE|A large flat triangular bone in the upper back, behind the shoulder.|
ONDE|The spread of a disturbance without moving matter: a wave, sound, light, a radio signal.|
ONGLE|A hard, horny plate at the end of the fingers. It grows throughout life. A nail.|
ONOMATOPÉE|A word that imitates a noise or a cry, like "boom", "meow" or "glug".|
ONYX|A gemstone striped white and black or in colour, a kind of agate.|
OPALE|A milky white gemstone with shifting rainbow reflections, much valued in jewellery. Opal.|
OPÉRA|A theatre show that is entirely sung, with an orchestra. Also: the place where it is performed (the Opéra Garnier). An opera.|
OPPORTUN|Coming at the right time, suiting the situation of the moment. Opposite: inopportune.|
OPTIQUE|The science of light and sight. Also: the lenses of a device, or a point of view. Optics.|
OPULENCE|Great wealth, plenty of goods. Also: fullness of shape.|
OR|A shiny yellow precious metal, very resistant to rust, symbol Au. Used for jewellery and bars. Also: a word meaning "now" or "yet". Gold.|
ORAGE|A violent disturbance of the atmosphere, with lightning, thunder, heavy rain and sometimes hail. A storm.|
ORANG-OUTAN|A big red-haired ape of Southeast Asia, living in the trees of Borneo and Sumatra. Its Malay name means "man of the forest".|
ORANGE|A round citrus fruit with orange skin, sweet and juicy, used for juice. Also: the colour between red and yellow.|
ORATORIO|A large piece of music for choir, soloists and orchestra, often on a religious theme, played with no stage or costumes. Handel's Messiah is one.|
ORBITE|The path of one body around another: the Moon is in orbit around the Earth. Also: the bony socket of the eye.|
ORC|A monstrous, warlike creature of fantasy worlds like The Lord of the Rings, often green and brutal.|
ORCHESTRE|A large group of instrument players who play together under the direction of a conductor. Also: the stalls of a concert hall. An orchestra.|
ORCHIDÉE|A flowering plant of great variety, often delicate and striking. Vanilla is an orchid.|
ORDINATEUR|An electronic machine that processes information according to programs. It is used to write, calculate, play and browse. A computer.|
ORDONNANCE|A paper signed by the doctor that lists the medicines to take. Also: a legal text issued by the government, or an order, an arrangement. A prescription.|
ORDONNÉE|The vertical coordinate of a point, read on the y axis.|
OREILLE|The organ of hearing, on each side of the head. The outer part, the pinna, catches sounds. An ear.|
OREILLER|A cushion on which you rest your head in bed. A pillow.|
ORGANISME|A living thing, or all its organs. Also: an institution or an association. An organism.|
ORGUE|A large keyboard instrument with pipes, played by wind. Found in churches. An organ.|
ORGUEIL|An exaggerated opinion of yourself, too much pride. It is one of the seven deadly sins. Pride.|
ORIFLAMME|The war banner of the kings of France, red with points. Figuratively: a flag.|
ORION|A constellation easy to recognise with its three stars in a line, the "belt". Also a giant hunter in myth.|
ORLÉANS|A town on the Loire, freed from the English by Joan of Arc in 1429, which earned it the name "Maid of Orléans".|
ORME|A large tree with toothed leaves. The species almost disappeared because of a disease, Dutch elm disease.|
ORQUE|A large black and white dolphin, a fearsome sea hunter, sometimes called a "killer whale".|
ORSAY|A Paris museum in a former railway station, which mostly holds art from the second half of the 19th century, with the impressionists.|
ORTHOGRAPHE|The correct way to write words, with the right accents and letters. Spelling.|
ORTIE|A wild plant whose hairy leaves cause a burning feeling when touched. It can be eaten in soup. A nettle.|
ORWELL|George Orwell (1903-1950), British writer, author of 1984 and Animal Farm, two novels about totalitarianism.|
OS|A hard, solid part of the skeleton, made mostly of calcium. An adult human body has 206. A bone.|
OSLO|The capital of Norway, a port at the end of a fjord, where the Nobel Peace Prize is awarded.|
OSMOSE|Water moving through a very thin wall, from the side with less dissolved matter to the side with more. Figuratively: a mutual influence.|
OSTENTATION|Showing off your goods or qualities to get noticed. We say "to do something with ostentation".|
OTARIE|A sea mammal with external ears, close to the seal, which can do circus tricks like juggling a ball. A sea lion.|
OTTAWA|The capital of Canada, on the Ottawa River, on the border of Quebec and Ontario.|
OUGANDA|A country in East Africa, crossed by the equator and bordered by Lake Victoria. Its capital is Kampala.|
OURAGAN|A very violent tropical storm, with winds over 118 km/h, formed over the ocean. A hurricane.|
OURAL|A mountain range in Russia, marking the border between Europe and Asia. Also a river.|
OURS|A big mammal with thick fur that walks on the whole sole of its feet and hibernates in winter. A bear.|
OVIDE|A Latin poet (43 BC-17 AD), author of the Metamorphoses, which tell how gods and humans change shape.|
OXYDATION|A chemical reaction where a substance loses electrons, often by combining with oxygen. Iron rust is an example.|
OXYDE|A compound of an element with oxygen. Rust is an iron oxide.|
OXYGÈNE|A gas in the air needed for breathing and burning. It makes up about 21% of the atmosphere. Oxygen.|
OXYMORE|Two words with opposite meanings put together for a strong effect.|A "deafening silence" or a "dark clarity".
OZONE|A gas with the formula O3. The ozone layer in the atmosphere filters the Sun's ultraviolet rays.|
PAELLA|A Spanish dish of rice cooked with saffron, seafood, chicken and vegetables, in a big pan.|
PAGE|Each side of a leaf of a book or notebook. Also: a screen of a website.|
PAIN|A basic food made of flour, water, salt and yeast, baked in the oven: baguette, country loaf. Bread.|
PAIX|No war or conflict; peace of mind. The Nobel Peace Prize rewards peacemakers. Peace.|
PALAIS|A grand, rich home of a king, head of state or wealthy person. Also: the roof of the mouth, and the organ of taste. A palace.|
PALANQUIN|A seat or bed carried by men, used in the East to carry an important person.|
PALETTE|A board on which the painter mixes his colours. Also: all the colours used, or a handling pallet. A palette.|
PALIMPSESTE|A parchment where the text was wiped off to write a new one, but the first writing can often still be read. Figuratively: something that keeps traces of many layers.|
PALINDROME|A word or sentence that reads the same in both directions.|"Radar" is a palindrome.
PALISSADE|A fence made of wooden stakes set close together, to protect a place.|
PALLIER|To reduce a problem or a lack, usually for a short time, without removing it. In French the verb has no "à".|You make up for a lack of means with imagination.
PALMIER|A tree of hot countries with a straight trunk, topped with big fan-shaped or feathery leaves. The date palm is one.|
PAMPHLET|A short, harsh text that attacks or criticises a person or an institution strongly.|
PANCAKE|A thick American-style crêpe, eaten at breakfast with maple syrup.|
PANCRÉAS|A gland behind the stomach that makes digestive juices and insulin.|
PANDA|A big black and white bear from China that eats bamboo. A protected species, the emblem of the WWF.|
PANÉGYRIQUE|A speech in praise of someone, often too much.|
PANIER|A flexible container, often of wicker, with a handle, to carry food. In basketball, the net through which you score. A basket.|
PANOPLIE|A set of weapons or armour on display. Also: a child's costume or a full set of tools.|
PANTALON|A garment covering the lower body, from the hips to the ankles, with two legs. Trousers.|
PANTHÈRE|A big cat with spotted fur (leopard) or black, very agile. Also: a fierce person. A panther.|
PANTOUFLE|A soft, comfortable shoe worn at home, indoors. Figuratively: "pantoufler" means to leave public service for the private sector. A slipper.|
PAPIER|A material in sheets made from wood fibres, on which you write, print or wrap. Paper.|
PAPILLON|An insect with big coloured wings, born from a caterpillar after passing through the chrysalis. Also: a swimming stroke, a bow tie, or a night club. A butterfly.|
PAPYRUS|An Egyptian plant whose stems, glued into sheets, were used as paper. Also: the document written on it.|
PAQUERETTE|A small wild flower with white petals and a yellow heart, flowering in lawns in spring. A daisy.|
PARABOLE|A curve shaped like an arch, like the path of a thrown ball. Also: a short story with a lesson, like those in the Gospels.|
PARADIGME|The main way of thinking, which sets what is seen as normal or true in a field at a given time.|The Copernican revolution changed the paradigm of astronomy.
PARADOXE|A surprising statement that seems against logic or common sense, but may hold some truth.|
PARAGUAY|A South American country with no coast. Its capital is Asunción.|
PARALLÈLE|Said of two lines that never meet. Also: an imaginary circle around the Earth, parallel to the equator, that shows latitude.|
PARAPLUIE|Cloth stretched on a folding frame to protect you from rain. Figuratively: protection. An umbrella.|
PARASOL|A big umbrella that protects from the sun, planted in the sand or the garden.|
PARCHEMIN|Animal skin (sheep, calf) prepared for writing, used before paper in the Middle Ages.|
PARE-BRISE|The big front glass of a vehicle, which protects the driver from wind and insects. A windscreen.|
PARE-CHOCS|A part at the front and back of a car, meant to absorb impacts. A bumper.|
PARE-FEU|In computing, a program or device that filters connections on a network to protect it from intruders. Also: a screen that stops a fire. A firewall.|
PARENT|A father or mother. In the plural, "les parents": the father and mother. Also: a family member.|
PARFUM|A pleasant smell; or a liquid put on the skin to smell nice. Also: the flavour of an ice cream. Perfume.|
PARIS|The capital of France, on the Seine, with the Eiffel Tower, the Louvre and Notre-Dame. Also: the name of a Greek hero.|
PARLEMENT|An assembly that votes laws. In France it has the National Assembly and the Senate. Parliament.|
PARODIE|A mocking imitation of a serious work to make people laugh. Also: a rough imitation. A parody.|
PARTIALITÉ|Favouring one person or side over another, not being fair. Opposite: impartiality.|
PARTICIPE|A verb form that can be used as an adjective or help make a compound tense. Present participle: "singing". Past participle: "sung".|
PARTITION|Written music that shows the notes to play. Also: the splitting of a territory into parts. A score.|
PARVIS|The open space in front of the entrance of a church or large building. The one at Notre-Dame in Paris is famous.|
PAS DE LOUP|The quiet walk of someone who moves without noise so as not to be heard.|
PASCAL|Blaise Pascal, a French scientist and writer of the 17th century. He built a calculator (the Pascaline), studied pressure and wrote the Pensées. Also a unit of pressure.|
PASSE-PLAT|An opening in a wall between the kitchen and the dining room, to pass the dishes.|
PASSE-TEMPS|An activity done for fun and to fill free time, like crosswords. A pastime.|
PASSEPORT|An official ID document that lets you cross borders and travel abroad. A passport.|
PASSOIRE|A container with holes that holds back solid food and lets water out, as when draining pasta. A colander.|
PASTEL|A stick of soft coloured chalk used for drawing. Also: a soft, pale colour.|
PASTÈQUE|A big summer fruit with green skin and juicy red flesh full of black seeds. A watermelon.|
PASTICHE|A work that imitates the style of an author or artist, not to mock but for fun or as a tribute.|
PATAGONIE|A vast region in the south of South America, in Argentina and Chile, with steppes, glaciers and mountains.|
PATCH|An update that fixes errors or changes the balance of a game or a program. The word means a "repair patch".|
PÂTÉ|A mix of minced meat cooked in a terrine or in a crust. Also: an ink blot, or a block of houses.|
PÂTES|A food made of flour and water, shaped into tubes, shells or ribbons: spaghetti, tagliatelle, macaroni. Pasta.|
PATHÉTIQUE|Moving strongly, causing pity or sadness. Sometimes: ridiculously moving.|
PATIENCE|The ability to wait calmly without getting upset. Also: a card game played alone. Patience.|
PÂTISSERIE|Cakes, tarts and sweets. Also: a shop that sells them, or the art of making them. Pastry.|
PÂTISSIER|A craftsman who makes and sells cakes and desserts. A pastry chef.|
PATRICIEN|In ancient Rome, a citizen from the oldest and most privileged families, as opposed to the plebeians.|
PATRIMOINE|All the goods (money, houses, objects) a person owns, or the cultural heritage of a country (monuments, traditions).|
PAVOIS|All the flags raised on a ship for a celebration. Originally: a large shield.|
PAYSAGE|A stretch of countryside or nature that you see from one place. Also: a picture of it. A landscape.|
PAYSAN|A person who lives in the countryside and farms the land or raises animals. A synonym of farmer. A peasant.|
PÉAGE|A booth where you pay to use a motorway, a bridge or a tunnel. A toll.|
PEAU-ROUGE|An old name, now offensive, once used for Native Americans. People prefer "Native American" or the name of each people.|
PEAU|The covering of the body. It is the biggest organ: it protects, feels touch and controls temperature. Skin.|
PÊCHE|A fruit with fuzzy skin and a big stone. Also: the activity of catching fish (spelled with "ê"). A peach.|
PÊCHEUR|A person who catches fish, as a job or a hobby, at sea or in a river. A fisherman.|
PÉDIATRE|A doctor who specialises in children, from birth to the teenage years.|
PÉGASE|A white winged horse from Greek myths, born from the blood of Medusa. The hero Bellerophon rode him to defeat the Chimera.|
PEIGNE|A toothed object to untangle or style hair. "Passer au peigne fin" means to examine very carefully. A comb.|
PEIGNOIR|A long, absorbent garment you put on after a bath or shower. A bathrobe.|
PEINTRE|An artist who makes pictures with paint. Also: a worker who paints the walls of buildings. A painter.|
PEINTURE|The art of representing pictures with colour on a surface. Also: the coloured material spread on a wall. Paint.|
PÉKIN|The capital of China, where the Forbidden City, the old palace of the emperors, stands. Beijing.|
PÉLICAN|A large water bird with a beak that has a stretchy pouch where it keeps its fish.|
PELLE|A tool with a handle and a blade, to dig and move earth, sand or snow. Also: a digger machine. A shovel.|
PELUCHE|A soft toy made of fluffy cloth, like a teddy bear. Also: a soft, velvety fabric. Plush.|
PENCHANT|A natural leaning toward something, a tendency, a taste.|
PENDULE|A weight hung on a thread that swings regularly. Also: a pendulum clock. A pendulum.|
PÉNINSULE|Land surrounded by water on almost all sides, except one. Italy and Brittany are examples.|
PENSÉE|A small garden flower with velvety two-coloured petals. Also: what you think, an idea. A pansy.|
PÉNURIE|A serious lack of a product or resource, which is no longer available in enough quantity.|
PERCEUSE|An electric tool that drills holes in wood, metal or walls, with a bit. A drill.|
PERCHE|A freshwater fish with a striped back and spiny fins. Also: a long bar of wood or metal, used in pole vaulting.|
PERDRIX|A plains bird with brown and grey feathers that runs more than it flies. Traditional game for hunters. A partridge.|
PERFIDE|Betraying in a sly way, hiding ill will behind a friendly face. "Perfidious Albion" is an ironic name for England.|
PÉRICLÈS|An Athenian statesman of the 5th century BC. Under him Athens had its golden age: democracy, arts, the Parthenon.|
PÉRIDOT|A fine olive-green stone, a kind of olivine.|
PÉRIHÉLIE|The point on a planet's orbit where it is closest to the Sun. The opposite is the aphelion. Earth passes it in early January.|Earth is at perihelion in January, in the middle of winter in the north.
PÉRIMÈTRE|The length of the outline of a flat shape. For a rectangle: twice the length plus twice the width. Perimeter.|
PÉRIPLE|A long journey, first by boat around a sea or a continent. Today, any big trip with stops and detours.|
PÉRISTYLE|A row of columns around a building or an inner courtyard.|
PÉRONÉ|A long, thin bone in the leg, on the outside, next to the tibia.|
PÉROU|A South American country of the ancient Incas, with the city of Machu Picchu. Capital: Lima. Peru.|
PERPIGNAN|The main town of the Pyrénées-Orientales, a Catalan town in France, close to Spain.|
PERPLEXE|Puzzled and hesitant about something you do not understand or cannot decide on.|
PERROQUET|A bird with bright colours and a hooked beak, able to copy the human voice. A parrot.|
PERSIENNE|An outside shutter made of slanted slats that let in air and a little light.|
PERSIL|A herb with curly or flat green leaves, much used in cooking, chopped over dishes. Parsley.|
PERSONNAGE|An imaginary being who acts in a story. Also: an important person. A character.|
PERTINENT|Fitting exactly what is being talked about, right and well chosen: a relevant remark.|
PERVENCHE|A small plant covered with blue-violet flowers. "Pervenche" is also a slang word for a traffic warden.|
PETIT POIS|A small round green seed that grows in pods, eaten cooked as a vegetable. A pea.|
PETIT-FOUR|A tiny pastry, served in one bite with coffee or at a reception.|
PETIT-LAIT|The yellowish liquid left from milk after making cheese (whey). "To drink whey" means to be flattered.|
PETIT-SUISSE|A small fresh cheese, mild and creamy, sold in small single pots, eaten with sugar or fruit.|
PÉTROLE|A black mineral oil from underground, which gives petrol, diesel and plastics. It is called "black gold". Oil.|
PÉTUNIA|A balcony plant with funnel-shaped, very colourful flowers.|
PEUPLIER|A tall, slim, fast-growing tree, often planted in rows along roads and rivers. A poplar.|
PEUR|An emotion felt when facing a real or imagined danger. It makes the heart beat faster. Fear.|
PHARAON|A ruler of ancient Egypt, seen as a living god. Tutankhamun and Ramses II were pharaohs.|
PHARE|A tall tower by the sea, with a strong light to guide ships. Also: a car's headlight. A lighthouse.|
PHARMACIEN|A professional who prepares and sells medicines in a pharmacy and advises patients. A pharmacist.|
PHÉNIX|A mythical bird that, after burning, is born again from its ashes. A symbol of rebirth.|
PHILOSOPHE|A person who thinks about big questions: existence, good, truth. Socrates, Descartes, Sartre are some. The word means "friend of wisdom". A philosopher.|
PHISHING|A scam where a fake message (email or text) pretends to be your bank or a known site. It tries to get your passwords or card number. In French: hameçonnage.|Do not click this link. It is phishing.
PHOQUE|A sea mammal with short fur and flippers, living in cold waters and eating fish. A seal.|
PHOSPHORE|Chemical element number 15, needed for bones and DNA. Used to make matches and fertilisers.|
PHOTO|Short for photographie: a picture taken with a device that captures light.|
PHOTON|A grain of light: a particle with no mass that carries the energy of light.|
PHRASE|A series of organised words that expresses a complete idea. It starts with a capital letter and ends with a full stop. A sentence.|
PHYSIQUE|The science that studies matter, energy, movement, light and forces. Also: the look of a body. Physics.|
PIANO|A large keyboard instrument whose strings are hit by hammers. It has 88 keys.|
PICASSO|Pablo Picasso (1881-1973), a Spanish painter based in France, co-founder of cubism. Author of Guernica and Les Demoiselles d'Avignon.|
PICCOLO|A very small flute that plays one octave higher than the normal flute. The word means "small" in Italian.|
PIE-GRIÈCHE|A small hunting bird that sticks its prey (insects, lizards) on thorns to keep them for later.|
PIÈCE MONTÉE|A big cake made of small choux buns piled in a pyramid and caramelised, served at weddings and baptisms.|
PIED|The end of the leg, on which you walk. Also: an old unit of length, the base of a piece of furniture. A foot.|
PIERRE|A hard mineral material: rock, pebble. Also: a building material. Stone.|
PIÉTÉ|Devotion, a sincere attachment to religion and its practices. "Filial piety" means respect for one's parents.|
PIEUVRE|A sea mollusc with eight arms with suckers, clever, able to change colour and squirt ink. An octopus.|
PIGEON|A town bird with grey feathers, which coos and pecks. Also: a person who gets tricked. A pigeon.|
PIGMENT|A coloured substance, mineral or organic, used in paint. Also: what colours skin, melanin.|
PILE|A portable source of electricity that powers a remote control or a lamp. Also: a side of a coin, or a heap. A battery.|
PILORI|A post or platform where convicts were shown to the insults of the crowd. Figuratively: "to pillory" means to denounce in public.|
PILOTE|A person who drives a plane, a ship or a racing car. In computing, a program that controls a device. A pilot or a driver.|
PIN|A conifer with needles in twos or threes, which bears pine cones. Pine wood is used in carpentry. A pine.|
PINCEAU|A tool with hairs fixed to a handle, to spread paint or glue. A paintbrush.|
PING|The time (in milliseconds) a signal takes to go to a server and come back. The lower it is, the faster the connection.|
PINGOUIN|A black and white sea bird of the cold Arctic regions. Careful: the penguin (manchot) lives in Antarctica and cannot fly either.|
PINSON|A very common small songbird with colourful feathers. "Gai comme un pinson" means very cheerful. A finch.|
PIQUE-NIQUE|A meal eaten outdoors, on the grass or at the beach, with food you bring. A picnic.|
PIRATE|A bandit who attacks ships to rob them. Also: a person who copies things illegally (a hacker).|
PISSENLIT|A plant with a yellow flower that becomes a ball of white fluff whose seeds blow in the wind. Its leaves are eaten in salad. A dandelion.|
PISTON|A part that slides in a cylinder under pressure, like in an engine. Also: a "boost" from someone (avoir du piston).|
PITOYABLE|Causing pity, or, on the contrary, very bad: a pitiful result.|
PIVERT|A bird with green feathers that hits tree bark with its beak to find insects. A woodpecker.|
PIVOINE|A large garden flower, pink, white or red, very fragrant, with many petals. "Rouge comme une pivoine" means very red with embarrassment. A peony.|
PIXEL|The smallest element of a digital image: a square of colour. A picture is made of millions of pixels.|
PIZZA|A round flat dough topped with tomato, cheese and other things, baked in the oven. An Italian dish, born in Naples.|
PIZZICATO|A music instruction: play by plucking the strings with your fingers instead of using the bow.|
PLACARD|A cupboard built into a wall, closed with a door, to store things. "Mettre au placard" means to push someone aside.|
PLACE FORTE|A town or place strongly fortified and defended. Figuratively: a stronghold.|
PLACE|An open public space in a town, surrounded by buildings. Also: a spot, a seat or a rank in a table. A square.|
PLAFOND|The upper surface that closes a room, above your head. Also: a limit not to exceed (income ceiling). A ceiling.|
PLAGE|A strip of sand or pebbles at the seaside, where people swim and relax. A beach.|
PLAID|A large checked wool blanket, of Scottish origin, to cover yourself on a sofa or while travelling.|
PLAIDOIRIE|A speech given by a lawyer in court to defend a client.|
PLAINE|A wide stretch of flat or low land, often farmed. A plain.|
PLANCHER|The floor of a room made of wooden boards. Also: a minimum level of a figure.|
PLANCTON|A group of very small organisms that float in water and feed many sea animals, including whales.|
PLANÈTE|A body that goes around a star, without giving its own light. The Sun has eight planets, including Earth. A planet.|
PLAQUETTE|A blood cell that closes a wound by forming a clot. Also: a small slab, like a block of butter.|
PLASMA|A gas so hot or so charged that its atoms are torn into ions. It is the fourth state of matter, after solid, liquid and gas. The Sun, lightning and neon lights have it. In medicine: the liquid part of blood.|
PLATANE|A large shade tree with wide lobed leaves and bark that flakes in patches. It lines the roads of the south. A plane tree.|
PLATEAU|A stretch of flat land, high up, bordered by slopes. Also: a flat tray for carrying dishes, or a film set.|
PLATEFORME|A flat, raised surface. Also: a website that groups services, or a political programme. A platform.|
PLATINE|A silver-white metal, rarer than gold, used in jewellery and catalytic converters. Also: a record player, or a very light blonde colour.|
PLATON|A Greek philosopher, student of Socrates and teacher of Aristotle. He wrote dialogues, such as The Republic, and the myth of the cave.|
PLÉBÉIEN|In ancient Rome, a member of the plebs, the common people, as opposed to the patricians. Figuratively: with common or popular taste.|
PLÉBISCITE|A vote where all the people answer yes or no to one question, often to approve a leader. Napoleon III held several.|
PLÉIADES|A group of young blue stars in the constellation Taurus, visible to the naked eye. It is also called the Seven Sisters.|
PLEIN AIR|Outdoors, in the open air. "Activités de plein air" are done outside.|
PLÉNITUDE|A state of complete fulfilment, where nothing is missing.|
PLÉONASME|Saying the same thing twice. Sometimes it is a mistake, sometimes it is on purpose to stress a point.|"Going up upstairs" is a pleonasm.
PLIE|A flat fish of the Channel and the Atlantic, close to the dab, with orange spots on its back.|
PLOMB|A grey, soft and very heavy metal, symbol Pb. It is toxic: it is no longer used in paint or pipes.|
PLOMBIER|A craftsman who fits and repairs pipes, taps and heating. A plumber.|
PLUIE|Water that falls from the sky in drops when the clouds are full. Rain.|
PLUME|A bird's feather. In the past, people wrote with a goose quill dipped in ink. Also: a writer's style. A feather, a pen.|
PLURIEL|The form of a word that refers to several beings or things, usually with an "s": cats. Plural.|
PLUS-VALUE|The gain you make when you sell something for more than you paid.|
PLUVIER|A medium-sized wading bird that runs on beaches, meadows and fields.|
PNEU|A rubber casing filled with air, fitted on a wheel rim. Short for "pneumatique". A tyre.|
PNEUMONIE|An infection of the lungs, caused by a virus or bacteria, with fever, cough and trouble breathing.|
POE|Edgar Allan Poe (1809-1849), American writer, master of horror and detective tales: The Raven, The Fall of the House of Usher.|
POÊLE|A flat pan with a long handle for frying or grilling (la poêle, feminine). Also: a heating stove (le poêle, masculine).|
POÈME|A text in verse or poetic prose, often rhymed, that plays with sounds and images. A poem.|
POÈTE|A person who writes poems. Hugo, Verlaine and Baudelaire are some. A poet.|
POIDS LOURD|A big truck, over 3.5 tonnes. Also: a boxing weight class. A heavy goods vehicle.|
POIGNÉE|The part of an object you grab with your hand, to hold or open it. Also: the amount you can hold in one hand, or a small number. A handle, a handful.|
POINT|A tiny mark with no size, in geometry. Also: the punctuation sign at the end of a sentence, or a score in a game. A point, a full stop.|
POIRE|The fruit of the pear tree, bell-shaped, with soft, juicy flesh. A pear.|
POIREAU|A vegetable with a long white stem and flat green leaves, with a mild onion taste, used in soups and quiches. A leek.|
POISSON|A vertebrate animal that lives in water, breathes through gills and swims with fins. Also: a zodiac sign. A fish.|
POITIERS|A town in the Vienne, where Charles Martel stopped the Muslim armies in 732; the Futuroscope park is nearby.|
POIVRE|A hot spice from the berries of the pepper plant, ground over dishes. It can make you sneeze. Pepper.|
POIVRON|A big hollow vegetable, green, yellow or red, with a mild or slightly hot taste, eaten raw or cooked. A pepper.|
POKER|A card game where you bet money, based on luck, probability and bluff.|
POLAIRE|About the poles of the Earth. The Pole Star shows north in the northern sky.|
POLDER|Land won from the sea or a lake, protected by dikes and drained. Typical of the Netherlands.|
POLICIER|An officer in charge of enforcing the law, ensuring safety and arresting criminals. A police officer.|
POLKA|A lively dance in two beats, born in Bohemia (today's Czech Republic) in the 19th century.|
POLOGNE|A country in eastern Europe, east of Germany. Its capital is Warsaw.|
POLYGONE|In 3D, a small flat surface, often a triangle. Many of them together make an object. The more there are, the more detailed (and heavy) the model is.|This character is made of 30,000 polygons.
POLYMÈRE|A very large molecule made by repeating the same small unit. Plastics, rubber and DNA are polymers.|
POMMADE|A thick, greasy preparation put on the skin to treat it. "Passer de la pommade" means to flatter. An ointment.|
POMME|The round fruit of the apple tree, green, yellow or red, crunchy and sweet. An apple.|
POMPIER|A professional or volunteer who puts out fires and rescues people. The word comes from the water pump. A firefighter.|
PONCTUATION|All the signs that organise a text: full stop, comma, semicolon, exclamation marks. Punctuation.|
PONT|A structure that crosses a river, a road or a railway to let people pass. Also: a day off between two public holidays. A bridge.|
PONTIFE|A high-ranking priest. The "sovereign pontiff" is the pope. In ancient Rome, a priest of the religious college.|
PONTON|A floating platform or wooden pier where boats dock. In the past, an old ship used as a prison.|
PORT|A place on the coast or a river where boats shelter. Also: the act of carrying something (wearing a helmet), or the cost of sending. A port.|
PORTE-AVIONS|A large warship whose deck serves as a runway for take-off and landing of fighter planes. An aircraft carrier.|
PORTE-PAROLE|A person who speaks on behalf of a group, a government or a party. A spokesperson.|
PORTE|A moving panel that closes an opening: of a house, a room or a car. A door.|
PORTRAIT|A representation of a person, in painting, photo or words. The Mona Lisa is a famous one.|
PORTUGAL|A country in south-west Europe, west of Spain. Capital: Lisbon.|
POSTFACE|A text at the end of a book that sheds light on it. The opposite of a preface.|
POTAGE|A thick soup of vegetables, blended or not. Light or hearty, it is eaten hot.|
POTAGER|A garden where vegetables, herbs and sometimes small fruit are grown for the kitchen.|
POTASSIUM|A very reactive metal, number 19, vital for the body. Bananas contain it.|
POTERNE|A small hidden door in the wall of a castle, used to go out quietly.|
POTION|A drink with magic or healing powers. In Asterix, Getafix's potion gives superhuman strength.|
POTIRON|A big orange autumn squash, used for soups and velouté. The Halloween pumpkin is close.|
POUBELLE|A container where you throw rubbish. Named after Eugène Poubelle, the Paris prefect who made it compulsory in 1884. A bin.|
POULAIN|A young horse under three years old. Figuratively: a young protégé who is supported. A foal.|
POULE|A farmyard bird, the female of the cock, that lays eggs. Its young is the chick. A hen.|
POULET|A farmyard bird raised for its meat and eggs. Also, in slang, a police officer. A chicken.|
POULIE|A grooved wheel over which a rope passes, to lift a load with less effort. A pulley.|
POULPE|A sea mollusc with eight arms, of the octopus type. It is eaten grilled or in salad.|
POUMON|The organ of breathing: each of the two lungs brings oxygen into the blood and takes out carbon dioxide.|
POUPÉE|A toy that represents a small human figure, which you dress and look after. A doll.|
POURPOINT|A tight men's garment covering the chest, worn from the Middle Ages to the 17th century.|
POUSSIN|The young of the hen, which comes out of the egg covered in yellow down. Also: a young athlete aged 6 to 9. A chick.|
PRADO|A large art museum in Madrid, showing Velázquez and Goya among others.|
PRAGUE|The capital of Czechia, the city of a hundred spires on the Vltava, with its Charles Bridge and astronomical clock.|
PRAIRIE|A stretch of land covered with grass, where cattle graze or hay is cut. A meadow.|
PRALINE|An almond or hazelnut coated in caramelised sugar. In Lyon, a praline is pink. In Belgium: a chocolate sweet.|
PRÉCAIRE|Whose length or strength is not certain: an insecure job, a fragile situation.|
PRÉCIPICE|A very deep, steep drop. Figuratively: a dangerous situation, just before a fall.|
PRÉFACE|A text that introduces a book, placed at the start, written by the author or another person.|
PRÉFET|The state's representative in a département or a region. In ancient Rome, a high official. A prefect.|
PRÉFIXE|A part placed before a root to make a new word: in "undo", "un-" is a prefix.|
PRÉJUGÉ|A ready-made opinion adopted without examination, often negative, about a person or group. A prejudice.|
PRÉLUDE|A short piece of music that opens something, or anything that announces something else. Bach and Chopin wrote famous ones.|
PREMIER-NÉ|The first child of a couple, the eldest.|
PREMIER|Said of a whole number divisible only by 1 and itself: 2, 3, 5, 7, 11, 13... Also: coming first. A prime.|
PRESSION|The force on a surface (in pascals). Atmospheric pressure is that of the air. Also: constraint, stress. Pressure.|
PRÉVERT|Jacques Prévert (1900-1977), French poet and screenwriter, author of the collection Paroles and of simple, popular poems like "Les Feuilles mortes".|
PRIMEVÈRE|A flower that announces spring, pale yellow or coloured. Its name means "first of spring". A primrose.|
PRINCE|A king's son or member of a royal family. Also: the ruler of a small state, like Monaco.|
PRINTEMPS|The season after winter, from March to June: buds open and days get longer. Spring.|
PRISE|A wall device where you plug in an electric appliance. Also: the act of grabbing or capturing. A socket.|
PRISME|A block of clear glass that splits white light into a rainbow. In geometry: a solid with two identical bases.|
PRISON|A place where people sentenced by the courts or awaiting trial are locked up.|
PRISONNIER|A person who is locked in prison, or deprived of freedom (prisoner of war). A prisoner.|
PRIX|The sum to pay to buy something. Also: a reward (Nobel Prize). A price.|
PROBABILITÉ|A measure of the chance that an event happens, between 0 (impossible) and 1 (certain).|With a die, the probability of a 6 is 1 in 6.
PROBITÉ|Strict honesty, careful respect for justice and one's duties.|
PROCÈS|A debate before a court that sets two sides against each other, to settle a dispute or try an accused person. Also: an accusation (faire le procès de quelqu'un). A trial.|
PROCESSEUR|A chip that runs the instructions of a computer: the brain of the machine.|
PROCUREUR|A magistrate who represents the state and defends society's interest in a trial, asking for a penalty for the accused.|
PRODIGALITÉ|Spending without counting, with too much generosity.|
PROF|A casual short form of "professeur": a person who teaches.|
PROFESSEUR|A person who teaches a subject to pupils or students. A teacher.|
PROFITEROLE|A small choux bun filled with vanilla ice cream and covered with hot chocolate.|
PROLOGUE|A text that opens a work (play, novel, film) and sets the scene or announces the story. Figuratively: a beginning.|
PRONOM|A word that replaces a noun or a noun group: he, she, this one, his. A pronoun.|
PRONOSTIC|A doctor's forecast about how an illness will go and end. Figuratively: a prediction.|
PROPAGANDE|The organised spread of ideas to influence opinion, often by mass means: posters, radio, press.|
PROTÉINE|An essential molecule of the body, which makes muscles, hair and enzymes. It is found in meat, eggs and legumes.|
PROTHÈSE|A device that replaces a limb, an organ or a body part: an artificial leg, a tooth, a hip.|
PROTOCOLE|A set of rules that lets two systems talk to each other (for example HTTP on the web). More widely: rules of procedure or official politeness.|
PROTON|A particle in the nucleus of an atom, with a positive charge. The number of protons defines the chemical element.|
PROTOTYPE|The first copy of an object or machine, built to test it before making it in large numbers.|
PROTOZOAIRE|A living thing made of only one cell, but with a real nucleus, like the amoeba or the paramecium. Some cause diseases, like malaria.|
PROUE|The front part of a boat, which cuts through the waves. The back is the stern. The bow.|
PROUST|Marcel Proust (1871-1922), French writer, author of In Search of Lost Time, a huge novel about memory. A madeleine dipped in tea brings back memories.|
PROVENCE|A region in south-east France, known for its lavender fields, its cicadas, its sun and its accent.|
PRUDENCE|The attitude of someone who avoids risks and thinks before acting. Caution.|
PRUNE|A small round or oval stone fruit, purple, yellow or red, that grows on the plum tree. Dried, it is a prune. A plum.|
PSEUDO|A made-up name you choose online instead of your real name. Short for "pseudonym".|
PUCE|A tiny jumping insect that lives on animals and bites to feed on their blood. Also: an electronic component (a chip). A flea.|
PUCERON|A tiny green or black insect that sucks the sap of plants and invades rose bushes. An aphid.|
PUDEUR|The reserve you feel about anything touching the privacy of the body or feelings.|
PUISARD|A pit or well dug to collect rainwater or waste water and let it soak into the ground.|
PULL|A warm knitted garment with sleeves that you pull over your head. Short for "pull-over". A jumper.|
PULSAR|A dead star, very dense and spinning very fast. Its radio beam sweeps space like a lighthouse, so we receive regular pulses.|
PUMA|A large American cat with plain fur, also called a cougar. Also a sports brand.|
PUNAISE|An insect with a flat shell that gives off a foul smell. Also: a small metal pin with a wide head to fix a poster. A bug, or a drawing pin.|
PUZZLE|A game made of many cut pieces that you put together to rebuild a picture. An English word.|
PYJAMA|A night outfit made of a top and trousers. The word comes from Hindi. Pyjamas.|
PYRAMIDE|A monument with a square base and triangular sides, used as a tomb for pharaohs. The biggest is Khufu's, at Giza. Also: a geometric solid. A pyramid.|
PYRÉNÉES|A mountain range between France and Spain, whose highest peak is Aneto. Andorra lies in it.|
PYRITE|A shiny golden-yellow mineral made of iron and sulphur. It is called "fool's gold".|
PYTHAGORE|A Greek mathematician of the 6th century BC, said to have found the theorem that links the sides of a right triangle.|
PYTHON|A large non-poisonous snake that squeezes its prey. Also: a very common programming language.|
QUAI|The edge of a port or river built to moor boats. Also: the platform where you wait for the train. A quay, a platform.|
QUARTZ|A very common mineral, hard, clear or coloured, made of silica. Rock crystal is a form of it. In watches: a crystal that vibrates steadily.|
QUASAR|A very far and very bright object. It is the centre of a young galaxy, where a giant black hole eats matter and shines more than billions of stars.|
QUÊTE|In a role-playing game, a mission given to the player by a character. In the old sense: a search, like the quest for the Grail.|
QUICHE|A savoury tart from Lorraine filled with bacon bits, eggs and cream, baked in the oven.|
QUIÉTUDE|Peace of mind, deep calm with no worry or trouble.|
QUITO|The capital of Ecuador, more than 2,800 m high in the Andes, near the equator.|
RABAT|The capital of Morocco, on the Atlantic. Not to be mistaken for Casablanca or Marrakech.|
RABELAIS|François Rabelais (about 1494-1553), a Renaissance writer, author of Pantagruel and Gargantua, funny stories about giants.|
RACINE|The part of a plant that goes into the soil to take up water and minerals. Also: an origin, or part of a word. A root.|
RACLETTE|A semi-hard cheese that is melted and browned, and the dish where you eat it with potatoes and cold cuts. A speciality of the Alps.|
RADAR|A device that detects the position of objects by sending radio waves that come back as an echo. Also: a speed camera.|
RADE|A large bay or basin open to the sea where ships can anchor in shelter. The harbour of Brest is famous. "Laisser en rade" means to abandon.|
RADIATEUR|A heating device that gives off heat in a room. Also: a car part that cools the engine. A radiator.|
RADIATION|Energy given off as waves or particles: light, X-rays, the rays of a radioactive element.|
RADIO|A way of broadcasting sound by waves, or the device that receives them. Also: short for radiography (a picture of bones).|
RADIS|A small round red root with a peppery taste, eaten raw with butter and salt. A radish.|
RADIUM|A radioactive metal, number 88, found by Pierre and Marie Curie in 1898. Once used in glow-in-the-dark paint and in medicine.|
RAFALE|A sudden gust of wind that lasts a short time. Also: a burst of gunfire, or a French fighter plane.|
RAFFINERIE|A factory that turns crude oil into petrol, diesel, jet fuel and other products.|
RAID|In an online game, a very hard mission done by a big group against a powerful monster. Another meaning: a quick military attack.|
RAIE|A flat fish with big wing-shaped fins, living on the bottom. Also: a line, a stripe, or the parting of hair. A ray or skate.|
RAISIN|The fruit of the vine, which grows in bunches. It is eaten fresh or dried, and made into juice and wine. A grape.|
RAISON|The ability to think, to judge and to tell true from false. Also: the reason for an act.|
RANCUNE|A lasting resentment kept against someone who offended us, without forgiving. A grudge.|
RAPACE|A bird of prey with strong claws and a hooked beak: eagle, falcon, owl. Figuratively: someone who tries to get rich by force or trickery.|
RAPHAËL|Raphael (1483-1520), an Italian Renaissance painter and architect, author of The School of Athens.|
RAPPORT|The quotient of two quantities. Also: a link between two things, or a written account, or sex. A ratio, or a report.|
RAQUETTE|A tool made of a frame with stretched strings and a handle to hit the ball in tennis or badminton. Also: a shoe for walking on snow. A racket.|
RASOIR|A blade tool used to shave hair or beard. Comes in manual or electric versions. A razor.|
RAT|A big rodent with a long bare tail, living in sewers, attics and ports. Pet rats are kept as companions.|
RÂTEAU|A garden tool with long teeth to gather leaves and stones or to level soil. A rake.|
RAVIOLI|A small square of pasta stuffed (meat, cheese, vegetables), from Italy, cooked in water or baked.|
RAYON|A segment from the centre of a circle to one of its points, half the diameter. Also: a beam of light, or a shelf in a shop. A radius, a ray.|
RAZ-DE-MARÉE|A giant wave caused by an earthquake under the sea. Also called a tsunami. Figuratively: a sudden upheaval.|
RÉACTEUR|A jet engine of a plane, or the core of a nuclear power plant where the reactions happen.|
RÉACTION|A chemical change of substances, or a response to an event. Also: jet propulsion of a plane.|
RÉALISATEUR|A person who directs the making of a film: actors, camera, staging. Steven Spielberg and Agnès Varda are some. A director.|
RÉBELLE|A person who rises against authority, or who refuses to obey. Also: hard to control. A rebel.|
RÉCESSION|A fall in economic activity, shown by lower production for at least two quarters.|
RECETTE|A list of ingredients and steps to make a dish. Also: money received. A recipe.|
RÉCIF|A rock or coral barrier just under the sea surface, dangerous for boats.|
RÉCRÉATION|A break in the school yard between two classes. Also: entertainment. Break time.|
RECTANGLE|A four-sided shape with four right angles and equal opposite sides. A square is a special case.|
RÉÉDUCATION|Care and exercises to get back the use of a limb or a function after an accident or illness.|
RÉFORME|A deep change in an institution to improve it. With a capital letter: the 16th-century religious movement that gave Protestantism. A reform.|
RÉFRACTION|A change of direction of a light ray when it goes from one medium to another, like from air to water. This is why a straw looks broken in a glass.|
RÉGENT|A person who rules a state in place of a king who is too young or unable.|
RÉGIME|The form of government of a country (monarchy, republic). Also: a diet to lose weight, or a bunch of bananas.|
RÉGIMENT|An army unit made of several battalions, led by a colonel. Figuratively: a large number of people.|
RÈGLE|An instruction you must follow in a game or in society. Also: a straight marked tool for drawing lines, or a period (in the plural). A rule, a ruler.|
REIMS|A town in Champagne, where the kings of France were crowned, in Notre-Dame cathedral. The capital of champagne.|
REINE|The wife of the king, or a woman who rules a kingdom alone. In chess, the most powerful piece. A queen.|
RELIQUE|An object or remains kept and honoured because they belonged to a saint or to Christ. Figuratively: a precious memory.|
REMBRANDT|A Dutch painter of the 17th century (1606-1669), master of light and portraits, author of The Night Watch.|
REMÈDE|A way to cure or relieve an illness: a medicine, a treatment. Figuratively: a solution to a problem.|
REMPART|A thick wall around a town or castle to defend it. Figuratively: something that protects.|
REMUE-MÉNAGE|Noisy, messy activity, a big disturbance.|
RENAISSANCE|A great artistic and intellectual movement of the 15th-16th centuries, born in Italy, that rediscovered the ancient world. Leonardo da Vinci and Michelangelo belong to it.|
RENARD|A small wild canine with red fur and a bushy tail, known for being sly. He is the hero of the Roman de Renart. A fox.|
RENDEZ-VOUS|A meeting agreed in advance between two or more people, at a set time and place. An appointment.|
RENNE|A deer of the Far North, in which both sexes have antlers. In tradition, it pulls Santa Claus's sleigh. A reindeer.|
RENNES|The capital of Brittany, in Ille-et-Vilaine.|
RENOIR|Pierre-Auguste Renoir (1841-1919), French impressionist painter, author of Bal du moulin de la Galette and Luncheon of the Boating Party.|
RENONCULE|A plant with yellow or coloured flowers, like the buttercup.|
RÉPLIQUE|What a character says in reply to another in a play. Also: an exact copy of a work, or a sharp answer.|
RÉPONSE|What you say or do when you are asked. Also: the solution of a problem. An answer.|
REPOS|A stop in activity to recover from tiredness. Also: calm, quiet. Rest.|
RÉPUBLICAIN|A supporter of the republic. Also: about the republic, or a political party.|
RÉPUBLIQUE|A political system where power is not inherited: leaders are chosen, often by election. France is one.|
REQUIEM|A mass for the dead, or the music written for it. Mozart's is famous. The word comes from Latin for "rest".|
REQUIN|A big sea fish with a cartilage skeleton and sharp teeth. Few are dangerous to humans. A shark.|
RÉSEAU|A set of machines, lines or people linked together: a computer, road or social network. A network.|
RÉSERVOIR|A tank that holds a liquid or gas (fuel tank, water tank). Also: a natural reserve.|
RÉSIGNATION|Accepting something painful without revolt, because you can do nothing.|
RÉSISTANCE|The ability to hold out against a force. In electricity: how much a material opposes the current (measured in ohms). Also: a movement against an occupier.|
RÉSISTANT|A person who fought the German occupier in France during the Second World War, from 1940 to 1944. Also: resisting. A resistance fighter.|
RESPAWN|In a video game, when a player or a monster comes back after dying.|
RESSORT|An elastic coiled part that returns to its shape after being squeezed or stretched. Figuratively: inner energy. A spring.|
RETABLE|A carved or painted panel standing behind the altar of a church.|
RÉTICENCE|Hesitating to say or accept something, a way of not saying everything.|
RÉTINE|The layer at the back of the eye that catches light and sends pictures to the brain through the optic nerve.|
RETRAIT|The act of taking out: taking money from a cash machine, leaving a place, the sea pulling back.|
RÉUNION|A French island in the Indian Ocean, east of Madagascar, with an active volcano, the Piton de la Fournaise. An overseas département. Also: the act of gathering.|
RÊVE|A series of pictures and feelings you live during sleep. Also: a wish, an aim. A dream.|
RÉVERBÈRE|A street lamp that lights the streets. The word also means "reflecting light".|
RÉVOLUTION|A sudden and deep change, often by force. The French Revolution began in 1789. Also: a full turn of one body around another.|
REYKJAVIK|The capital of Iceland, the northernmost capital in the world.|
RHÉTORIQUE|The art of speaking well and convincing. In a negative sense: fine but empty words.|
RHIN|A great river of Europe that starts in Switzerland and crosses Germany, forming the border with France in Alsace, before the North Sea. The Rhine.|
RHINOCÉROS|A big mammal of Africa or Asia with thick skin and one or two horns on its nose. Threatened by poaching. A rhinoceros.|
RHÔNE|A river that starts in Switzerland (Valais), flows through Lyon and into the Mediterranean.|
RHUBARBE|A plant whose long red stems, very sour, are eaten cooked in compote or pie.|
RHUME|A mild virus infection of the nose and throat, with sneezing, a runny nose and cough, which heals alone in a few days. A cold.|
RICHELIEU|Cardinal Richelieu (1585-1642), chief minister of Louis XIII. He strengthened royal power and founded the Académie française.|
RIDEAU|A piece of cloth hung in front of a window, to hide the view or the light. In the theatre, it goes up and down. A curtain.|
RIDEAUX|Pieces of cloth hung in front of a window to hide or filter the light. The plural of "rideau". Curtains.|
RIGA|The capital of Latvia, a port on the Baltic Sea, famous for its Art Nouveau buildings.|
RIMBAUD|Arthur Rimbaud (1854-1891), a very young French poet, author of The Drunken Boat. He stopped writing at about 20, then travelled and traded in Africa.|
RIME|The repetition of the same sound at the end of two lines. Figuratively: "sans rime ni raison" means without sense. A rhyme.|
RIRE|To show your joy through sounds and facial movements. Also a noun: the act of laughing. To laugh.|
RISQUE|The possibility that a harmful event happens. "Prendre un risque" means to knowingly expose yourself to danger. A risk.|
RIVAGE|The strip of land along the sea, a lake or a river. A shore.|
RIVE|The edge of a river or lake, the land that touches the water. Right bank and left bank are named looking downstream. A bank.|
RIZ|A cereal grown in Asia in paddy fields, whose cooked grains are eaten. The base of the diet of half of humanity. Rice.|
ROBE|A women's garment in one piece, covering the upper body and legs. Also: an animal's coat, or the colour of a wine. A dress.|
ROBESPIERRE|Maximilien de Robespierre (1758-1794), a lawyer and Jacobin leader of the French Revolution. He led the Terror before he was guillotined.|
ROBINET|A device that opens or closes the supply of a liquid in a pipe: water, gas. A tap.|
ROBOT|A machine programmed to do tasks automatically. The word comes from Czech "robota" (forced labour).|
RODIN|Auguste Rodin (1840-1917), French sculptor, author of The Thinker and The Kiss.|
ROGUELIKE|A video game where the dungeon is new every time you play, and if you die you start again from zero. The name comes from Rogue, a game from 1980.|Every run of this roguelike is different, and you lose everything when you die.
ROI|A man who rules a kingdom for life, by inheritance. In chess, the main piece you must protect. Also: a card (the king of hearts). A king.|
ROITELET|The smallest bird in Europe: it weighs only a few grams and has a small yellow crest.|
ROMAN|A long prose story that tells an invented tale. Also: a medieval building style with half-circle arches (l'art roman). A novel.|
ROMANCIER|An author of novels, long stories in prose. A novelist.|
ROMANESQUE|Like a novel: full of adventures, twists and big feelings.|
ROMARIN|A scented herb of the south, with narrow, fragrant leaves, which flavours meat and grilled vegetables. Rosemary.|
RONDELLE|A small thin disc of metal, vegetable or sausage, or a hockey puck. Also: a flat part placed under a nut. A washer, or a slice.|
RONDO|A musical form where the same tune comes back many times, between different verses.|
ROSACE|A large round stained-glass window in a cathedral, shaped like a rose. Also: a round decoration pattern.|
ROSE|A scented flower of the rose bush, with thorns on the stem. Also: a colour between red and white. A rose, pink.|
ROSEAU|A marsh plant with a tall, hollow, flexible stem that bends in the wind without breaking, as in La Fontaine's fable. A reed.|
ROSÉE|Fine water droplets that settle on grass and leaves in early morning. Dew.|
ROSSIGNOL|A small brown bird famous for its sweet song, especially at night in spring. A nightingale.|
ROTATION|The movement of a body turning around an axis. The Earth turns once around itself in 24 hours.|
RÔTI|A piece of meat cooked in the oven or on a spit. The Sunday roast is a tradition. Also: cooked that way. A roast.|
ROTULE|A small flat, round bone at the front of the knee. Also: a mechanical joint part.|
ROUE|A disc that turns around an axle to move a vehicle. Invented over 5,000 years ago. A wheel.|
ROUEN|A town in Normandy on the Seine, called "the city of a hundred spires", where Joan of Arc was burned in 1431. Famous for its cathedral painted by Monet.|
ROUGE|The colour of blood, a ripe tomato and the traffic light that means stop. Red.|
ROUGET|A sea fish with red skin and fine flesh, which looks for food in the sand with its barbels. A red mullet.|
ROULEMENT|A mechanical part with balls or rollers that lets an axle turn with little friction. Also: taking turns between people.|
ROUMANIE|A country in eastern Europe, with the Carpathians and Count Dracula's Transylvania. Capital: Bucharest. Romania.|
ROUTE|A road built for vehicles that links places. Also: a route, a direction. A road.|
RUBENS|Peter Paul Rubens (1577-1640), a Flemish baroque painter, known for his mythological scenes and his full-figured women.|
RUBIDIUM|A soft, very reactive metal (number 37, symbol Rb) that catches fire in water. Used in some atomic clocks.|
RUBIS|A precious stone of deep red, one of the most expensive. Also: a hard stone used as a bearing in a watch. A ruby.|
RUE|A way lined with houses in a town or village. A street.|
RUGBY|A team sport with an oval ball, played by hand and foot, with tries, conversions and scrums. Born in England in 1823, at Rugby.|
RUISSEAU|A small shallow watercourse that feeds rivers. A stream.|
RUSSIE|The largest country in the world, across Europe and Asia. Capital: Moscow. Russia.|
RYTHME|The way sounds, movements or events are spread over time: the regular beat of a song, a heart...|
SABLE|A material made of tiny grains of rock or shell. Found on beaches and in deserts. Sand.|
SAC À DOS|A bag worn on both shoulders, for hikes or school. A backpack.|
SAC|A flexible container of cloth, paper or plastic, with or without handles, to carry or store things. A bag.|
SACOCHE|A shoulder bag, of leather or cloth, used to carry papers or tools.|
SAFRAN|A golden spice from the crocus flower, the most expensive in the world. It colours paella and bouillabaisse.|
SAGACITÉ|A sharpness of mind that lets you understand or guess fast.|
SAGESSE|The quality of someone who judges well and acts with care and balance, thanks to experience.|
SAHARA|The largest hot desert in the world, covering much of northern Africa.|
SAINT-ESPRIT|In the Christian religion, the third person of the Trinity, with the Father and the Son.|
SALADE|A green plant with tender leaves eaten raw. Also: a cold dish of dressed vegetables. A salad.|
SALAIRE|Money an employee gets in exchange for work, often each month. A salary.|
SALAMANDRE|A black amphibian spotted with yellow, living in wet forests. It gives off an irritating liquid.|
SALINITÉ|The amount of salt in water. In the ocean it is on average 35 grams per litre.|
SALLE DE BAIN|The room of the house where you wash, with a bath or shower and a basin. A bathroom.|
SALON|A room where you receive guests and relax. Also: an exhibition (book fair), or a hairdresser's. A living room.|
SAND|George Sand (1804-1876), a French novelist who took a man's pen name. She was the partner of Chopin and Musset.|
SANDALE|A light, open shoe held by straps, worn in summer. A sandal.|
SANDBOX|A kind of video game where the player is free to explore and build with no set goal. Minecraft is one. In computing: an isolated space to test code.|
SANDWICH|A filling put between two slices of bread or in a baguette. The name comes from the Earl of Sandwich.|
SANG|The red liquid that flows in the vessels and carries oxygen and nutrients all over the body. Blood.|
SANGLIER|A wild pig with hard bristles and tusks, living in forests. It digs the ground with its snout. Obelix eats it. A wild boar.|
SANS FIL|Working without a cable, by radio waves: wireless headphones, Wi-Fi.|
SANS-ABRI|A person with no home who sleeps outside or in shelters. Homeless.|
SANS-GÊNE|Acting without caring about bothering others. Said of someone who does not hold back.|
SANTÉ|The state of a body and mind that work well. We say "à votre santé" when we toast. Health.|
SANTIAGO|The capital of Chile, at the foot of the Andes. Also the name of several other cities.|
SAPHIR|A blue precious stone, very hard, a kind of corundum. Also: the needle of a record player. A sapphire.|
SAPIN|A conifer with needles, decorated at Christmas. Its wood is used to make furniture. A fir.|
SARCASME|Bitter and cruel mockery, a hurtful joke.|
SARCOPHAGE|A stone, marble or metal coffin, often decorated, used in ancient times, especially in Egypt.|
SARDAIGNE|A large Italian island in the Mediterranean, just south of Corsica, from which it is separated by the Strait of Bonifacio.|
SARDINE|A small silver sea fish, eaten grilled or tinned in a box of oil. A sardine.|
SARTRE|Jean-Paul Sartre (1905-1980), French philosopher and writer, author of Nausea and a figure of existentialism. He refused the Nobel Prize in 1964.|
SATELLITE|A body that goes around a planet. The Moon is the Earth's natural satellite. There are also artificial satellites (weather, GPS).|
SATIRE|A work that mocks the vices and silly sides of an era or a person, with irony. La Fontaine's Fables contain satires.|
SATURNE|The sixth planet of the solar system, surrounded by rings of ice and rock. It is the second largest planet. Roman god of farming. Saturn.|
SAUCISSE|A casing filled with seasoned minced meat, which is cooked. Examples: the Strasbourg sausage, the Toulouse sausage.|
SAUCISSON|A pork cold cut, a big dry or cooked sausage, eaten in slices. Also: a tied-up parcel.|
SAULE|A tree that grows by water, with flexible branches. The weeping willow has hanging branches. A willow.|
SAUMON|A big fish with pink flesh that is born in a river, lives at sea and swims back to lay eggs where it was born. Smoked, it tops blinis. Salmon.|
SAUT|The act of rising into the air with a run-up, pushing off the ground. Found in athletics (long jump, high jump). A jump.|
SAUTE-MOUTON|A children's game where you jump over a friend who is crouching.|
SAUTERELLE|An insect with long back legs that jumps, whose male makes a rattling sound. Close to the locust. A grasshopper.|
SAVANE|A big grassy plain in tropical regions, with a few lone trees, where lions, giraffes and elephants live. A savanna.|
SAVANT|A person with wide scientific knowledge. Also: learned and well read. A scholar.|
SAVOIR-FAIRE|Practical skill gained from experience, ability in a job or in a situation. Know-how.|
SAVOIR-VIVRE|Knowing and respecting the rules of politeness and good behaviour in society. Good manners.|
SAVOIR|All the knowledge gained. Also a verb: to know a fact, to be able to do something.|
SAVON|A product that lathers and cleans the body or clothes, made from fats and soda. Marseille soap is famous. Soap.|
SAXOPHONE|A brass wind instrument with a reed, invented by Adolphe Sax, much used in jazz.|
SCARABÉE|A beetle with a hard, shiny shell. For the Egyptians, the sacred scarab stood for rebirth.|
SCÉNARIO|A text that describes the story of a film, its dialogue and scenes. Also: a series of possible events. A script, a scenario.|
SCÉNARISTE|A person who writes scripts for films, series or video games.|
SCÈNE|The part of a theatre where actors perform. Also: an episode of a play or film, or an argument (faire une scène). A stage, a scene.|
SCEPTIQUE|Who doubts everything or what he is told, and asks for proof. The sceptics were a Greek school of philosophy.|
SCEPTRE|A decorated rod held by a ruler as a sign of power, along with the crown.|
SCHISTE|A rock that splits into layers, like slate. It is mined for roofs; it sometimes contains gas.|
SCIE|A tool with a toothed blade to cut wood, metal or stone. Also: a song repeated too much. A saw.|
SCOLIOSE|A bending of the spine to the side, with a small twist. It often appears in the teenage years.|
SCOOTER|A motorised two-wheeler with a floor for the feet and a small body, handy in town.|
SCORE|The total of points obtained in a game or match. An English word that became common.|
SCORPION|A small animal with eight legs, big pincers and a tail ending in a poisonous sting. It lives in hot regions. Also: a zodiac sign.|
SCRIPTORIUM|A workshop in a monastery where monks copied manuscripts by hand.|
SCRUPULE|Hesitation before an act that might be wrong: a moral doubt. Also: a concern for accuracy.|
SCULPTEUR|An artist who makes works in 3D, by cutting stone, marble or wood, or by shaping clay. A sculptor.|
SCULPTURE|The art of cutting, shaping or putting together materials to make 3D works. Also: the work itself. Sculpture.|
SEAU|A cylindrical container with a handle, to carry water or materials. Children have one at the beach. A bucket.|
SECRET|Information you keep hidden and do not reveal. Also: hidden, kept apart.|
SÉDIMENT|A deposit of particles (sand, mud, debris) left by water, wind or ice, which slowly forms rocks.|
SEICHE|A sea mollusc close to the octopus and the squid, with an inner bone (the cuttlebone). It releases ink.|
SEIGNEUR|In the Middle Ages, the master of a fief with land and castles, served by vassals and peasants. Also: God, in religion. A lord.|
SEINE|A river in northern France that flows through Paris and into the English Channel near Le Havre.|
SÉISME|An earthquake: a sudden shaking of the ground, caused by the movement of tectonic plates.|
SEL|A white substance that boosts the taste of food. It is taken from the sea or from mines. Its chemical formula is NaCl. Salt.|
SEMAINE|A period of seven days, from Monday to Sunday. France usually counts five working days. A week.|
SEMOULE|Crushed grains of durum wheat, used to make couscous or desserts. Semolina.|
SÉNAT|The upper house of parliament. In France, 348 senators chosen by indirect vote. In Rome, the assembly of heads of families. The Senate.|
SÉNATEUR|A member of the Senate. He is elected for six years. A senator.|
SÉNÉGAL|A West African country on the Atlantic. Its capital is Dakar.|
SÉNESCHAL|A great officer of the king or a lord in the Middle Ages, in charge of justice and running a region.|
SENS UNIQUE|A street where you can only drive in one direction. Figuratively: a one-way relationship. One-way.|
SENTENCE|A decision made by a judge, or a short thought that expresses a moral truth (a maxim).|
SÉOUL|The capital of South Korea, a huge modern city, a centre of K-pop and video games. Seoul.|
SEQUOIA|A giant conifer of California, among the biggest trees in the world: some are over 100 m tall.|
SÉRÉNITÉ|A deep, peaceful calm, of the mind as of the sky, that nothing disturbs.|
SERF|A peasant in the Middle Ages, tied to a lord's land, who owed him work and payments. He was not a slave, but not free to leave.|
SÉRIE|A run of things of the same kind following each other. Also: a TV series, or a set of questions.|
SERPENT|A legless reptile with a long body that crawls. Some are poisonous. Also: the symbol of the devil in the Bible. A snake.|
SERPILLIÈRE|A piece of thick cloth used to wash the floor. A floor cloth.|
SERRURE|A mechanism fixed to a door or a chest, opened with a key. A lock.|
SERRURIER|A craftsman who makes, fits and repairs locks and keys. A locksmith.|
SÉRUM|The liquid part of blood. Also: a solution given by drip, or a skin-care product. An "antivenom serum" treats bites.|
SERVEUR|A person who serves customers in a restaurant or café. Also: a central computer that provides services over the network. A waiter, a server.|
SERVIETTE|A cloth to wipe your hands, body or mouth at the table. Also: a document bag. A towel, a napkin.|
SÉSAME|A plant whose small seeds are used as food and give an oil. "Open Sesame" is a phrase from the Arabian Nights.|
SEXTANT|A navigation tool that measures the angle between a star and the horizon, to find your latitude at sea. Its name comes from "a sixth of a circle".|
SHADER|A small program run by the graphics card. It decides how each point of a 3D image looks: colour, light, shine and shadow.|This shader makes the sunlight look hand-drawn.
SHAKESPEARE|William Shakespeare (1564-1616), English playwright, author of Hamlet, Romeo and Juliet, Macbeth. The most famous playwright in the world.|
SHAMPOOING|A liquid product that washes hair and scalp. The word comes from Hindi. Shampoo.|
SIBÉRIE|A vast region of north-east Russia, very cold, with huge forests. Prisoners were sent there in exile. Siberia.|
SICILE|The largest island in the Mediterranean, south of Italy, with the volcano Etna. Its capital is Palermo. Sicily.|
SIÈGE|The surrounding of a town or fortress by an army to take it. Also: a piece of furniture to sit on, or the main place of a company. A siege, a seat.|
SIFFLET|A small instrument that makes a high sound when you blow it. The referee uses it to stop play. A whistle.|
SILENCE|No noise or words. "Silence is golden".|
SILEX|A very hard rock that gives sparks when struck. Prehistoric people made tools and weapons from it. Flint.|
SILICIUM|Chemical element number 14, very common in sand, used to make electronic chips. Silicon.|
SILLAGE|The trail a boat leaves on the water as it moves. Figuratively: a trace left behind someone.|
SINGE|A mammal close to humans, with nimble hands, often living in trees: chimpanzee, macaque, baboon. A monkey.|
SINUS|In trigonometry, the ratio of the side opposite an angle to the hypotenuse. Also: the hollow spaces in the bones around the nose.|
SIROCCO|A hot, dry wind from the Sahara. It blows over the Mediterranean and can fill the air with red sand.|
SITE|A set of web pages linked together, found at an address. Also: a geographical place, like a historic site.|
SITTELLE|A small bird that climbs up and down tree trunks, head first downwards.|
SKI|A long, narrow board fixed to the feet to glide on snow. Also: the sport of gliding on snow.|
SKIN|In a video game, the look of a character or a weapon, which changes how it looks but not what it can do.|
SMARAGDE|An old name for the emerald, from Greek.|
SOBRIÉTÉ|Moderation in eating and drinking, or a plain style without excess.|
SOCIALISME|A way of thinking that wants a more equal society, by limiting private ownership of the means of production.|
SOCRATE|An Athenian philosopher of the 5th century BC. He wrote nothing: he asked questions to make people think. He was sentenced to death and drank hemlock.|
SODIUM|A soft, very reactive metal. Combined with chlorine, it makes table salt.|
SOEUR|A girl who has the same parents as another child. Also: a nun. A sister.|
SOFIA|The capital of Bulgaria, at the foot of Mount Vitosha.|
SOIR|The end of the day, at nightfall. Evening.|
SOLDAT|A military man in the ranks who serves in an army. The Unknown Soldier: a monument to unidentified dead. A soldier.|
SOLE|A flat fish liked for its fine flesh, eaten "meunière" (pan-fried in butter).|
SOLEIL|The star at the centre of our solar system, which gives us light and heat. Also: a sunflower, or the day star. The Sun.|
SOLFÈGE|The study of reading music: learning the notes, the rhythms and the bars on a score.|
SOLIDE|A state of matter that keeps its shape, like stone or wood. Figuratively: strong. Solid.|
SOLITUDE|The state of being alone, by choice or not. Also: a quiet, isolated place. Solitude.|
SOLSTICE|A time of year when the Sun is at its highest or lowest point: the longest day (June) or the shortest (December) in the north.|
SOLVANT|A liquid able to dissolve another substance, like water for salt, or acetone for nail polish.|
SOMME|A river in Picardy. Also: a département, and a great battle of 1916. In everyday use, the result of an addition, or a sum of money. "En somme" means in short.|
SOMMEIL|A natural state of rest where you are unconscious and the body recovers. We sleep on average eight hours a night. Sleep.|
SON|A vibration of the air heard by the ear. Also: a possessive word (his, her), or part of the wheat grain (bran). Sound.|
SONATE|A piece of music for one or two instruments, in several parts (usually three or four): for example, Beethoven's "Moonlight Sonata".|
SONNET|A poem of fourteen lines: two quatrains and two tercets. Ronsard and Baudelaire wrote some.|
SOPHISME|A false argument that looks correct, made to trick people.|
SOPHOCLE|A tragic poet of Athens in the 5th century BC, author of Oedipus the King and Antigone.|
SOPRANO|The highest woman's voice, or the singer who has it. Also: a young boy with an unbroken voice.|
SORBET|A frozen dessert made of fruit juice or pulp, water and sugar, with no milk or cream.|
SORCIER|In stories, a man who uses magic and casts spells. Figuratively: very skilful.|
SORTILÈGE|A harmful magic act cast on someone: a curse. Figuratively: an irresistible charm.|
SOUCI|An orange garden flower. Also: worry, trouble, concern. A marigold.|
SOUCOUPE|A small plate on which you put the cup. "Flying saucers" are imaginary alien craft. A saucer.|
SOUDURE|Joining two parts, mostly metal, by melting or with an added metal. Also: the joined spot. A weld.|
SOUFFLEUR|In the theatre, a hidden person who gives actors their lines when they forget. Also: some whales that blow water.|
SOUPE|A hot liquid dish made of vegetables, meat or fish cooked in water or broth. Soup.|
SOURCE|The place where water comes out of the ground and gives birth to a stream or river. Figuratively: the origin of information. A spring, a source.|
SOURICEAU|A baby mouse.|
SOURIS|A small grey rodent with a long tail, which nibbles. Also: a small device linked to a computer that you move to move the cursor. A mouse.|
SOUS-COTÉ|Judged to be worth less than its real quality: what is not valued enough.|
SOUS-ENTENDU|What is made to be understood without saying it clearly, a hint.|
SOUS-MARIN|A ship able to travel under water. Also: what is under the sea. A submarine.|
SOUVERAIN|The supreme head of a state (king, queen, emperor). Also: very effective, or an old British gold coin. A sovereign.|
SPAGHETTI|Long, thin, round Italian pasta, eaten with tomato or bolognese sauce. It means "little strings".|
SPARTE|A city of ancient Greece, famous for its harsh education and its warriors. "Spartan" means austere. Sparta.|
SPATH|An old word for minerals that easily split into thin plates, like Iceland spar (clear calcite) and fluorspar.|
SPATULE|A flat, flexible tool to turn food, spread or scrape. A spatula.|
SPECTRE|The spreading of light into colours, like in a rainbow. Also: a ghost, or a threat.|
SPEEDRUN|Finishing a video game as fast as possible, sometimes using bugs. The fastest players set world records.|
SPHÈRE|A perfectly round solid whose points are all the same distance from the centre: a ball, a planet. A sphere.|
SPHINX|A monster with a lion's body and a human head. The one in Egypt guards the pyramids of Giza. In the Greek legend, it asked travellers a riddle and ate those who failed.|
SPIROU|A hotel bellboy and hero of a Belgian comic, with his squirrel Spip. Created in 1938. Also: a comics magazine.|
SPRINT|A very fast race over a short distance. Also: a burst at the end of a race, or a period of intense effort at work.|
SQUELETTE|All the bones that form the frame of the body and protect the organs. An adult human has 206. A skeleton.|
STADE|A large field surrounded by stands, where sports competitions take place. Also: a stage (stage of an illness). A stadium.|
STALACTITE|A point of limestone that hangs from the roof of a cave. It grows drop by drop from water full of minerals. It grows down; a stalagmite grows up.|
STALAGMITE|A point of limestone that grows up from the floor of a cave, where drops fall from the roof. It is often right under a stalactite.|
STATISTIQUE|The science that collects, sorts and reads numbers to draw conclusions. Also: a figure that comes from such a calculation.|
STATUE|A sculpture of a person, an animal or a figure, set on a base.|
STEAK|A slice of beef, grilled or pan-fried. An English word; "steak haché" is minced meat shaped as a patty.|
STÈLE|An upright stone with writing or decoration, often for a grave or a memorial.|
STENDHAL|Henri Beyle, known as Stendhal (1783-1842), French writer, author of The Red and the Black and The Charterhouse of Parma.|
STEPPE|A large, dry, grassy plain with no trees, in central Asia and eastern Europe.|
STÉTHOSCOPE|A Y-shaped tool that the doctor puts on your chest to listen to the heart and lungs.|
STOCKHOLM|The capital of Sweden, built on fourteen islands, where the Nobel Prize is awarded each year (except the Peace Prize).|
STOÏCISME|A Greek and Roman philosophy that teaches you to stay calm facing pain and fate. By extension: calm courage. Marcus Aurelius was a stoic.|
STRASBOURG|A city in Alsace, on the Rhine, home of the European Parliament and famous for its cathedral.|
STROMBOLI|An island and volcano north of Sicily, almost always in light eruption. It is called the lighthouse of the Mediterranean.|
STROPHE|A group of lines forming a unit in a poem, like a verse of a song. A stanza.|
STYLO|A tool for writing with ink, ballpoint or nib. Short for "stylographe". A pen.|
SUBLIMATION|When a solid turns straight into gas without becoming liquid.|Dry ice "smokes" by sublimation.
SUBTIL|Fine and delicate, noticing or expressing shades of meaning: a subtle remark, a subtle perfume.|
SUBVENTION|Money given by the state or a local authority to a club or a company.|
SUCRE|A sweet substance used to sweeten food. It comes from sugar cane or beet. Sugar.|
SUÈDE|A Scandinavian country in northern Europe, whose capital is Stockholm. Sweden.|
SUFFIXE|A part placed after a root to make a new word: in "slowness", "-ness" is a suffix.|
SUFFRAGE|A vote, or a voice cast in an election. Universal suffrage gives all adults the right to vote.|
SUISSE|A country in central Europe, neutral, covered by the Alps. Federal capital: Bern. Switzerland.|
SULTAN|The title of Muslim rulers, especially of the Ottoman Empire. Also, in tales, a rich eastern lord.|
SUMATRA|A big island of Indonesia, west of Java, covered with rainforest and volcanoes.|
SUPERNOVA|A giant explosion of a star at the end of its life, which shines for a time as much as a whole galaxy.|
SURF|A board sport where you stand on a board and glide on a wave. Also: "to surf" the internet.|
SURICATE|A small mammal of southern Africa that stands up to keep watch. It lives in colonies.|
SURPRISE|An unexpected event that amazes, pleasant or not. Also: a gift hidden before giving it.|
SURVÊTEMENT|A comfortable sports outfit (jacket and trousers) in soft fabric. A tracksuit.|
SUTURE|A stitch that closes a wound. Also, the line where two skull bones join.|
SUZERAIN|A feudal lord with vassals who owed him loyalty and service in return for land and protection.|
SYDNEY|The biggest city in Australia, famous for its opera house with white sails and its arch bridge.|
SYLLABE|A group of sounds said in one breath. The word "chocolat" has three syllables (cho-co-lat). A syllable.|
SYLLOGISME|A logical argument in three steps: two starting statements (premises) and a conclusion that follows.|All men are mortal; Socrates is a man; so Socrates is mortal.
SYMBIOSE|A long link between two living things that both gain from it. Figuratively, a close and happy union.|A lichen is a symbiosis between a fungus and an alga.
SYMÉTRIE|An exact match between the two sides of a shape around an axis, as in a mirror. Symmetry.|
SYMPHONIE|A large work for orchestra, split into several movements. Beethoven's and Mozart's are famous. A symphony.|
SYMPTÔME|A visible or felt sign that shows an illness: fever, cough, pain, tiredness. A symptom.|
SYNECDOQUE|A figure of speech that names the whole by one of its parts (or the other way round).|"A sail on the horizon" to mean a boat.
SYNONYME|A word with a very close meaning to another, which you can often use in its place.|"Joli" and "beau" are synonyms in French.
SYNTHÈSE|Making a complex substance from simpler parts. Also: an overall summary that brings several elements together.|
SYRIE|A Middle Eastern country on the Mediterranean. Its capital is Damascus, one of the oldest inhabited cities in the world. Syria.|
TABLE DE NUIT|A small piece of furniture next to the bed, where you put your lamp or alarm clock. A bedside table.|
TABLE|A piece of furniture with a top on legs, for eating, working or putting things on. Also: a chart (multiplication table).|
TABLEAU NOIR|A large dark board on which you write with chalk, in class. Today often replaced with a whiteboard. A blackboard.|
TABLEAU|A work painted on canvas, hung on a wall. Also: a board you write on in class, or an organised list of data. A painting, a table.|
TABLIER|A garment tied in front of you to protect your clothes, in the kitchen or when doing DIY. Also: the deck of a bridge. An apron.|
TABOURET|A seat with no back or arms, often with three or four legs. A stool.|
TAHITI|The largest island of French Polynesia, in the South Pacific. Its capital is Papeete. Gauguin lived there.|
TALUS|A slope of earth along a road or a field.|
TAMBOUR|A cylindrical percussion instrument with a stretched skin, hit with sticks. Also: the drum of a washing machine. A drum.|
TAMBOURIN|A hand percussion instrument: a round frame with a stretched skin and small cymbals. Also a long drum from Provence.|
TAMISE|A river in southern England that flows through London, with Big Ben and Tower Bridge on its banks.|
TANCHE|A pond fish with greenish, slimy skin and a stocky body.|
TANGAGE|The movement of a boat rocking from front to back, from bow to stern. Not the same as rolling, which tilts from side to side.|
TANGENTE|A line that touches a curve at one point only, without crossing it. In trigonometry: the ratio of sine to cosine.|
TANK|In a team game, a very tough character whose job is to take the hits. Another meaning: a military vehicle.|
TANZANIE|An East African country, home to Kilimanjaro, the Serengeti and the island of Zanzibar. Its official capital is Dodoma.|
TAPIOCA|A starch from cassava, sold as small pearls, used to thicken soups or make desserts.|
TAPIS|A large piece of thick cloth covering the floor. "Mettre sur le tapis" means to bring up a topic. A rug.|
TAPISSERIE|A large decorative woven or embroidered cloth hung on a wall. The Bayeux Tapestry tells of the conquest of England in 1066. Also: wallpaper.|
TARENTULE|A big hairy spider. The name means either a spider of southern Europe (the wolf spider) or the American tarantulas.|
TARIF|The price set for a service or product. Also: the list of those prices. A rate.|
TARN|A river in southern France, a tributary of the Garonne, that flows through Albi and forms spectacular gorges.|
TAROT|A card game of 78 cards, including the trumps numbered 1 to 21 and the Excuse. Also used for fortune telling.|
TARTE|A pastry made of a round dough case filled with fruit, cream or vegetables. Also, in slang: a slap.|
TASSE|A small container with a handle, to drink hot liquids like coffee, tea or chocolate. A cup.|
TAUPE|A small mammal that lives underground and digs tunnels, leaving molehills. It is almost blind. A mole.|
TAUREAU|The adult male of the cow, not castrated, raised for breeding or the bullfight. Also: a zodiac sign. A bull.|
TAXE|A tax charged on a product, service or activity: VAT is a tax on consumption.|
TAXI|A car with a driver that you pay per trip, to go from one place to another.|
TÉHÉRAN|The capital of Iran, at the foot of the Elburz mountains. Tehran.|
TÉLÉCHARGER|To copy a file from a server onto your device. To download.|
TÉLÉGRAPHE|A device that sends coded messages far away by electric signals, invented in the 19th century. Samuel Morse made the code used.|
TÉLÉPHONE|A device that lets you talk at a distance, and today surf the internet. Invented in the 19th century by Graham Bell. A telephone.|
TÉLESCOPE|An optical instrument, with lenses and mirrors, that lets you see very far objects like stars.|
TÉMÉRAIRE|Brave to the point of being reckless, taking risks without thinking. Charles the Bold, Duke of Burgundy, was one.|
TÉMÉRITÉ|Reckless courage that makes you take risks without thinking.|
TÉMOIN|A person who saw or heard something and can report it. Also: the baton passed in a relay race. A witness.|
TEMPÊTE|A very violent wind, often with rain, snow or big waves. A storm.|
TEMPS|The duration that passes, which we measure in seconds, minutes, hours. Also: the weather, and the tense of a verb (present, past). Time.|
TÉNACITÉ|Stubborn effort towards one's goals, refusing to let go.|
TENAILLES|A tool with two joined arms to grip, cut or pull out things, like nails. Pincers.|
TENDON|A strong cord that attaches a muscle to a bone. The biggest in the body is the Achilles tendon, at the heel.|
TENNIS|A racket sport where two players or two pairs hit a ball over a net. Roland-Garros is the big French tournament.|
TENSION|The difference in electric potential between two points, measured in volts. Also: a force that stretches, or a conflict.|
TERGIVERSER|To look for ways around so as not to decide or answer clearly.|
TERMITE|A social insect living in colonies, in termite mounds, which eats wood.|
TERRE-NEUVE|A large island in eastern Canada, long famous for cod fishing. Large dogs have the same name (Newfoundland).|
TERRE-PLEIN|A flat, raised area of earth, like in the middle of a road or behind a rampart.|
TERRE|Our planet, the third from the Sun. Also: ground, the material where plants grow. Earth.|
TERREUR|A period of the French Revolution (1793-1794) when the government had thousands of suspects executed. Also: great fear. Terror.|
TESTAMENT|A document where a person says who gets their estate after death. In the Bible: the Old and New Testament. A will.|
TÉTARD|The larva of a frog or toad, living in water and breathing with gills. It slowly changes into an adult. A tadpole.|
TÊTE|The upper part of the body, which holds the brain, eyes, nose and mouth. Also: the front of a line. A head.|
TEXTE|A set of written sentences that form a whole: an article, a poem, a novel. A text.|
TEXTURE|An image that covers the surface of a 3D object to give it a material look: wood, stone, skin.|
THAÏLANDE|A country in Southeast Asia, formerly Siam, known for its Buddhist temples and beaches. Its capital is Bangkok. Thailand.|
THÉ|A hot drink made by soaking leaves of the tea plant, from Asia. There is green, black and white tea.|
THÉÂTRE|The art of performing a story on stage with actors in front of an audience. Also: the place where plays are shown. Theatre.|
THÉIÈRE|A container with a spout and lid, where tea is brewed and served. A teapot.|
THÉORÈME|A mathematical statement that has been proved from starting rules and truths.|Pythagoras' theorem links the sides of a right triangle.
THERMOMÈTRE|A tool that measures temperature, in degrees Celsius or Fahrenheit. It may contain mercury or coloured alcohol. A thermometer.|
THÉSAURUS|A book or database that sorts words by idea and synonym, to help you find the best word.|
THON|A large, fast sea fish with red or pink flesh. It is eaten fresh or tinned. Tuna.|
THORAX|The part of the body between the neck and the belly, which holds the heart and lungs, protected by the ribs.|
THYM|A strongly scented herb of the scrubland, part of herbes de Provence and the bouquet garni. Thyme.|
TIBIA|The main bone of the lower leg, between the knee and the ankle, at the front, the one you bump. The shinbone.|
TIGE|The part of a plant that holds the leaves and flowers and carries sap. Also: a thin rod. A stem.|
TIGRE|A large Asian cat with orange fur striped with black. The biggest of the cats. A tiger.|
TILLEUL|A large tree whose dried flowers are used to make a calming herbal tea. A linden.|
TIMBALE|A big bowl-shaped drum with a stretched skin, used in the orchestra. Also: a small metal cup, or a kitchen mould.|
TIMIDITÉ|A lack of confidence that makes you hesitate to speak or act in front of others. Shyness.|
TINTIN|A young Belgian reporter with a blond quiff, hero of Hergé's comics, with his dog Snowy.|
TIRE-BOUCHON|A tool with a spiral screw used to remove the cork from a bottle. Also: a curl of hair. A corkscrew.|
TIRE-LIRE|A small box closed with a slot, where you put your savings. Often shaped like a pig. A piggy bank.|
TIROIR|A sliding box fitted in a piece of furniture, which you pull out to store things. A drawer.|
TITAN|In Greek myth, a giant of a divine generation before Zeus. Also: the biggest moon of Saturn.|
TITANE|A light, very strong metal that resists corrosion, used in aviation and for implants. Titanium.|
TOBOGGAN|A slippery slope you slide down, in a playground. Originally, a Canadian sledge. A slide.|
TOILE|A strong woven cloth. Also: a picture painted on this cloth, a spider's web, or a network (la Toile, the internet). Canvas.|
TOIT|The top part of a building, which covers it and protects from rain: tiles, slate, terrace. Also: a home (to have a roof over your head). A roof.|
TOKYO|The capital of Japan, one of the biggest cities in the world, between tradition and high technology.|
TOLÉRANCE|Accepting the opinions, beliefs or ways of life of others, even if you do not share them. Tolerance.|
TOLSTOÏ|Leo Tolstoy (1828-1910), Russian writer, author of War and Peace and Anna Karenina.|
TOMATE|A red fruit used as a vegetable, rich in water. The base of ketchup and sauces. It comes from America. A tomato.|
TONDEUSE|A machine that cuts the grass of a lawn. Also: a device to cut hair or wool. A mower, clippers.|
TONNERRE|A loud, rumbling noise made by lightning. We hear it after the flash, because sound is slower than light. Thunder.|
TOPAZE|A clear gemstone, most often yellow or blue.|
TOPIC|A subject of discussion on a forum, with the participants' messages. An English word meaning "subject".|
TORCHON|A piece of cloth for drying dishes or cleaning. Slang: a badly written, dirty text. A tea towel.|
TORNADE|A violent whirl of air shaped like a funnel, which starts from a storm cloud and destroys everything in its path. A tornado.|
TORPEUR|A numb state that makes you slow and weak, especially because of heat or tiredness.|
TORRENT|A fast, noisy mountain stream that runs down a steep slope. Figuratively: a violent flow.|
TORTUE|A slow reptile with a shell, living on land or in water. She wins the race against the hare. A tortoise, a turtle.|
TOSCANE|A region of central Italy, with Florence and Pisa. Known for its hills, cypresses and vineyards (chianti). Tuscany.|
TOUCAN|A tropical American bird, easy to know by its huge coloured beak.|
TOULON|A big naval port in the Var, on the Mediterranean, base of the French fleet.|
TOULOUSE|A city in south-west France, nicknamed "the pink city" because of its bricks. The capital of aerospace (Airbus).|
TOUNDRA|A large frozen plain in polar regions, where only moss, lichen and small bushes grow.|
TOUR EIFFEL|A 330 m metal tower built in Paris for the 1889 World's Fair by Gustave Eiffel. A symbol of the capital. The Eiffel Tower.|
TOURBIÈRE|A wet area where dead plants pile up and form peat, a fuel.|
TOURELLE|A small tower, often round, attached to the corner of a building or castle. Also: the gun position of a tank. A turret.|
TOURMALINE|A family of minerals used as gems in jewellery, in many colours.|
TOURNESOL|A big yellow flower whose head follows the Sun. Its seeds give oil. A sunflower.|
TOURNEVIS|A tool with a handle and a flat or cross-shaped tip to tighten or loosen screws. A screwdriver.|
TOURS|A town in Indre-et-Loire, on the Loire, where Balzac was born and Rabelais lived. Speciality: rillettes.|
TOURTERELLE|A small pigeon with grey-pink feathers and a soft cooing. A symbol of tenderness and peace. A turtle dove.|
TOUT DE SUITE|Immediately, without waiting. "I'm coming right away".|
TRACHÉE|The tube that brings air from the throat to the lungs, held open by rings of cartilage.|
TRACTEUR|A powerful farm vehicle with big wheels, which pulls tools or trailers in fields. A tractor.|
TRAGÉDIE|A play on a serious subject, which ends badly for the heroes (Racine, Corneille). Also: a dramatic event. A tragedy.|
TRAILER|The English word for "bande-annonce": a montage of short clips to make you want to see a film. Also: a trailer, towed behind a vehicle.|
TRAIN|A vehicle on rails made of carriages pulled by a locomotive. The TGV is a high-speed train.|
TRAIT D'UNION|A short dash (-) that links two words or two parts of a word (arc-en-ciel). Figuratively: what links two things. A hyphen.|
TRAITÉ|A written agreement between states, like the Treaty of Versailles in 1919. Also: a scholarly work on a subject.|
TRAMONTANE|A cold, dry north-west wind that blows over Languedoc and Roussillon.|
TRAMWAY|An electric city train that runs on rails in the streets of a town. Also called "tram".|
TRANQUILLE|Calm, peaceful, not agitated. Also: without worry, without danger. Quiet.|
TRANSISTOR|A tiny electronic part that boosts or switches a current. A processor has billions of them.|
TRAPÈZE|A four-sided shape with two parallel sides. Also: a circus bar hung on ropes.|
TRAVAIL|An activity by which you earn a living or complete a task. In physics: energy supplied by a force. Work.|
TRAVERSIN|A long round cushion placed across the bed, under the pillow, to hold the head.|
TRÉBUCHET|A medieval siege machine with a counterweight that threw heavy objects. Another meaning: a bird trap, or a small scale.|
TRÈFLE|A small plant with three leaflets. The four-leaf clover brings luck. A clover.|
TREMBLE|A poplar whose leaves shake at the slightest breath of wind, hence its name.|
TRÉSOR|A set of precious objects (gold, jewels) hidden or piled up. In pirate stories, it is buried and marked with a cross on a map. Also: something of great value. A treasure.|
TRIANGLE|A flat shape with three sides and three angles. Also: a metal musical instrument you strike. A triangle.|
TRIBORD|The right side of a ship when you look forward. The left side is port (bâbord).|
TRIBUNAL|A place or institution where legal cases are judged: civil, criminal, commercial. A court.|
TRIBUT|Money paid by a defeated or ruled people to a winner. Figuratively: a price to pay.|
TRICÉRATOPS|A plant-eating dinosaur with three horns on its head and a bony frill.|
TRIGLYPHE|On the frieze of a Doric Greek temple, a block marked with three upright grooves.|
TRISTESSE|A feeling of sorrow, of low spirits. The opposite of joy. Sadness.|
TRITON|A small amphibian with a tail, close to the salamander, living in water and on land. In myth, a sea god, half man and half fish.|
TRIUMVIRAT|A government of three men. In Rome, the first one was Caesar, Pompey and Crassus.|
TRIVIAL|Vulgar, very ordinary. In mathematics, the word means "obvious".|
TROIE|An ancient city in Asia Minor, besieged for ten years by the Greeks, who took it with the trick of the wooden horse (the Iliad legend). Troy.|
TROMBONE|A brass instrument with a slide that you pull out to change notes. Also: a small office paper clip.|
TROMPETTE|A brass wind instrument with valves and a bright sound, used in orchestras and jazz. A trumpet.|
TROPHÉE|An object given to the winner of a competition (cup, medal). Originally, loot taken from the enemy. A trophy.|
TROPIQUE|Each of the two imaginary lines (Cancer in the north, Capricorn in the south) that mark the hot zone of the Earth.|
TROTTINETTE|A means of transport on two small wheels, with a board and handlebars, pushed with one foot. There are electric ones. A scooter (kick scooter).|
TROTTOIR|A raised side strip of a street, for pedestrians. A pavement.|
TROUBADOUR|A poet and musician of southern France in the Middle Ages, who sang of courtly love in the language of Oc.|
TROYES|A town in the Aube, old capital of Champagne, known for its half-timbered houses and its knitwear.|
TRUFFE|A mushroom that grows underground, much sought after and very expensive, with a strong smell. Also: a chocolate sweet. A truffle.|
TRUITE|A fish of fresh, fast water, with spotted sides, liked for its fine flesh. A trout.|
TSUNAMI|A giant wave caused by an earthquake or an eruption under the sea, which can wreck coasts. A Japanese word, "harbour wave".|
TULIPE|A spring flower shaped like a cup, which grows from a bulb. The Netherlands grows millions.|
TUNDRA|A frozen plain in high latitudes, where only moss and lichen grow. Also written "toundra" in French.|
TUNIS|The capital of Tunisia, near the ruins of Carthage.|
TUNISIE|A North African country on the Mediterranean, home to the ruins of Carthage. Its capital is Tunis.|
TUNNEL|A passage dug under a mountain, a river or a city for roads and trains. The Channel Tunnel links France and England.|
TURBINE|A wheel with blades driven by a fluid (water, steam, gas) to make movement or electricity, in a dam or a plane.|
TURBOT|A large flat fish liked for its fine flesh and its diamond shape.|
TURIN|A city in northern Italy, in Piedmont, home of the Fiat brand and famous for its holy shroud.|
TURPITUDE|A shameful act or behaviour, morally low.|
TURQUIE|A country across Europe and Asia, whose biggest city is Istanbul. Its capital is Ankara.|
TURQUOISE|An opaque gemstone of a typical blue-green colour, used in jewellery. Also the name of this colour.|
TUYAU|A rigid or flexible tube through which a liquid or gas flows. Slang: a good tip. A pipe.|
TWAIN|Mark Twain (1835-1910), American writer, author of The Adventures of Tom Sawyer and Huckleberry Finn.|
TYMPAN|A triangular or round surface above a church door, often carved. Another meaning: the eardrum.|
TYPHON|The name of a tropical storm in the western Pacific, like a hurricane in the Atlantic.|
TYRAN|A ruler who takes or keeps power by force, without respecting the law. Figuratively: a bossy and cruel person.|
UBIQUITÉ|The ability to be in several places at the same time. We say "the gift of ubiquity".|
UFFIZI|An art gallery in Florence, one of the biggest museums in the world, full of Renaissance masterpieces, like Botticelli's Birth of Venus.|
UKRAINE|A large country in eastern Europe, west of Russia, whose capital is Kyiv.|
UKULÉLÉ|A small four-string guitar, from Hawaii.|
ULYSSE|The king of Ithaca, the clever hero of Homer's Odyssey. It takes him ten years to get home from the Trojan War.|
UNIVERS|Everything that exists: matter, energy, space and time. According to science, it began with the Big Bang about 13.8 billion years ago.|
URANIUM|A heavy, radioactive metal used as fuel in nuclear power plants. The name comes from the planet Uranus.|
URANUS|The seventh planet of the solar system, blue-green, spinning on its side. In myth, the god of the sky.|
URGENCES|The hospital department that takes in serious cases and accidents day and night. The emergency room.|
URUGUAY|A small country in South America, between Brazil and Argentina. Its capital is Montevideo.|
UTOPIE|An imaginary ideal society, perfect but impossible. The word comes from Thomas More's book "Utopia" (1516).|
VA-ET-VIENT|A movement repeated one way and then the other. Also: a switch that lets you turn a light on and off from two places.|
VACANCES|A period of leave to rest, away from school or work. Holidays.|
VACCIN|A product injected to prepare the body to fight a disease, without making it ill. Invented by Pasteur for rabies. A vaccine.|
VACHE|The female of the bull, a large farm animal that gives milk and meat. Its young is the calf. A cow.|
VAGUE|A rolling movement of the water surface, pushed by wind. Figuratively: a large arrival (a heatwave). A wave.|
VAISSELLE|All the plates, glasses, cups and cutlery used to eat. "Faire la vaisselle" means to wash them. Dishes.|
VALEUR|What makes a thing useful, precious or admired. Also: the price of an object, or a moral quality (values). Value.|
VALISE|A big rectangular bag with a handle, where you pack your clothes for a trip. A suitcase.|
VALLÉE|A long area between two slopes, cut by a river or a glacier. A valley.|
VALSE|A whirling dance in three beats, born in Germany and Vienna. Also, figuratively: a quick turnover (la valse des étiquettes). A waltz.|
VAMPIRE|A living dead from legends that feeds on the blood of the living. Bram Stoker's Dracula is the most famous. Also: a blood-sucking bat.|
VANDOISE|A silver river fish living in fast water, close to the roach.|
VANILLE|A soft flavour from the pod of a tropical orchid, used in pastry and ice cream. Vanilla.|
VANITÉ|A kind of 17th-century still life about death and passing time: a skull, a candle, an hourglass. Also: pride.|
VANNE|A big tap that controls the flow of a liquid in a canal or pipe. Also: a mocking remark, a joke.|
VAPEUR|Water in gas form, which forms when it boils. The steam engine launched the industrial revolution. Steam.|
VARIABLE|A quantity that can take different values, in an equation or a program. Also: changing, like variable weather.|
VARSOVIE|The capital of Poland, on the Vistula, rebuilt after the Second World War. Warsaw.|
VASSAL|A free man tied to a lord by an oath of loyalty, in return for land (a fief) and protection.|
VAUTOUR|A large bird of prey that eats dead animals, which glides high. It has a bare head. A vulture.|
VECTEUR|An arrow that shows a quantity with a direction and a length, like a force or a speed. Also: what carries a disease.|
VEDETTE|An artist or personality very well known to the public, a star. Also: a small fast boat.|
VÉLO|A two-wheeled vehicle you move by pedalling. Short for "vélocipède". A bike.|
VÉNÉZUELA|A South American country in the north of the continent, with Angel Falls, the highest in the world. Its capital is Caracas.|
VENISE|A city in Italy built on a lagoon, with canals instead of streets, gondolas and a carnival. It was long ruled by a doge. Venice.|
VENT|Moving air that you feel on your skin. It can be soft (a breeze) or violent (a storm). Wind.|
VENTILATEUR|A device with spinning blades that stirs the air to cool or air a room. A fan.|
VÉNUS|The second planet from the Sun, the hottest (about 460 °C), very bright in the sky. Roman goddess of love. Venus.|
VER DE TERRE|A legless animal with a long, soft body, living in the soil and airing it by digging tunnels. A synonym: lombric. An earthworm.|
VÉRACITÉ|The quality of someone who always tells the truth, or how well a story matches reality.|
VÉRANDA|A glass room built against a house, to enjoy the light.|
VERBIAGE|A flow of words that say little.|
VERDICT|The answer of the jury or judge on the guilt of the accused. Figuratively: a final judgement.|
VERDUN|A city in Lorraine, the scene of the longest battle of the First World War (February-December 1916), with about 300,000 deaths.|
VERGLAS|A thin layer of ice that forms on the ground when rain freezes on contact, making roads dangerous. Black ice.|
VÉRITÉ|What is true, matching reality. The opposite of a lie. Truth.|
VERLAINE|Paul Verlaine (1844-1896), French poet, author of Poèmes saturniens and musical texts like "Chanson d'automne". Rimbaud's partner.|
VERMEER|A Dutch painter of the 17th century, who lived in Delft. He painted indoor scenes full of soft light, like The Milkmaid or Girl with a Pearl Earring.|
VERNE|Jules Verne (1828-1905), French writer, a pioneer of science fiction: Twenty Thousand Leagues Under the Sea, Around the World in 80 Days.|
VERNISSAGE|An opening evening for an art show, where guests are invited before it opens to the public.|
VERRE DE VIN|The amount of wine served in a glass, often 12 cl. "Ballon" is a round wine glass. A glass of wine.|
VERRE|A clear, fragile material made by heating sand. Also: a container for drinking. Glass.|
VERROU|A fastening made of a metal rod that slides into a catch to lock a door. A bolt.|
VERSAILLES|The castle of the Sun King, Louis XIV, at the gates of Paris, a symbol of the monarchy. The Hall of Mirrors and the gardens are famous.|
VERT|The colour of grass and leaves. Also: ecological, or unripe. Green.|
VERTÈBRE|Each of the small bones stacked to form the spine and protect the spinal cord.|
VERTU|A steady habit of doing good: courage, justice, prudence. Also: a special power of a thing (the virtues of a plant). Virtue.|
VESTE|A garment with sleeves that opens at the front, worn over a shirt or jumper. Also: a failure (prendre une veste). A jacket.|
VESTIAIRE|A place where you leave your coat or things (theatre, pool, stadium). A cloakroom.|
VESTIBULE|The entrance room of a building, before the other rooms. A hall.|
VÉSUVE|A volcano in Italy, near Naples. Its eruption in 79 buried Pompeii and Herculaneum under ash. Vesuvius.|
VÊTEMENT|A garment worn to cover and protect the body: trousers, shirt, coat. A piece of clothing.|
VICHY|A spa town in the Allier, known for its mineral water. Pétain's government sat there from 1940 to 1944 (the Vichy regime).|
VICTOIRE|Winning a fight, a competition or a war. Opposite: defeat. Victory.|
VIDE-GRENIER|An outdoor sale by private people, where they sell things they want to get rid of. Close to a flea market.|
VIDE-POCHE|A small tray or dish for keys and small things.|
VIE|All the phenomena that mark a living thing. In a video game, a chance to continue after a defeat. Life.|
VIENNE|The capital of Austria, a city of music (Mozart, Strauss), waltz and cafés. Also: a town in Isère, and a French river. Vienna.|
VIETNAM|A country in Southeast Asia, very long and thin, on the South China Sea. Capital: Hanoi. It had a long war from 1955 to 1975.|
VIEUX GARÇON|A man who stayed single, who never married and has the habits of a loner.|
VIGILANCE|Steady attention that lets you watch and not be caught by surprise. Vigilance.|
VIGNE|A climbing shrub that makes grapes. Vines form vineyards, where wine comes from.|
VIGNERON|A person who grows vines and makes wine. A winegrower.|
VIGNY|Alfred de Vigny (1797-1863), French romantic writer. He wrote poems like La Mort du loup and the play Chatterton.|
VIKING|A Scandinavian sailor and warrior who, from the 8th to the 11th century, raided and then settled part of Europe, with his longships.|
VILLAGE|A small rural settlement, smaller than a town, with a few hundred or thousand people.|
VILLE|A big settlement of people, larger than a village, with streets, shops and services. A town, a city.|
VILNIUS|The capital of Lithuania, known for its baroque old town.|
VIN|An alcoholic drink made by fermenting grape juice. France is known for its wines (Bordeaux, Burgundy, Champagne). Wine.|
VINAIGRE|A sour liquid made by fermenting wine (or another liquid), used to season and preserve. Vinegar.|
VINAIGRETTE|A cold sauce of oil, vinegar, salt and mustard, to dress raw vegetables and salads.|
VIOLET|A colour between blue and red, like an aubergine or a violet. Purple.|
VIOLETTE|A small scented wild flower of mauve colour, which announces spring. Also: a colour. A violet.|
VIOLON|A four-string instrument played with a bow, with a high, singing sound. The leader of the orchestra. A violin.|
VIOLONCELLE|A large bowed string instrument of the violin family, held between the knees. A cello.|
VIPÈRE|A poisonous snake of Europe, with a triangular head and a vertical pupil. Its bite is dangerous but rarely deadly. A viper.|
VIRGILE|A Latin poet of the 1st century BC, author of the Aeneid, the great national poem of Rome.|
VIRTUEL|Not existing in the real world but only in a simulation or on a screen, like a video game world.|
VIRUS|A tiny infectious agent that can only multiply inside a living cell. In computing: a harmful program.|
VIS-À-VIS|Two people or things placed face to face. Also: a building across the way ("sans vis-à-vis" means with no one opposite), or an attitude toward someone.|
VIS|A small metal rod with a spiral thread, driven in by turning it with a screwdriver. A screw.|
VISCOSITÉ|How much a liquid resists flowing. Honey is more viscous than water.|
VITAMINE|A substance found in small amounts in food and needed for health. Vitamin C is found in citrus fruit. A vitamin.|
VITESSE|The distance covered per unit of time: for example 50 kilometres an hour. Also: quickness. Speed.|
VITRAIL|A picture made of pieces of coloured glass joined with lead, that decorates church windows. Stained glass.|
VITRINE|The glass front of a shop where products are shown. Also: a cabinet with glass doors. A shop window.|
VOIE LACTÉE|The galaxy that holds the Sun and the Earth, visible as a white band in the night sky. Its name means "milky way". The Milky Way.|
VOILIER|A boat that moves thanks to its sails, that is, thanks to the wind. A sailing boat.|
VOITURE|A four-wheeled motor vehicle to carry a few people. Also: a train carriage. A car.|
VOIX|Sounds made by the throat to speak or sing. Also: an opinion expressed by a vote. A voice.|
VOLANT|The wheel you turn to steer a car. Also: the small feathered ball in badminton, or a gathered strip of cloth. A steering wheel, a shuttlecock.|
VOLCAN|A mountain through which magma comes out: lava, ash and gas. It can be active, asleep or extinct.|
VOLET|A wooden, plastic or metal panel you close in front of a window. Also: each part of a plan or set. A shutter.|
VOLGA|The longest river in Europe. It crosses Russia and flows into the Caspian Sea.|
VOLLEY|Short for volleyball: a sport where two teams hit a ball over a net without letting it touch the ground.|
VOLT|The unit of electric voltage, symbol V. The mains in France is 230 volts. Named in honour of Volta.|
VOLTAIRE|A philosopher of the Enlightenment (1694-1778), author of Candide, a defender of tolerance and free speech.|
VOLTE-FACE|A complete change of attitude, opinion or direction. Literally, a U-turn.|
VOLUME|The space taken up by a body, in litres or cubic metres. Also: loudness, or one book of a series.|
VOLUPTÉ|Intense pleasure of the senses, or of the mind.|
VOSGES|A mountain range in eastern France, with rounded tops covered in fir forests. A département of Lorraine.|
VOTE|Expressing a choice in an election or a decision, with a ballot paper or by raising hands. A vote.|
VOÛTE|An arched ceiling, of stone or brick, that covers a space. Figuratively: "la voûte céleste", the sky. A vault.|
VOYAGE|A move from one place to another, often far from home. "Travel broadens the mind". A trip.|
VOYELLE|A letter or sound said without blocking the air: a, e, i, o, u, y. A vowel.|
WATERLOO|A village in Belgium where Napoleon was finally beaten on 18 June 1815. "A Waterloo" means a crushing defeat.|
WATT|The unit of power, symbol W. A 60-watt bulb uses 60 joules of energy per second. Named in honour of James Watt.|
WEEK-END|The end of the week: Saturday and Sunday, rest days for many. An English word meaning "end of the week". A weekend.|
WOMBAT|A small, stocky Australian marsupial that digs burrows. Its droppings are cube-shaped.|
XYLOPHONE|A percussion instrument made of wooden bars of different lengths, which you hit with mallets.|
YANGTSÉ|The longest river in Asia (about 6,300 km). It crosses China and is also called the Blue River. The Three Gorges Dam is on it.|
YAOURT|Thick, slightly sour fermented milk, plain or with fruit, eaten with a spoon. Also written "yogourt". Yoghurt.|
YOGA|A discipline from India that combines postures, breathing and meditation for body and mind.|
YONNE|A river in Burgundy, a tributary of the Seine, which flows through Auxerre.|
YUCCA|A house or garden plant with long, pointed, sword-shaped leaves.|
ZAGREB|The capital of Croatia.|
ZAMBÈZE|A great river of southern Africa, famous for Victoria Falls between Zambia and Zimbabwe.|
ZÈBRE|An African animal of the horse family, with black and white stripes. Each zebra has its own stripes.|
ZÈLE|Eagerness to serve a cause or do your work. "Faire du zèle" means to overdo it.|
ZÉNITH|The point in the sky straight above the observer's head. Figuratively: the top, the peak.|
ZEUS|The king of the gods in Greek myth, master of the sky and lightning, who lives on Mount Olympus. The Romans call him Jupiter.|
ZIMBABWE|A country in southern Africa, with Victoria Falls shared with Zambia. Its capital is Harare.|
ZINC|A bluish metal that protects steel from rust (galvanising). Also: a Paris roof, and a café counter.|
ZINNIA|A garden plant from America, with round, brightly coloured flowers that bloom all summer.|
ZIRCON|A zirconium silicate mineral used in jewellery. Its crystals are among the oldest on Earth.|
ZOLA|Émile Zola (1840-1902), French writer, author of Germinal and the Rougon-Macquart. He defended Dreyfus with "J'accuse...!".|
ZOOLOGIE|The science that studies animals, their body, their behaviour and their classification.|
ZURICH|The biggest city in Switzerland, a financial centre, on a lake.|`;
  /* </explain-en> */

  // Bouton « Comprendre » : actif à partir de cette date (jour de Paris, minuit compris).
  // Avant, rien ne change par rapport à la 1.1.0. Pour décaler la mise en service, modifier cette ligne.
  const LEARN_FROM = '2026-12-26';
  const learnActive = (today) => today >= LEARN_FROM;

  // Tables mot -> { text, ex } (français) et mot -> { en, exEn } (anglais B1), remplies au premier appel.
  // Ne servent qu'à l'affichage : le dictionnaire et la génération des grilles n'y touchent pas.
  let explainMap = null;
  let explainEn = null;
  const readTable = (raw) => {
    const map = new Map();
    for (const line of raw.split('\n')) {
      const [mot, text, ex] = line.split('|');
      if (mot && text) map.set(mot, { text, ex: ex || '' });
    }
    return map;
  };
  function explainOf(e) {
    if (!explainMap) explainMap = readTable(EXPLAIN_RAW);
    return explainMap.get(e.lex) || null;
  }
  function explainEnOf(e) {
    if (!explainEn) explainEn = readTable(EXPLAIN_EN_RAW);
    return explainEn.get(e.lex) || null;
  }
  // Coupe un texte après sa première phrase (celle qu'on met en avant). Évite de couper sur « av. J.-C. », « env. »,
  // ou à l'intérieur d'une parenthèse.
  const NO_SPLIT = /(?:^|\s)(?:av|apr|env|vs|etc|St|Ste|M|Mme|Dr|J|C|n|XIV|XV)\.$/;
  function splitLead(text) {
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if ('.!?'.includes(c) && depth === 0 && i >= 20 && /\s/.test(text[i + 1] || ' ')) {
        if (c === '.' && NO_SPLIT.test(text.slice(0, i + 1))) continue;
        const rest = text.slice(i + 1).trim();
        return { lead: text.slice(0, i + 1), more: rest };
      }
    }
    return { lead: text, more: '' };
  }
  // Liens de recherche vers des dictionnaires. Le script ne charge rien : ça s'ouvre seulement au clic.
  function learnLinks(e) {
    const q = encodeURIComponent(e.lex.toLocaleLowerCase('fr'));
    return [
      { label: 'Wiktionnaire', url: `https://fr.wiktionary.org/w/index.php?search=${q}` },
      { label: 'CNRTL (dictionnaires)', url: `https://www.cnrtl.fr/definition/${q}` },
      { label: 'Wikipédia', url: `https://fr.wikipedia.org/w/index.php?search=${q}` },
    ];
  }

  // Mots (≥ 3 lettres, avec et sans pluriel) contenus dans un indice, pour éviter qu'une grille
  // contienne deux mots dont l'un figure dans l'indice de l'autre.
  const clueTokens = (clue) => new Set(clue.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .split(/[^A-Z]+/).filter((t) => t.length >= 3).flatMap((t) => [t, t.replace(/[SX]$/, '')]));
  const clash = (a, b) => a.tokens.has(b.key) || b.tokens.has(a.key);
  // Chaque entrée : w = solution avec ses accents d'origine (NFC, majuscules) ; key = même mot sans accents
  // (utilisé pour les anciennes grilles, le tri, les familles et la détection d'indices qui se dévoilent).
  // Une entrée « lexicale » peut contenir des séparateurs (ARC-EN-CIEL, POMME DE TERRE, AUJOURD'HUI) :
  //   lex  = forme d'origine, affichée au joueur ;
  //   w    = lettres seules, avec accents (c'est ce qui occupe les cases : ARC-EN-CIEL = 9 cases) ;
  //   key  = lettres seules sans accents (croisements, tri, détection des indices qui se dévoilent) ;
  //   seps = position des séparateurs : { at: nombre de lettres avant, ch: le séparateur }.
  const SEP_RE = /[ '’-]/;
  const WORD_RE = /^[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ]+(?:[ '’-][A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ]+)*$/;
  function makeEntry(w0, clue, f) {
    const lex = (w0 || '').normalize('NFC');
    if (!WORD_RE.test(lex)) return null;
    const seps = [];
    let w = '';
    for (const c of lex) {
      if (SEP_RE.test(c)) seps.push({ at: [...w].length, ch: c === '’' ? "'" : c }); else w += c;
    }
    const key = fold(w);
    if (!/^[A-Z]{2,}$/.test(key) || !clue) return null;
    return { w, key, lex, seps, clue, tokens: clueTokens(clue), force: Number(f) || 0 };
  }
  const parseDict = (raw) => raw.split(';').map((x) => { const [w0, clue, f] = x.split('|'); return makeEntry(w0, clue, f); }).filter(Boolean);
  // Forme affichée à côté de l'indice : (9) pour un mot simple, (3-2-5), (5 2 5) ou (7'3) pour un mot composé.
  function shapeOf(e) {
    if (!e.seps || !e.seps.length) return String(e.w.length);
    let out = '', run = 0;
    for (const c of e.lex) {
      if (SEP_RE.test(c)) { out += run + (c === '’' ? "'" : c); run = 0; } else run++;
    }
    return out + run;
  }
  // Force de chaque mot de l'ancien dictionnaire (les nouveaux mots portent leur force : MOT|indice|force).
  const FORCE_LEGACY_RAW = '1=CHAT CHIEN LUNE SOLEIL MER LAC PLAGE PLUIE NEIGE VENT ARBRE FLEUR ROSE POMME POIRE CITRON ORANGE TABLE CHAISE PORTE MAISON TOIT MUR LIVRE STYLO ECOLE JOUR NUIT MATIN SOIR HIVER ETE ROUTE TRAIN AVION VELO BATEAU VILLE RUE AMI FAMILLE ENFANT FRERE SOEUR JEU RIRE JOIE PEUR MAIN PIED TETE OEIL NEZ BOUCHE COEUR BLEU ROUGE VERT BLANC NOIR GRIS;2=RIVE VAGUE ORAGE NUAGE FORET TIGE RACINE FEUILLE FRUIT PECHE PRUNE RAISIN CERISE MELON FENETRE SALON CUISINE PAGE CRAYON PAPIER LETTRE MOT PHRASE TEXTE CLASSE ELEVE PROF COURS EXAMEN NOTE MATHS NOMBRE CHIFFRE CARRE CERCLE ANGLE LIGNE POINT FORME TEMPS HEURE MINUTE SEMAINE MOIS ANNEE PRINTEMPS AUTOMNE VILLAGE PLACE PONT AMIE PARENT JOUEUR SCORE REGLE ENIGME INDICE REPONSE SECRET IDEE SAVOIR CALME PAIX FORCE VITESSE ENERGIE MUSIQUE CHANT DANSE IMAGE PHOTO FILM SCENE ECRAN RADIO VOIX SON BRUIT SANG FER BOIS PIERRE VERRE;4=LOGIQUE MEMOIRE ESPRIT RAISON';
  const forceLegacy = new Map();
  FORCE_LEGACY_RAW.split(';').forEach((g) => { const [f, ws] = g.split('='); ws.split(' ').forEach((w) => forceLegacy.set(w, Number(f))); });
  const dictionaryLegacy = parseDict(LEGACY_RAW).filter((e) => e.w.length >= 3);
  dictionaryLegacy.forEach((e) => { e.force = forceLegacy.get(e.key) || 2; });
  const dictionaryNew = (() => {
    const seen = new Set();
    return [...dictionaryLegacy, ...parseDict(EXTRA_RAW)].filter((e) => !seen.has(e.key) && seen.add(e.key));
  })();
  const dictionary = dictionaryNew; // alias historique
  // Dès cette date, grilles du dictionnaire étendu. Avant : ancien dictionnaire, grilles inchangées.
  const NEW_FROM = '2026-10-26';
  // Dès cette date : accents significatifs (grille, saisie et validation). Avant : ancien comportement, grilles inchangées.
  // (NEW_FROM = ACCENT_FROM : le mode intermédiaire « sans accents » n'est plus utilisé, il reste disponible si les dates diffèrent.)
  const ACCENT_FROM = '2026-10-26';
  const KEY_PREFIX = { legacy: 'v03', ascii: 'v04', accent: 'v05', v2: 'v06' }; // clé de stockage de la progression, par mode de grille

  // ── Dictionnaire v2 et rotation par blocs ──
  // Chaque « génération » fige un dictionnaire ET un algorithme à partir d'une date. Une mise à jour future ajoute une
  // ligne à GENERATIONS (nouvelle date, nouvelle version) sans toucher aux précédentes : les grilles déjà publiées ne bougent pas.
  // IMPORTANT : `from` doit toujours être postérieure au jour où le script correspondant est mis en ligne.
  const dictionaryV2 = (() => {
    const seen = new Set(dictionaryNew.map((e) => e.key));
    const added = Object.values(V2_THEMES).join('\n').split('\n').map((l) => { const [w0, clue, f] = l.split('|'); return makeEntry(w0, clue, f); })
      .filter((e) => e && e.w.length >= 3 && e.force >= 1 && e.force <= 6 && !seen.has(e.key) && seen.add(e.key));
    return [...dictionaryNew, ...added];
  })();
  const GENERATIONS = [
    // blockLen : jours par bloc ; window : taille d'une tranche (mots en jeu pour un bloc) ; gap : part du cycle pendant laquelle un mot ne revient pas ;
    // carry : poids de « je n'ai probablement pas servi la dernière fois » dans la priorité ; bias/fit : poids de la priorité et de la facilité de croisement
    { from: '2026-11-16', ver: 'd2', algo: 'g2', dict: dictionaryV2, blockLen: 3, window: 190, lenShare: [0.3, 0.35, 0.35], tierShare: [0.33, 0.37, 0.3], gap: 0.7, carry: 0.6, freshW: 8, lenW: 3, bias: 0.7, fit: 0.5, minWords: 12, attempts: 12, pick: 3, passes: 3 },
  ];
  const generationOf = (d) => { let g = null; for (const x of GENERATIONS) if (d >= x.from) g = x; return g; };
  const modeOf = (d) => (d < NEW_FROM ? 'legacy' : generationOf(d) ? 'v2' : d < ACCENT_FROM ? 'ascii' : 'accent');
  // Chaque mot appartient à 1 « famille » ; une seule famille sert chaque jour (rotation) :
  // un mot ne peut donc jamais revenir avant BUCKETS jours.
  const BUCKETS = 4;
  const bucketOf = (key) => hash('b:' + key) % BUCKETS;

  function hash(s) {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  }

  function random(seed) { // mulberry32
    return () => {
      seed += 0x6D2B79F5;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Date du jour à Paris, "AAAA-MM-JJ". formatToParts évite de dépendre du format d'une locale.
  function parisDate(now = new Date()) {
    try {
      const parts = new Intl.DateTimeFormat('fr-FR', {
        timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(now);
      const get = (t) => parts.find((p) => p.type === t).value;
      return `${get('year')}-${get('month')}-${get('day')}`;
    } catch {
      return now.toISOString().slice(0, 10);
    }
  }

  const utcDay = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const prevDay = (d) => new Date(utcDay(d) - 864e5).toISOString().slice(0, 10);
  const nextDay = (d) => new Date(utcDay(d) + 864e5).toISOString().slice(0, 10);
  const weekday = (d) => new Date(utcDay(d)).getUTCDay();
  const dayNumber = (d) => Math.round((utcDay(d) - utcDay(EPOCH)) / 864e5) + 1;

  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  // Lettres les plus courantes en français : un mot qui en contient beaucoup se croise plus facilement.
  const FREQ_LETTERS = 'ESAINRTOLUDCMPGBVHFQYXJKWZ';
  const fitness = (e) => {
    const r = [...e.key].reduce((a, c) => a + (26 - FREQ_LETTERS.indexOf(c)), 0) / e.key.length / 26; // 0..1
    return r - Math.abs(e.key.length - 6) * 0.08; // longueurs moyennes préférées : elles laissent de la place aux autres
  };
  function generate(s, n, dict, mix, strict, opts) {
    const rnd = random(s);
    const b = Array.from({ length: n }, () => Array(n).fill(''));
    const entries = [];
    let pool = dict.filter((e) => e.w.length <= n);
    if (!(opts && opts.prio)) pool.sort((a, c) => hash(a.key + s) - hash(c.key + s));
    if (opts && opts.prio) {
      // Rotation v2 : les mots en tête du paquet passent devant, mais avec assez de hasard pour que les croisements aient le choix.
      const noise = (e) => hash(e.key + ':' + s) / 4294967296;
      const score = (e) => opts.prio.get(e.key) * opts.bias + noise(e) * (1 - opts.bias) - (opts.fit || 0) * fitness(e);
      pool.sort((a, c) => score(a) - score(c));
      // Alternance des six forces (et pas seulement des trois paliers) : chaque niveau a sa chance d'être posé.
      const lists = [[], [], [], [], [], [], []];
      pool.forEach((e) => lists[e.force].push(e));
      pool = [];
      for (let i = 0; lists.some((l) => i < l.length); i++) for (const f of [3, 5, 1, 4, 6, 2]) if (i < lists[f].length) pool.push(lists[f][i]);
    } else if (mix) { // alternance des trois paliers pour que chacun ait sa chance d'être placé
      const tiers = [[], [], []];
      pool.forEach((e) => tiers[tierOf(e)].push(e));
      pool = [];
      for (let i = 0; tiers.some((t) => i < t.length); i++) for (const k of [1, 0, 2]) if (i < tiers[k].length) pool.push(tiers[k][i]);
    }

    function fit(w, y, x, d) {
      const dy = d === 'V' ? 1 : 0, dx = 1 - dy;
      if (y < 0 || x < 0 || y + dy * (w.length - 1) >= n || x + dx * (w.length - 1) >= n) return -1;
      if (y - dy >= 0 && x - dx >= 0 && b[y - dy][x - dx]) return -1;
      if (y + dy * w.length < n && x + dx * w.length < n && b[y + dy * w.length][x + dx * w.length]) return -1;
      let cross = 0;
      for (let i = 0; i < w.length; i++) {
        const Y = y + dy * i, X = x + dx * i;
        if (b[Y][X]) {
          if (b[Y][X] !== w[i]) return -1;
          cross++;
        } else if (d === 'H'
          ? ((Y > 0 && b[Y - 1][X]) || (Y < n - 1 && b[Y + 1][X]))
          : ((X > 0 && b[Y][X - 1]) || (X < n - 1 && b[Y][X + 1]))) {
          return -1;
        }
      }
      return cross;
    }

    // Lettres posées dans la grille : avec accents (mode strict) ou sans (anciennes grilles).
    const letters = (e) => (strict ? e.w : e.key);
    function put(e, y, x, d) {
      const w = letters(e);
      for (let i = 0; i < w.length; i++) b[y + (d === 'V' ? i : 0)][x + (d === 'H' ? i : 0)] = w[i];
      entries.push({ ...e, w, y, x, d });
    }

    const first = pool.find((e) => e.key.length >= 4);
    if (!first) return null;
    put(first, Math.floor(n / 2), Math.floor((n - first.key.length) / 2), 'H');

    for (let pass = 0; pass < (opts && opts.passes || 3); pass++) {
      let added = 0;
      // v2 : à partir de la 2e passe, les mots courts passent d'abord : ils comblent les trous que les longs laissent.
      const order = opts && opts.passes && pass > 0 ? [...pool].sort((a, c) => a.w.length - c.w.length) : pool;
      for (const e of order) {
        if (entries.some((p) => p.key === e.key || clash(p, e))) continue;
        let best = null;
        for (const d of ['H', 'V']) {
          for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) {
              const cross = fit(letters(e), y, x, d);
              if (cross < 1) continue;
              const score = cross * 100 - Math.abs(y - n / 2) - Math.abs(x - n / 2) + rnd() * 4;
              if (!best || score > best.score) best = { y, x, d, score };
            }
          }
        }
        if (best) { put(e, best.y, best.x, best.d); added++; }
      }
      if (opts && opts.passes && !added) break;
    }

    // Contrôle d'intégrité : toute suite de 2+ lettres doit être un mot voulu (pas de mot accidentel).
    const runs = [];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!b[y][x]) continue;
        if (x === 0 || !b[y][x - 1]) {
          let w = '';
          for (let X = x; X < n && b[y][X]; X++) w += b[y][X];
          if (w.length > 1) runs.push(`H:${y}:${x}:${w}`);
        }
        if (y === 0 || !b[y - 1][x]) {
          let w = '';
          for (let Y = y; Y < n && b[Y][x]; Y++) w += b[Y][x];
          if (w.length > 1) runs.push(`V:${y}:${x}:${w}`);
        }
      }
    }
    const expected = entries.map((e) => `${e.d}:${e.y}:${e.x}:${e.w}`);
    if (runs.length !== expected.length || runs.some((k) => !expected.includes(k))
      || !entries.some((e) => e.d === 'V')) return null;

    let num = 0;
    const numbers = Array.from({ length: n }, () => Array(n).fill(0));
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (entries.some((e) => e.y === y && e.x === x)) numbers[y][x] = ++num;
      }
    }
    return {
      b,
      numbers,
      entries: entries.map((e) => {
        const cells = [...e.w].map((_, i) => (e.y + (e.d === 'V' ? i : 0)) * n + e.x + (e.d === 'H' ? i : 0));
        return { ...e, num: numbers[e.y][e.x], cells };
      }),
    };
  }

  // ── Rotation v2 : paquets de mots, blocs de jours, historique reproductible ──
  // Idée : pour chaque force, les mots de la génération sont rangés dans un paquet mélangé (déterministe). Un bloc de
  // `blockLen` jours reçoit une tranche de chaque paquet ; un cycle complet de paquets dure `cycle` blocs, donc un mot
  // n'est « en jeu » qu'une fois par cycle. D'un cycle au suivant, les mots de la fin du paquet ne peuvent pas revenir
  // dans sa première moitié (`gap`) : l'écart entre deux apparitions reste grand même à la frontière des cycles.
  // À l'intérieur d'un bloc on rejoue les jours dans l'ordre et on retire les mots déjà posés : l'historique est donc
  // réel, mais borné à `blockLen` jours — le calcul d'une grille ne coûte jamais plus de quelques générations,
  // et il ne dépend que de la date (jamais du joueur).
  const dayDiff = (a, b) => Math.round((utcDay(a) - utcDay(b)) / 864e5);
  const addDays = (d, k) => new Date(utcDay(d) + k * 864e5).toISOString().slice(0, 10);
  const deckMemo = new Map();
  // Les mots sont rangés en « strates » : 3 classes de longueur × 3 paliers de difficulté. Une grille 11×11 consomme
  // beaucoup plus de mots courts que de mots longs : sans cela, les mots courts reviendraient bien plus souvent que les autres.
  // Chaque strate a son propre paquet, sa propre taille de tranche et donc sa propre durée de cycle.
  const lenClass = (e) => (e.w.length <= 5 ? 0 : e.w.length <= 7 ? 1 : 2);
  const strata = (g) => {
    if (!g.strata) {
      const lists = Array.from({ length: 9 }, () => []);
      [...g.dict].sort((a, c) => (a.key < c.key ? -1 : 1)).forEach((e) => lists[lenClass(e) * 3 + tierOf(e)].push(e));
      // part de chaque strate dans une tranche : moyenne géométrique entre la demande d'une grille et la taille de la strate
      const raw = lists.map((l, i) => Math.sqrt(l.length * g.lenShare[Math.floor(i / 3)] * g.tierShare[i % 3]));
      const sum = raw.reduce((a, c) => a + c, 0);
      g.strata = lists.map((list, i) => {
        const m = Math.max(1, Math.round(g.window * raw[i] / sum));
        return { list, m, R: Math.max(1, Math.ceil(list.length / m)) };
      });
    }
    return g.strata;
  };
  function deckOf(g, si, cycle) {
    const id = `${g.ver}:${si}:${cycle}`;
    if (deckMemo.has(id)) return deckMemo.get(id);
    const prev = cycle > 0 ? deckOf(g, si, cycle - 1).pos : null;
    const ranked = strata(g)[si].list.map((e) => {
      let r = random(hash(`${g.ver}:${si}:${cycle}:${e.key}`))();
      if (prev) { const lo = Math.max(0, prev.get(e.key) - (1 - g.gap)); r = lo + r * (1 - lo); }
      return { e, r };
    }).sort((a, c) => a.r - c.r || (a.e.key < c.e.key ? -1 : 1));
    const list = ranked.map((x) => x.e);
    const deck = { list, pos: new Map(list.map((e, i) => [e.key, i / list.length])) };
    deckMemo.set(id, deck);
    return deck;
  }
  // Priorité d'un mot à l'intérieur de sa tranche (0 = on le pose en premier). Un mot resté en queue de tranche au cycle
  // précédent n'a presque sûrement pas servi : il passe en tête cette fois-ci, et inversement. Cela étale les usages
  // sans connaître l'historique réel (reproductible, donc identique pour tous les joueurs).
  const prioMemo = new Map();
  function prioOf(g, si, cycle) {
    const id = `${g.ver}:${si}:${cycle}`;
    if (prioMemo.has(id)) return prioMemo.get(id);
    const prev = cycle > 0 ? prioOf(g, si, cycle - 1) : null;
    const list = deckOf(g, si, cycle).list, { m, R } = strata(g)[si];
    const prio = new Map();
    for (let slot = 0; slot < R; slot++) {
      const part = list.slice(slot * m, (slot + 1) * m).map((e) => {
        const noise = random(hash(`p:${g.ver}:${si}:${cycle}:${e.key}`))();
        return { e, v: prev ? g.carry * (1 - prev.get(e.key)) + (1 - g.carry) * noise : noise };
      }).sort((x, y) => x.v - y.v || (x.e.key < y.e.key ? -1 : 1));
      part.forEach((x, i) => prio.set(x.e.key, i / part.length));
    }
    prioMemo.set(id, prio);
    return prio;
  }
  // Tranche de la strate `si` pour le bloc `b` (et, si on passe une Map, les priorités des mots de cette tranche).
  function windowOf(g, si, b, prio) {
    const { m, R } = strata(g)[si];
    const cycle = Math.floor(b / R), slot = b % R, pf = prioOf(g, si, cycle);
    const part = deckOf(g, si, cycle).list.slice(slot * m, (slot + 1) * m);
    if (prio) part.forEach((e) => prio.set(e.key, pf.get(e.key)));
    return part;
  }
  const blockMemo = new Map();
  function blockOf(g, b) {
    const id = `${g.ver}:${b}`;
    let blk = blockMemo.get(id);
    if (!blk) {
      const pool = [], prio = new Map();
      strata(g).forEach((_, si) => { for (const e of windowOf(g, si, b, prio)) pool.push(e); });
      blk = { b, pool, prio, used: new Set(), days: [] };
      blockMemo.set(id, blk);
      if (blockMemo.size > 24) blockMemo.delete(blockMemo.keys().next().value);
    }
    return blk;
  }

  // Cases partagées par deux mots (croisements) et fenêtres 3×3 entièrement vides : critères de qualité d'une grille.
  function gridStats(p) {
    const n = p.b.length;
    let letters = 0, empty = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (p.b[y][x]) letters++;
    for (let y = 0; y + 2 < n; y++) {
      for (let x = 0; x + 2 < n; x++) {
        let any = false;
        for (let dy = 0; dy < 3 && !any; dy++) for (let dx = 0; dx < 3; dx++) if (p.b[y + dy][x + dx]) { any = true; break; }
        if (!any) empty++;
      }
    }
    const cellsTotal = p.entries.reduce((c, e) => c + e.cells.length, 0);
    return { letters, shared: cellsTotal - letters, empty, density: letters / (n * n) };
  }
  function scoreGrid(p, prio, target, g) {
    const len = p.entries.length, st = gridStats(p);
    const counts = [0, 0, 0, 0, 0, 0, 0];
    p.entries.forEach((e) => counts[e.force]++);
    const spread = counts.slice(1).reduce((a, c) => a + Math.abs(c - len / 6), 0); // écart à une répartition égale des six forces
    const fresh = p.entries.reduce((a, e) => a + (1 - (prio.has(e.key) ? prio.get(e.key) : 1)), 0) / len; // mots de tête de paquet
    const avgLen = p.entries.reduce((a, e) => a + e.w.length, 0) / len;
    return Math.min(len, target + 4) * 10 + st.shared * 2.5 - st.empty * 2 - spread * 1.2 + fresh * g.freshW + avgLen * g.lenW;
  }

  function makeDay(g, blk, k) {
    const date = addDays(g.from, blk.b * g.blockLen + k);
    const n = SIZE_NEW, target = g.minWords;
    const seed = hash(`cdj06:${g.ver}:${g.algo}:${date}`);
    // Paliers de secours : 0 = tranche du bloc ; 1 = + tranches voisines ; 2 = tout le dictionnaire (rare).
    const recent = new Set(blk.b > 0 ? blockOf(g, blk.b - 1).pool.map((e) => e.key) : []); // tranche d'hier : à ne pas rouvrir
    // Premier secours : on emprunte la tranche qui sera en jeu à mi-cycle, c'est-à-dire le plus loin possible dans le temps.
    const far = () => strata(g).flatMap(({ R }, si) => windowOf(g, si, blk.b + Math.floor(R / 2))).filter((e) => !recent.has(e.key));
    const levels = [
      () => blk.pool,
      () => [...blk.pool, ...far()],
      () => g.dict.filter((e) => !recent.has(e.key)),
    ];
    let best = null, fallback = null, level = 0, tries = 0;
    for (let lv = 0; lv < levels.length && !best; lv++) {
      level = lv;
      const seen = new Set();
      const pool = levels[lv]().filter((e) => !blk.used.has(e.key) && !seen.has(e.key) && seen.add(e.key));
      if (pool.length < 30) continue;
      const prio = lv === 0 ? blk.prio : new Map(pool.map((e) => [e.key, blk.prio.has(e.key) ? blk.prio.get(e.key) : 1]));
      let valid = 0;
      const max = g.attempts * (lv === 0 ? 1 : 6);
      for (let a = 0; a < max; a++) {
        tries++;
        const p = generate((seed + Math.imul(lv * 997 + a + 1, 2654435761)) >>> 0, n, pool, true, true, { prio, bias: g.bias, fit: g.fit, passes: g.passes });
        if (!p) continue;
        if (mixOk(p.entries) && p.entries.length >= target) {
          const sc = scoreGrid(p, prio, MIN_WORDS[n], g);
          if (!best || sc > best.sc) best = { p, sc };
          if (++valid >= g.pick) break;
        } else if (mixOk(p.entries) && (!fallback || p.entries.length > fallback.entries.length)) fallback = p;
        else if (!fallback) fallback = p;
      }
    }
    const p = best ? best.p : fallback;
    if (!p) return null;
    p.entries.forEach((e) => blk.used.add(e.key));
    return { ...p, n, seed, date, legacy: false, strict: true, mode: 'v2', gen: `${g.ver}/${g.algo}`, level, tries };
  }

  function v2Puzzle(date) {
    const g = generationOf(date);
    if (!g) return null;
    const i = dayDiff(date, g.from);
    const b = Math.floor(i / g.blockLen), k = i - b * g.blockLen;
    const blk = blockOf(g, b);
    while (blk.days.length <= k) blk.days.push(makeDay(g, blk, blk.days.length));
    const p = blk.days[k];
    // copie : l'interface ne doit jamais pouvoir modifier la grille mémorisée
    return p && { ...p, b: p.b.map((r) => r.slice()), numbers: p.numbers.map((r) => r.slice()), entries: p.entries.map((e) => ({ ...e, cells: [...e.cells] })) };
  }

  // Grille du jour : déterministe (même date => même grille pour tout le monde).
  function buildPuzzle(date, forceMode) {
    const mode = forceMode || modeOf(date);
    if (mode === 'v2') return v2Puzzle(date);
    const legacy = mode === 'legacy', strict = mode === 'accent';
    const seed = hash((legacy ? 'cdj03:' : strict ? 'cdj05:' : 'cdj04:') + date);
    const n = legacy ? SIZE_BY_WEEKDAY[weekday(date)] : SIZE_NEW;
    const target = MIN_WORDS[n];
    const bucket = ((dayNumber(date) % BUCKETS) + BUCKETS) % BUCKETS;
    const dict = legacy ? dictionaryLegacy : dictionaryNew.filter((e) => bucketOf(e.key) === bucket);
    let puzzle = null, fallback = null;
    for (let i = 0; i < 150; i++) {
      const p = generate((seed + Math.imul(i + 1, 2654435761)) >>> 0, n, dict, !legacy, strict);
      if (!p) continue;
      if (legacy) { if (!puzzle || p.entries.length > puzzle.entries.length) puzzle = p; if (puzzle.entries.length >= target) break; continue; }
      if (mixOk(p.entries) && p.entries.length >= target) { puzzle = p; break; }
      if (mixOk(p.entries) && (!puzzle || p.entries.length > puzzle.entries.length)) puzzle = p;
      if (!fallback || p.entries.length > fallback.entries.length) fallback = p;
    }
    puzzle = puzzle || fallback;
    return puzzle && { ...puzzle, n, seed, date, legacy, strict, mode };
  }

  // Série en cours (jours consécutifs terminés, tolérante si aujourd'hui n'est pas encore joué) et meilleure série.
  function computeStreaks(history, today) {
    const days = Object.keys(history).sort();
    let best = 0, run = 0, prev = null;
    for (const d of days) {
      run = prev && prevDay(d) === prev ? run + 1 : 1;
      best = Math.max(best, run);
      prev = d;
    }
    let current = 0;
    let d = history[today] ? today : prevDay(today);
    while (history[d]) { current++; d = prevDay(d); }
    return { current, best };
  }
  /* </pure> */

  // ───────────────────────────── Initialisation ─────────────────────────────
  // Outils locaux (mode testeur) : AUCUN élément dans l'interface publique tant qu'ils ne sont pas demandés.
  // Ouverture, depuis la console du navigateur (Ctrl + Maj + J) :
  //     document.dispatchEvent(new Event('cdj-admin'))
  // Ces outils n'agissent QUE sur le navigateur où ils sont ouverts (recommencer sa propre grille, jouer une date de
  // test, effacer ses stats) : ils ne donnent accès à aucune donnée d'un autre joueur et ne sont PAS une
  // « administration ». Une vraie administration (liste des joueurs, vérification des résultats) exige un serveur
  // qui vérifie l'identité : voir ARCHITECTURE.md. Le script ne contient volontairement aucun mot de passe,
  // empreinte ni clé.
  const TOOLS_TTL = 15 * 60 * 1000; // la session des outils expire après 15 minutes
  const toolsActive = () => { try { return Number(sessionStorage.getItem('cdj:tools-until')) > Date.now(); } catch { return false; } };
  const toolsTouch = () => { try { sessionStorage.setItem('cdj:tools-until', String(Date.now() + TOOLS_TTL)); } catch { /* ignoré */ } };
  const toolsClear = () => { try { sessionStorage.removeItem('cdj:tools-until'); } catch { /* ignoré */ } };
  // Journal local des opérations sensibles (50 dernières). Modifiable par l'utilisateur : informatif seulement.
  const audit = (action, extra = '') => {
    try {
      const list = JSON.parse(localStorage.getItem('cdj:audit') || '[]');
      list.push({ t: new Date().toISOString(), a: action, x: extra });
      localStorage.setItem('cdj:audit', JSON.stringify(list.slice(-50)));
    } catch { /* ignoré */ }
  };
  // Nettoyage des anciens mécanismes (0.7.x à 0.9.x) : drapeaux et jetons n'ouvrent plus rien.
  try { ['cdj:admin', 'cdj:admin-ok'].forEach((k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); }); } catch { /* ignoré */ }
  let ADMIN = toolsActive();
  const DEBUG = (() => { try { return localStorage.getItem('cdj:debug') === '1'; } catch { return false; } })();
  const log = (...a) => { if (DEBUG) console.log('[CDJ]', ...a); };

  // Date de test (mode testeur uniquement) : joue la grille d'un autre jour, sans rien enregistrer dans les stats.
  const realDate = parisDate();
  let date = realDate;
  let testMode = false;
  if (ADMIN) {
    try {
      const td = localStorage.getItem('cdj:testdate');
      if (/^\d{4}-\d{2}-\d{2}$/.test(td || '') && !Number.isNaN(Date.parse(td))) { date = td; testMode = true; }
    } catch { /* ignoré */ }
  }
  // Tout ce qui dépend du jour affiché (grille, clé de stockage, index des mots) est reconfigurable :
  // c'est ce qui permet de rejouer les grilles passées sans recharger la page.
  let b, entries, numbers, n, legacy, strict, mode, dayNum, KEY_DAY, entriesAt, order;
  const KEY_STATS = 'cdj:v03:stats'; // clé conservée : les séries existantes continuent
  const entryId = (e) => `${e.d}-${e.num}`;
  function configureDay(d) {
    const pz = buildPuzzle(d);
    if (!pz) return false;
    ({ b, entries, numbers, n, legacy, strict, mode } = pz);
    date = d;
    dayNum = dayNumber(d);
    KEY_DAY = testMode ? `cdj:test:${d}` : `cdj:${KEY_PREFIX[mode]}:${d}`;
    entriesAt = Array.from({ length: n * n }, () => []);
    for (const e of entries) for (const i of e.cells) entriesAt[i].push(e);
    order = [...entries].sort((x, y) => (x.d === y.d ? x.num - y.num : x.d === 'H' ? -1 : 1));
    return true;
  }
  try {
    if (!configureDay(date)) { console.warn('[CDJ] Génération impossible'); return; }
  } catch (err) {
    console.error('[CDJ] Erreur de génération', err);
    return;
  }

  const isLetter = (i) => !!b[Math.floor(i / n)][i % n];
  const solutionAt = (i) => b[Math.floor(i / n)][i % n];

  // ───────────────────────────── Stockage ─────────────────────────────
  let storageOk = true;
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const writeJSON = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { storageOk = false; return false; }
  };
  const clampInt = (v, max) => (Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), max) : 0);

  function sanitize(raw) {
    const s = { rev: 0, cells: Array(n * n).fill(''), activeMs: 0, hints: 0, checks: 0, finalSeconds: null };
    if (!raw || typeof raw !== 'object') return s;
    if (Array.isArray(raw.cells) && raw.cells.length === n * n) {
      s.cells = raw.cells.map((c, i) => (isLetter(i) && typeof c === 'string' && (strict ? STRICT_RE : BASE_RE).test(c.normalize('NFC')) ? c.normalize('NFC') : ''));
    }
    s.rev = clampInt(raw.rev, 1e9);
    s.activeMs = clampInt(raw.activeMs, 864e5);
    s.hints = clampInt(raw.hints, 999);
    s.checks = clampInt(raw.checks, 9999);
    s.finalSeconds = Number.isFinite(raw.finalSeconds) && raw.finalSeconds >= 0 ? Math.floor(raw.finalSeconds) : null;
    return s;
  }

  function loadStats() {
    const raw = readJSON(KEY_STATS);
    const history = {};
    if (raw && raw.history && typeof raw.history === 'object') {
      for (const [d, r] of Object.entries(raw.history)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && r && Number.isFinite(r.sec) && r.sec >= 0) {
          history[d] = { sec: Math.floor(r.sec), hints: clampInt(r.hints, 999), checks: clampInt(r.checks, 9999), n: clampInt(r.n, 99) };
        }
      }
    }
    return { history };
  }

  let state = sanitize(readJSON(KEY_DAY));
  let stats = loadStats();
  const save = () => writeJSON(KEY_DAY, state);
  const touch = () => { state.rev++; save(); };

  const scoreSeconds = () => Math.floor(state.activeMs / 1000) + state.hints * HINT_PENALTY + state.checks * CHECK_PENALTY;
  const finished = () => state.finalSeconds !== null;

  // ───────────────────────────── Styles ─────────────────────────────
  const css = `
#cdj-launch,#cdj-fab{--cdj-accent:#6559d8;display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;min-height:34px;margin:0 0 0 12px;padding:6px 12px;border:0;border-radius:8px;background:var(--cdj-accent);color:#fff;font:600 13px/1.2 Arial,sans-serif;letter-spacing:0;text-transform:none;text-shadow:none;white-space:nowrap;vertical-align:middle;cursor:pointer;float:none;position:static}
#cdj-launch:hover,#cdj-fab:hover{filter:brightness(1.12)}
#cdj-launch:focus-visible,#cdj-fab:focus-visible{outline:2px solid #fff;outline-offset:2px;box-shadow:0 0 0 4px var(--cdj-accent)}
#cdj-launch.after{display:flex;width:fit-content;margin:6px 0 0}
#cdj-fab{position:fixed;left:12px;bottom:12px;z-index:2147483645;margin:0;box-shadow:0 4px 14px #0006}
#cdj-panel{--cdj-accent:#6559d8;--cdj-bg:#202127;--cdj-fg:#f5f5f5;--cdj-muted:#c3c3cc;position:fixed;right:16px;top:70px;z-index:2147483646;width:min(570px,calc(100vw - 32px));max-height:calc(100vh - 85px);overflow:auto;padding:16px;background:var(--cdj-bg);color:var(--cdj-fg);border:1px solid #555;border-radius:12px;box-shadow:0 12px 36px #0008;font:14px/1.4 Arial,sans-serif;text-align:left}
#cdj-panel[hidden],#cdj-panel [hidden]{display:none!important}
#cdj-panel *{box-sizing:border-box}
#cdj-panel .hd{position:sticky;top:-16px;z-index:5;display:flex;justify-content:space-between;align-items:center;margin:-16px -16px 4px;padding:12px 16px 6px;background:var(--cdj-bg)}
#cdj-panel h2{margin:0;color:#fff;font-size:18px}
#cdj-panel h3{margin:8px 0 2px;font-size:14px;color:#fff}
#cdj-panel .close{background:none;border:0;color:#fff;font-size:28px;line-height:1;cursor:pointer;padding:0 6px}
#cdj-panel .meta{margin:4px 0;font-size:12px;color:var(--cdj-muted)}
#cdj-panel .bar{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin:6px 0}
#cdj-panel .timer{font:700 18px/1 monospace;color:#fff}
#cdj-panel .pen{font-size:12px;color:var(--cdj-muted)}
#cdj-panel .banner{margin:6px 0;padding:8px;border-radius:6px;background:#5b4a14;color:#ffe9a8}
#cdj-panel .cluebar{display:flex;align-items:stretch;gap:6px;margin:8px 0}
#cdj-panel .cluebar button{flex:0 0 40px;min-height:40px;background:#33353f;color:#fff;border:0;border-radius:6px;font-size:20px;cursor:pointer}
#cdj-panel .cluebar .cur{min-width:0;overflow-wrap:anywhere;flex:1;margin:0;padding:6px 8px;background:#2b2d36;border-radius:6px;min-height:40px;display:flex;align-items:center}
#cdj-panel .gridwrap{overflow-x:auto;margin:8px auto;max-width:430px}
#cdj-panel .grid{display:grid;gap:2px;margin:0 auto}
#cdj-panel .cell{position:relative;aspect-ratio:1;min-width:0;background:#fff}
#cdj-panel .cell.block{background:#444650}
/* mots composés : trait d'union (tiret), espace (barre épaisse), apostrophe (petit repère) à la frontière de deux cases */
#cdj-panel .cell.sep-r-hy::after,#cdj-panel .cell.sep-r-ap::after{content:'';position:absolute;right:-2px;top:50%;width:2px;height:8px;margin-top:-4px;background:#d33;pointer-events:none}
#cdj-panel .cell.sep-r-sp::after{content:'';position:absolute;right:-2px;top:0;bottom:0;width:2px;background:#d33;pointer-events:none}
#cdj-panel .cell.sep-b-hy::after,#cdj-panel .cell.sep-b-ap::after{content:'';position:absolute;bottom:-2px;left:50%;height:2px;width:8px;margin-left:-4px;background:#d33;pointer-events:none}
#cdj-panel .cell.sep-b-sp::after{content:'';position:absolute;bottom:-2px;left:0;right:0;height:2px;background:#d33;pointer-events:none}
#cdj-panel .cell.active{background:#ddd9ff}
#cdj-panel .cell.locked{background:#b8e8c4}
#cdj-panel .cell.current{outline:3px solid #7464ec;outline-offset:-3px;z-index:1}
#cdj-panel .cell small{position:absolute;top:1px;left:2px;color:#333;font-size:10px;line-height:1;pointer-events:none}
#cdj-panel .cell input{width:100%;height:100%;min-width:0;border:0;outline:0;background:transparent;color:#171717;text-align:center;padding:8px 0 0;font:700 16px Arial,sans-serif;text-transform:uppercase;caret-color:transparent;border-radius:0}
#cdj-panel .cell.locked input{color:#12532b}
#cdj-panel .daynav{display:flex;align-items:center;gap:6px;margin:6px 0}
#cdj-panel .daynav button{flex:0 0 auto;min-height:36px;padding:0 10px;background:#33353f;color:#fff;border:0;border-radius:6px;font:600 12px Arial,sans-serif;cursor:pointer}
#cdj-panel .daynav button:disabled{opacity:.4;cursor:default}
#cdj-panel .daynav select{flex:1;min-width:0;min-height:36px;padding:0 6px;background:#33353f;color:#fff;border:1px solid #555;border-radius:6px;font:13px Arial,sans-serif}
#cdj-panel .archnote{margin:4px 0;padding:6px 8px;border-radius:6px;background:#2b3a55;color:#cfe1ff;font-size:12px}
#cdj-panel .archnote button{margin-left:6px;padding:3px 8px;background:#6559d8;color:#fff;border:0;border-radius:5px;cursor:pointer;font:600 12px Arial,sans-serif}
#cdj-panel .accents{display:flex;flex-wrap:wrap;justify-content:center;gap:5px;margin:2px 0 8px}
#cdj-panel .accents button{min-width:38px;min-height:38px;padding:0;background:#33353f;color:#fff;border:0;border-radius:6px;font:700 16px Arial,sans-serif;cursor:pointer}
#cdj-panel .accents button:hover{background:#45406b}
#cdj-panel .hint{margin:0 0 6px;text-align:center;font-size:12px;color:var(--cdj-muted)}
#cdj-panel .clues{display:grid;grid-template-columns:1fr 1fr;gap:16px}
#cdj-panel ol{margin:4px 0 0;padding-left:30px;line-height:1.5}
#cdj-panel li{margin:0 0 4px;padding:7px 8px 7px 6px;cursor:pointer;border-radius:6px;border-left:3px solid transparent;border-bottom:1px solid #ffffff1a}
#cdj-panel li::marker{color:#b9b2ff;font-weight:700}
#cdj-panel li:hover{background:#ffffff12}
#cdj-panel li.chosen{background:#45406b;border-left-color:#a89dff;border-bottom-color:transparent;box-shadow:inset 0 0 0 1px #7f73e8}
#cdj-panel li.solved{color:#86e5a5;text-decoration:line-through;text-decoration-thickness:2px}
#cdj-panel li.solved::after{content:' ✓';text-decoration:none;display:inline-block}
#cdj-panel li .f{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:9px;font:700 11px/16px Arial,sans-serif;white-space:nowrap;vertical-align:middle;text-decoration:none;background:#2f5d3f;color:#d6f5de}
#cdj-panel li .f.mid{background:#6a5a1c;color:#ffe9a8}
#cdj-panel li .f.hard{background:#7a2f43;color:#ffd6de}
#cdj-panel .actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:10px}
#cdj-panel .actions button{min-height:40px;background:var(--cdj-accent);color:#fff;border:0;border-radius:6px;padding:9px 12px;cursor:pointer;font:600 13px Arial,sans-serif}
#cdj-panel .actions button:disabled{opacity:.45;cursor:default}
#cdj-panel .status{min-height:22px;margin-top:8px;color:#b8efc5}
#cdj-panel .result{margin-top:8px;padding:10px;border-radius:8px;background:#1f3b2a;color:#d6f5de}
#cdj-panel .fallback{width:100%;min-height:80px;margin-top:6px;background:#111;color:#fff;border:1px solid #666;border-radius:6px;padding:6px;font:13px monospace}
#cdj-panel details{margin-top:8px;color:var(--cdj-muted);font-size:13px}
#cdj-panel summary{cursor:pointer;color:#fff}
#cdj-panel pre.auditpre{white-space:pre-wrap;margin:4px 0 0;padding:6px;max-height:130px;overflow:auto;background:#111;border-radius:4px;font:11px/1.4 monospace;color:#c9c9d2}
#cdj-panel details.admin{margin-top:10px;padding:6px 10px;border:1px dashed #8a7fe0;border-radius:8px;color:var(--cdj-muted);font-size:13px}
#cdj-panel details.admin .actions button{background:#7a2f43}
#cdj-panel details.admin button{cursor:pointer}
#cdj-panel details.admin input[type=date]{padding:4px;border-radius:4px;border:1px solid #666;background:#111;color:#fff}
#cdj-panel .stats{margin:8px 0 0;font-size:12px;color:var(--cdj-muted)}
#cdj-panel :focus-visible{outline:2px solid #aaa3ff;outline-offset:1px}
#cdj-panel .cell input:focus-visible{outline:0}
#cdj-panel li button.learn{display:inline-block;margin-left:8px;padding:2px 10px;min-height:26px;border:1px solid #7f73e8;border-radius:13px;background:#2b2850;color:#e4e0ff;font:600 12px/18px Arial,sans-serif;text-decoration:none;cursor:pointer;vertical-align:middle;white-space:nowrap}
#cdj-panel li button.learn:hover{background:#45406b}
#cdj-learn{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(10,10,16,.62);font:15px/1.55 Arial,sans-serif}
#cdj-learn[hidden]{display:none}
#cdj-learn .card{box-sizing:border-box;width:min(520px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:18px 20px 16px;border-radius:12px;background:#202127;color:#f5f5f5;box-shadow:0 12px 40px rgba(0,0,0,.55);border:1px solid #3a3b48}
#cdj-learn .top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
#cdj-learn .tools{display:flex;align-items:center;gap:6px;flex:none}
#cdj-learn .lang{min-width:38px;min-height:38px;padding:0 9px;border:1px solid #3f4152;border-radius:19px;background:transparent;color:#9a9ab0;font:700 12px Arial,sans-serif;letter-spacing:.06em;cursor:pointer;opacity:.7;transition:opacity .15s,background .15s,color .15s}
#cdj-learn .lang::before{content:'🌐 '}
#cdj-learn .lang:hover,#cdj-learn .lang:focus-visible{opacity:1;background:#2b2850;color:#fff}
#cdj-learn .lead{margin:2px 0 8px;font:600 18px/1.45 Arial,sans-serif;color:#fff}
#cdj-learn .body p{margin:0 0 8px;color:#d9d9e2}
#cdj-learn .clue{margin-top:6px}
#cdj-learn .clue[hidden]{display:none}
#cdj-learn .clue p{color:#b8b8c6;font-size:14px}
#cdj-learn h2{margin:0;font:700 26px/1.2 Arial,sans-serif;letter-spacing:.04em;color:#fff;overflow-wrap:anywhere}
#cdj-learn .x{flex:none;min-width:38px;min-height:38px;border:0;border-radius:6px;background:#33353f;color:#fff;font:700 20px Arial,sans-serif;cursor:pointer}
#cdj-learn .chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px}
#cdj-learn .chip{padding:1px 9px;border-radius:9px;background:#33353f;color:#d9d9e2;font:600 12px/18px Arial,sans-serif}
#cdj-learn h3{margin:12px 0 3px;font:700 12px Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#b9b2ff}
#cdj-learn p{margin:0}
#cdj-learn .ex{margin-top:8px;padding:8px 10px;border-left:3px solid #7f73e8;background:#2a2b35;border-radius:0 6px 6px 0;color:#e9e9f0}
#cdj-learn .none{color:#c3c3cc}
#cdj-learn .links{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 0;padding:0;list-style:none}
#cdj-learn .links a{display:inline-block;padding:7px 12px;border-radius:6px;background:#2b2850;border:1px solid #5b50c8;color:#e4e0ff;text-decoration:none;font:600 13px Arial,sans-serif}
#cdj-learn .links a:hover{background:#45406b}
#cdj-learn .small{margin-top:6px;font-size:12px;color:#a8a8b4}
#cdj-learn .nav{display:flex;justify-content:space-between;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid #3a3b48}
#cdj-learn .nav button{min-height:40px;padding:8px 12px;border:0;border-radius:6px;background:#6559d8;color:#fff;font:600 13px Arial,sans-serif;cursor:pointer}
#cdj-learn .nav button:disabled{opacity:.4;cursor:default}
#cdj-learn :focus-visible{outline:2px solid #aaa3ff;outline-offset:2px}
@media(max-width:500px){#cdj-learn{align-items:flex-end;padding:0}#cdj-learn .card{width:100%;border-radius:14px 14px 0 0;max-height:88vh}#cdj-learn h2{font-size:23px}}
@media(max-width:500px){#cdj-panel{left:8px;right:8px;top:8px;width:auto;max-height:calc(100vh - 16px);padding:12px}#cdj-panel .hd{top:-12px;margin:-12px -12px 4px;padding:10px 12px 6px}#cdj-panel .clues{grid-template-columns:1fr}}`;
  if (typeof GM_addStyle === 'function') GM_addStyle(css);
  else { const st = document.createElement('style'); st.textContent = css; document.head.append(st); }

  // ───────────────────────────── DOM ─────────────────────────────
  const launch = document.createElement('button');
  launch.id = 'cdj-launch';
  // Bouton flottant en bas à gauche : supprimé par défaut (v1.1). Il ne revient que si le bouton de la page est
  // introuvable (voir lastResort), ou sur demande : localStorage.setItem('cdj:floating', '1').
  const fab = document.createElement('button');
  fab.id = 'cdj-fab';
  const FAB_PREF = (() => { try { return localStorage.getItem('cdj:floating') === '1'; } catch { return false; } })();
  for (const btn of [launch, fab]) {
    btn.type = 'button';
    btn.textContent = '🧩 Mots du jour';
    btn.title = 'Ouvrir le défi de mots croisés du jour';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'cdj-panel');
  }

  const panel = document.createElement('section');
  panel.id = 'cdj-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;
  panel.setAttribute('aria-label', 'Mots croisés du jour');
  panel.innerHTML = `
<header class="hd"><h2>🧩 Défi du jour</h2><button type="button" class="close" aria-label="Fermer">×</button></header>
<p class="meta"></p>
<div class="daynav" role="group" aria-label="Choisir la grille d’un jour"><button type="button" data-a="day-prev" aria-label="Jour précédent">‹ Jour précédent</button><select class="daysel" aria-label="Toutes les grilles"></select><button type="button" data-a="day-next" aria-label="Jour suivant">Jour suivant ›</button></div>
<p class="archnote" hidden>Grille d’archive : elle ne compte pas dans votre série ni vos records. <button type="button" data-a="day-today">Revenir à aujourd’hui</button></p>
<div class="bar"><span class="timer" title="Temps actif (panneau ouvert et onglet visible)">⏱ 00:00</span><span class="pen"></span></div>
<div class="banner" role="alert" hidden>Un nouveau défi est disponible. <button type="button" data-a="reload">Recharger la page</button></div>
<div class="cluebar"><button type="button" data-a="prev" aria-label="Définition précédente">‹</button><p class="cur" aria-live="polite"></p><button type="button" data-a="next" aria-label="Définition suivante">›</button></div>
<div class="gridwrap"><div class="grid" role="group" aria-label="Grille de mots croisés"></div></div>
<p class="hint" hidden>Les accents comptent : ÉTÉ n’est pas ETE. Tapez-les au clavier ou touchez une lettre ci-dessous.</p>
<div class="accents" role="group" aria-label="Lettres accentuées" hidden>${['É', 'È', 'Ê', 'À', 'Â', 'Ç', 'Ù', 'Û', 'Î', 'Ï', 'Ô', 'Ë', 'Ü', 'Œ'].map((c) => `<button type="button" data-ch="${c}" aria-label="Lettre ${c}">${c}</button>`).join('')}</div>
<div class="clues"><section><h3>Horizontalement</h3><ol class="h"></ol></section><section><h3>Verticalement</h3><ol class="v"></ol></section></div>
<div class="actions"><button type="button" data-a="check">Vérifier (+${CHECK_PENALTY} s)</button><button type="button" data-a="hint">Indice (+${HINT_PENALTY} s)</button><button type="button" data-a="share">Partager</button><button type="button" data-a="reset">Effacer mes erreurs</button></div>
<div class="status" role="status" aria-live="polite"></div>
<div class="result" hidden></div>
<details><summary>Règles et calcul du score</summary>
<p>Une seule grille par jour, identique pour tous les joueurs (calculée d'après la date à Paris). Saisissez les lettres au clavier. Un mot juste se verrouille. Touches : flèches pour se déplacer, Espace ou Entrée pour changer de sens, Échap pour fermer.</p>
<p class="rule-accents" hidden><strong>Accents obligatoires</strong> : é, è, ê, à, ç… font partie de la réponse (ÉTÉ ≠ ETE). Majuscules accentuées automatiques. La ligature « œ » occupe deux cases (O et E) : taper œ remplit les deux.</p>
<p class="rule-ascii" hidden>Cette ancienne grille (avant le 26/10/2026) ignore les accents : é, è, ê… sont saisis comme E.</p>
<p><strong>Forces des mots</strong> : chaque mot a une force de 1 à 6 (1-2 facile, 3-4 intermédiaire, 5-6 difficile à très difficile). Chaque grille mélange les trois paliers, dans les mêmes proportions tous les jours : la difficulté ne dépend ni du jour ni de la date.</p>
<p><strong>Temps final</strong> = temps actif + ${HINT_PENALTY} s par indice + ${CHECK_PENALTY} s par vérification. Plus bas = meilleur. Le chrono ne tourne que si le panneau est ouvert et l'onglet visible.</p>
<p><strong>Grilles passées</strong> : la barre « Jour précédent » permet de rejouer toutes les grilles depuis le premier défi. Elles se jouent avec les mêmes règles et le même score, mais <strong>ne comptent pas dans votre série ni vos records</strong> (seule la grille du jour compte).</p>
<p>Votre progression et vos stats sont stockées uniquement dans ce navigateur. Les scores partagés sont déclaratifs : rien ne peut les vérifier sans serveur.</p>
</details>
<p class="stats"></p>`;
  document.body.append(panel);

  const $ = (sel) => panel.querySelector(sel);
  const gridEl = $('.grid'), statusEl = $('.status'), timerEl = $('.timer'), penEl = $('.pen');
  const curEl = $('.cur'), resultEl = $('.result'), statsEl = $('.stats'), bannerEl = $('.banner');
  // Section « Outils locaux » : n'existe dans le DOM qu'après la commande console (et jusqu'à expiration).
  function buildAdmin() {
    const d = document.createElement('details');
    d.className = 'admin';
    d.open = true;
    d.innerHTML = '<summary>🛠 Outils locaux (testeur)</summary><p>Ces actions ne concernent que ce navigateur : les autres joueurs ne sont jamais affectés. La session expire après 15 min d’inactivité.</p>'
      + '<p><label>Date de test : <input type="date" class="tdate"></label> '
      + '<button type="button" data-a="admin-testdate">Jouer cette date</button> <button type="button" data-a="admin-realdate">Revenir à aujourd’hui</button></p>'
      + '<div class="actions"><button type="button" data-a="admin-today">Recommencer la grille affichée</button>'
      + '<button type="button" data-a="admin-stats">Effacer mes stats et séries</button>'
      + '<button type="button" data-a="admin-off">Fermer les outils</button></div>'
      + '<details class="auditlog"><summary>Journal local des opérations</summary><pre class="auditpre"></pre></details>';
    statsEl.after(d);
    refreshAudit();
  }
  function refreshAudit() {
    const pre = panel.querySelector('.auditpre');
    if (!pre) return;
    let list = [];
    try { list = JSON.parse(localStorage.getItem('cdj:audit') || '[]'); } catch { /* ignoré */ }
    pre.textContent = list.slice(-12).reverse().map((e) => `${String(e.t).replace('T', ' ').slice(0, 19)}  ${e.a}${e.x ? ' · ' + e.x : ''}`).join('\n') || 'Aucune opération.';
  }
  if (ADMIN) buildAdmin();
  const diffNames = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  function renderMode() {
    const accTxt = strict ? ' · accents obligatoires' : '';
    const mixTxt = legacy ? '' : (([x, m, h]) => ` · ${x} faciles, ${m} intermédiaires, ${h} difficiles`)(mixCounts(entries));
    $('.meta').textContent = `Défi n°${dayNum > 0 ? dayNum : '–'} · ${diffNames[weekday(date)]} ${date} · grille ${n} × ${n} · ${entries.length} mots${mixTxt}${accTxt}${testMode ? ' · 🧪 MODE TEST : rien n’est compté dans vos stats' : ''}`;
    panel.querySelectorAll('.hint,.accents,.rule-accents').forEach((el) => { el.hidden = !strict; });
    panel.querySelector('.rule-ascii').hidden = strict;
  }

  let inputs = [], boxes = [];
  const clueItems = new Map();
  let selected = null;
  let pendingDir = null;
  let pointerWasFocused = false;
  let currentIdx = -1;

  const dirLabel = (e) => (e.d === 'H' ? 'Horizontalement' : 'Verticalement');
  const FORCE_NAMES = ['', 'facile', 'facile', 'intermédiaire', 'intermédiaire', 'difficile', 'très difficile'];

  function setCurrent(i) {
    if (currentIdx >= 0 && boxes[currentIdx]) { boxes[currentIdx].classList.remove('current'); inputs[currentIdx].tabIndex = -1; }
    currentIdx = i;
    boxes[i].classList.add('current');
    inputs[i].tabIndex = 0;
  }

  function choose(e, { focus = true, cell = null } = {}) {
    selected = e;
    boxes.forEach((el) => el && el.classList.remove('active'));
    for (const i of e.cells) boxes[i].classList.add('active');
    clueItems.forEach((li, id) => li.classList.toggle('chosen', id === entryId(e)));
    curEl.textContent = `${e.num} ${dirLabel(e)} — ${e.clue} (${shapeOf(e)}) · Force ${e.force} (${FORCE_NAMES[e.force]})`;
    if (focus) {
      const t = cell !== null ? cell : (e.cells.find((i) => !inputs[i].readOnly) ?? e.cells[0]);
      if (document.activeElement === inputs[t]) setCurrent(t); else inputs[t].focus();
    }
  }

  function toggleDirection(i) {
    const other = entriesAt[i].find((e) => e !== selected);
    if (other) choose(other, { cell: i });
  }

  function stepFrom(i, dy, dx) {
    let y = Math.floor(i / n) + dy, x = (i % n) + dx;
    while (y >= 0 && y < n && x >= 0 && x < n) {
      if (inputs[y * n + x]) return y * n + x;
      y += dy; x += dx;
    }
    return -1;
  }

  function clearCell(i) {
    inputs[i].value = '';
    state.cells[i] = '';
    touch();
    refreshLocks();
  }

  // Place 1 lettre (ou 2 pour une ligature œ / æ) à partir de la case i, puis passe à la case suivante du mot.
  function pasteLetters(i, letters) {
    if (!letters) return;
    const ids = selected.cells.includes(i) ? selected.cells : [i];
    // une réponse de la bonne longueur est rangée depuis la première case du mot, quelle que soit la case active
    let pos = letters.length === ids.length ? 0 : ids.indexOf(i), last = -1;
    for (const ch of letters) {
      while (pos < ids.length && inputs[ids[pos]].readOnly) pos++; // cases déjà validées : on les saute
      if (pos >= ids.length) break;
      inputs[ids[pos]].value = ch;
      state.cells[ids[pos]] = ch;
      last = pos++;
    }
    if (last < 0) return;
    touch();
    refreshLocks();
    const next = ids.slice(last + 1).find((j) => !inputs[j].readOnly);
    if (next !== undefined) inputs[next].focus();
  }

  function enterLetters(i, str) {
    const ids = selected.cells.includes(i) ? selected.cells : [i];
    let pos = i, last = i;
    for (const ch of str) {
      if (pos === undefined || inputs[pos].readOnly) break;
      inputs[pos].value = ch;
      state.cells[pos] = ch;
      last = pos;
      pos = ids[ids.indexOf(pos) + 1];
    }
    touch();
    refreshLocks();
    const next = ids.slice(ids.indexOf(last) + 1).find((j) => !inputs[j].readOnly);
    if (next !== undefined) inputs[next].focus();
  }

  const ARROWS = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] };

  // (Re)construit la grille et les listes de définitions du jour affiché.
  function buildBoard() {
    gridEl.textContent = '';
    $('.h').textContent = ''; $('.v').textContent = '';
    clueItems.clear();
    inputs = Array(n * n).fill(null);
    boxes = Array(n * n).fill(null);
    gridEl.style.gridTemplateColumns = `repeat(${n},minmax(22px,1fr))`;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        const box = document.createElement('div');
        box.className = 'cell' + (b[y][x] ? '' : ' block');
        boxes[i] = box;
        if (b[y][x]) {
          if (numbers[y][x]) {
            const small = document.createElement('small');
            small.textContent = numbers[y][x];
            box.append(small);
          }
          const input = document.createElement('input');
          input.type = 'text';
          input.maxLength = 4; // marge pour remplacer une lettre (ou saisie décomposée e + accent) ; seule la dernière lettre est conservée
          input.autocomplete = 'off';
          input.autocapitalize = 'characters';
          input.spellcheck = false;
          input.setAttribute('autocorrect', 'off');
          input.setAttribute('enterkeyhint', 'next');
          input.setAttribute('aria-label', `Ligne ${y + 1}, colonne ${x + 1}`);
          input.tabIndex = -1;
          input.value = state.cells[i] || '';
          inputs[i] = input;

          input.addEventListener('focus', () => {
            const list = entriesAt[i];
            const pref = pendingDir || (list.includes(selected) ? null : selected.d);
            let target = pref ? list.find((e) => e.d === pref) : null;
            if (!target) target = list.includes(selected) ? selected : list[0];
            pendingDir = null;
            if (target !== selected) choose(target, { focus: false });
            setCurrent(i);
          });
          // Réponse complète collée (« ARC-EN-CIEL », « aujourd'hui »…) : espaces, tirets et apostrophes sont ignorés,
          // les lettres se rangent dans les cases. Rien n'est révélé : on ne place que ce que le joueur a collé.
          input.addEventListener('paste', (ev) => {
            ev.preventDefault();
            pasteLetters(i, normalizeInput((ev.clipboardData && ev.clipboardData.getData('text')) || '', strict));
          });
          input.addEventListener('pointerdown', () => { pointerWasFocused = document.activeElement === input; });
          input.addEventListener('click', () => {
            if (pointerWasFocused && entriesAt[i].length === 2) toggleDirection(i);
            pointerWasFocused = false;
          });
          input.addEventListener('input', (ev) => {
            if (input.readOnly) { input.value = state.cells[i]; return; }
            const all = normalizeInput(input.value, strict);
            if (!all) {
              if (ev.isComposing) return; // touche morte en attente (^, ¨…) : ne pas casser la composition
              input.value = state.cells[i] || ''; // saisie rejetée (chiffre, symbole…)
              return;
            }
            // Ce qui vient d'être tapé : une ligature (œ, æ) donne 2 lettres, sinon la dernière lettre saisie.
            const typed = ev.data && /^[œŒæÆ]$/.test(ev.data) ? normalizeInput(ev.data, strict) : all.slice(-1);
            enterLetters(i, typed);
          });
          input.addEventListener('keydown', (ev) => {
            if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
            const dir = ARROWS[ev.key];
            if (dir) {
              const t = stepFrom(i, dir[0], dir[1]);
              if (t >= 0) { ev.preventDefault(); pendingDir = dir[0] === 0 ? 'H' : 'V'; inputs[t].focus(); }
              return;
            }
            if (ev.key === 'Backspace' || ev.key === 'Delete') {
              ev.preventDefault();
              if (!input.readOnly && input.value) { clearCell(i); return; }
              if (ev.key === 'Backspace') {
                const prev = selected.cells[selected.cells.indexOf(i) - 1];
                if (prev !== undefined) inputs[prev].focus();
              }
              return;
            }
            if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggleDirection(i); }
          });
          box.append(input);
        }
        gridEl.append(box);
      }
    }
    // Mots composés : un repère sur la dernière case avant chaque séparateur. Le séparateur lui-même n'occupe aucune case.
    for (const e of entries) {
      for (const sp of e.seps || []) {
        const box = boxes[e.cells[sp.at - 1]];
        if (box) box.classList.add(`sep-${e.d === 'H' ? 'r' : 'b'}-${sp.ch === ' ' ? 'sp' : sp.ch === '-' ? 'hy' : 'ap'}`);
      }
    }
    const firstInput = inputs.findIndex(Boolean);
    inputs[firstInput].tabIndex = 0;

    for (const e of order) {
      const li = document.createElement('li');
      li.value = e.num;
      li.dataset.id = entryId(e);
      li.tabIndex = 0;
      li.setAttribute('role', 'button');
      li.textContent = `${e.clue} (${shapeOf(e)})`;
      const badge = document.createElement('span');
      badge.className = 'f ' + ['', '', '', 'mid', 'mid', 'hard', 'hard'][e.force];
      badge.textContent = 'F' + e.force;
      badge.title = `Force ${e.force} : ${FORCE_NAMES[e.force]}`;
      li.append(badge);
      li.addEventListener('click', () => choose(e));
      li.addEventListener('keydown', (ev) => { if (ev.target === li && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); choose(e); } });
      clueItems.set(entryId(e), li);
      $(e.d === 'H' ? '.h' : '.v').append(li);
    }
  }

  // ───────────────────────────── Logique de jeu ─────────────────────────────
  function solvedSet() {
    const s = new Set();
    for (const e of entries) if (e.cells.every((pos, k) => state.cells[pos] === e.w[k])) s.add(entryId(e));
    return s;
  }

  function refreshLocks() {
    const solved = solvedSet();
    const frozen = new Set();
    for (const e of entries) if (solved.has(entryId(e))) e.cells.forEach((p) => frozen.add(p));
    inputs.forEach((input, i) => {
      if (!input) return;
      input.readOnly = frozen.has(i);
      input.setAttribute('aria-readonly', String(frozen.has(i)));
      boxes[i].classList.toggle('locked', frozen.has(i));
    });
    clueItems.forEach((li, id) => li.classList.toggle('solved', solved.has(id)));
    syncLearnButtons(solved);
    if (solved.size === entries.length && !finished()) finish();
    renderControls();
    return solved;
  }

  // ───────────────────────────── Fiche « Comprendre » ─────────────────────────────
  // Un bouton apparaît à côté de chaque mot trouvé (pas avant, sinon on aurait la réponse) et ouvre une fiche.
  const entryById = (id) => entries.find((e) => entryId(e) === id);

  function syncLearnButtons(solved) {
    const on = learnActive(parisDate());
    clueItems.forEach((li, id) => {
      let b = li.querySelector('button.learn');
      if (!(on && solved.has(id))) { if (b) b.remove(); return; }
      if (b) return;
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'learn';
      b.textContent = '💡 Comprendre';
      b.title = 'Comprendre ce mot : explication, exemple, dictionnaires';
      b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('click', (ev) => { ev.stopPropagation(); showLearn(id, b); });
      li.append(b);
    });
  }

  let learnEl = null, learnReturn = null, learnId = null;
  function learnSolvedIds() { return [...clueItems.keys()].filter((id) => clueItems.get(id).classList.contains('solved')); }

  // Langue de la fiche : français par défaut, anglais B1 au choix. Le choix est mémorisé sur cet appareil.
  const LEARN_TXT = {
    fr: { brief: 'En bref', more: 'Explication', go: 'Pour aller plus loin', example: 'Exemple', prev: '‹ Mot précédent', next: 'Mot suivant ›',
      letters: (n) => `${n} lettres`, compound: 'Mot composé', level: (f, name) => `Force ${f} : ${name}`, close: 'Fermer la fiche',
      none: 'Pas encore d’explication détaillée pour ce mot : rappelez-vous l’indice ci-dessus, ou consultez un dictionnaire.',
      note: 'Ces liens s’ouvrent dans un nouvel onglet, sur des sites extérieurs, uniquement si vous cliquez.',
      toggle: 'Read this card in English (level B1)', toggleShort: 'EN' },
    en: { brief: 'In short', more: 'More', go: 'Go further', example: 'Example', prev: '‹ Previous word', next: 'Next word ›',
      letters: (n) => `${n} letters`, compound: 'Compound word', level: (f) => `Level ${f} of 6`, close: 'Close',
      none: 'There is no English text for this word yet. Here is the French clue, and some dictionaries to help you.',
      note: 'These links open in a new tab, on other websites, only if you click.',
      toggle: 'Lire cette fiche en français', toggleShort: 'FR' },
  };
  const LANG_KEY = 'cdj:learn-lang';
  const learnLang = () => { try { return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'fr'; } catch { return 'fr'; } };
  const setLearnLang = (l) => { try { localStorage.setItem(LANG_KEY, l); } catch { /* pas grave : on garde le choix pour la session */ } };

  function buildLearn() {
    learnEl = document.createElement('div');
    learnEl.id = 'cdj-learn';
    learnEl.hidden = true;
    learnEl.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-labelledby="cdj-learn-t">
<div class="top"><h2 id="cdj-learn-t"></h2><div class="tools"><button type="button" class="lang"></button><button type="button" class="x">×</button></div></div>
<div class="chips"></div>
<p class="lead"></p>
<div class="body"></div>
<div class="clue"><h3></h3><p></p></div>
<h3 class="gohd"></h3><ul class="links"></ul>
<p class="small"></p>
<div class="nav"><button type="button" data-n="-1"></button><button type="button" data-n="1"></button></div>
</div>`;
    document.body.append(learnEl);
    const q = (sel) => learnEl.querySelector(sel);
    q('.x').addEventListener('click', () => hideLearn());
    q('.lang').addEventListener('click', () => {
      setLearnLang(learnLang() === 'en' ? 'fr' : 'en');
      fillLearn(learnId);
      q('.lang').focus();
    });
    learnEl.addEventListener('mousedown', (ev) => { if (ev.target === learnEl) hideLearn(); });
    learnEl.querySelectorAll('.nav button').forEach((b) => b.addEventListener('click', () => {
      const ids = learnSolvedIds();
      const i = ids.indexOf(learnId) + Number(b.dataset.n);
      if (i >= 0 && i < ids.length) { fillLearn(ids[i]); b.disabled ? q('.x').focus() : b.focus(); }
    }));
    // Échap ne ferme que la fiche, pas le panneau ; Tab reste dans la fiche.
    learnEl.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); hideLearn(); return; }
      if (ev.key !== 'Tab') return;
      const f = [...learnEl.querySelectorAll('button:not(:disabled), a[href]')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    });
  }

  function fillLearn(id) {
    const e = entryById(id);
    if (!e) return;
    learnId = id;
    const lang = learnLang();
    const T = LEARN_TXT[lang];
    const q = (sel) => learnEl.querySelector(sel);
    q('h2').textContent = e.lex;
    learnEl.lang = lang;
    const lb = q('.lang');
    lb.textContent = T.toggleShort;
    lb.title = T.toggle;
    lb.setAttribute('aria-label', T.toggle);
    q('.x').setAttribute('aria-label', T.close);
    const chips = q('.chips');
    chips.textContent = '';
    const chip = (t) => { const c = document.createElement('span'); c.className = 'chip'; c.textContent = t; chips.append(c); };
    chip(e.seps && e.seps.length ? `${T.letters(e.w.length)} · (${shapeOf(e)})` : T.letters(e.w.length));
    chip(T.level(e.force, FORCE_NAMES[e.force] || '—'));
    if (e.seps && e.seps.length) chip(T.compound);

    // Texte à afficher : l'anglais s'il existe et s'il est demandé, sinon le français.
    const fr = explainOf(e);
    const en = lang === 'en' ? explainEnOf(e) : null;
    const src = en || fr;
    const lead = q('.lead'), body = q('.body');
    body.textContent = '';
    if (src) {
      const { lead: l1, more } = splitLead(src.text);
      lead.textContent = l1;
      lead.hidden = false;
      if (more) { const p = document.createElement('p'); p.textContent = more; body.append(p); }
      if (src.ex) { const x = document.createElement('p'); x.className = 'ex'; x.textContent = `${T.example} : ${src.ex}`.replace(': ', lang === 'en' ? ': ' : ': '); body.append(x); }
    } else {
      lead.textContent = e.clue;
      lead.hidden = false;
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = T.none;
      body.append(p);
    }
    // Le rappel de l'indice n'est utile qu'en français ; en anglais, la première phrase joue ce rôle.
    const clue = q('.clue');
    clue.hidden = lang === 'en';
    clue.querySelector('h3').textContent = T.brief;
    clue.querySelector('p').textContent = e.clue;
    q('.gohd').textContent = T.go;
    q('.small').textContent = T.note;
    const ul = q('.links');
    ul.textContent = '';
    for (const l of learnLinks(e)) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = l.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = l.label;
      li.append(a);
      ul.append(li);
    }
    const ids = learnSolvedIds();
    const i = ids.indexOf(id);
    const [prev, next] = learnEl.querySelectorAll('.nav button');
    prev.textContent = T.prev;
    next.textContent = T.next;
    prev.disabled = i <= 0;
    next.disabled = i < 0 || i >= ids.length - 1;
    learnEl.querySelector('.card').scrollTop = 0;
  }

  function showLearn(id, from) {
    if (!learnEl) buildLearn();
    learnReturn = from || null;
    fillLearn(id);
    learnEl.hidden = false;
    learnEl.querySelector('.x').focus();
  }

  function hideLearn() {
    if (!learnEl || learnEl.hidden) return;
    learnEl.hidden = true;
    const back = learnReturn;
    learnReturn = null;
    if (back && back.isConnected) back.focus();
    else if (!panel.hidden) panel.focus();
  }

  function finish() {
    state.finalSeconds = scoreSeconds();
    if (!testMode && date === realDate) { // ni une grille de test, ni une grille d'archive ne comptent dans les stats / la série
      stats.history[date] = { sec: state.finalSeconds, hints: state.hints, checks: state.checks, n };
      const keep = Object.keys(stats.history).sort().slice(-120);
      stats.history = Object.fromEntries(keep.map((d) => [d, stats.history[d]]));
      writeJSON(KEY_STATS, stats);
    }
    touch();
    stopTimer();
    renderResult();
    renderStats();
    renderDayNav(); // la liste des jours affiche « ✓ + temps » dès la fin de la grille
    statusEl.textContent = 'Bravo ! Tous les mots sont validés.';
  }

  function renderControls() {
    const done = finished();
    panel.querySelectorAll('[data-a="check"],[data-a="hint"]').forEach((el) => { el.disabled = done; });
  }

  function renderPenalties() {
    penEl.textContent = `Indices : ${state.hints} · Vérifications : ${state.checks} · Pénalités : +${state.hints * HINT_PENALTY + state.checks * CHECK_PENALTY} s`;
  }

  function renderTimer() {
    timerEl.textContent = '⏱ ' + formatTime(finished() ? state.finalSeconds : scoreSeconds());
  }

  function renderStats() {
    const { current, best } = computeStreaks(stats.history, realDate);
    const secs = Object.values(stats.history).map((r) => r.sec);
    statsEl.textContent = secs.length
      ? `Grilles terminées : ${secs.length} · Série : ${current} 🔥 (record ${best}) · Meilleur temps : ${formatTime(Math.min(...secs))}`
      : 'Aucune grille terminée pour l’instant — la série démarre à votre première victoire.';
  }

  function shareText() {
    const head = `${testMode ? '🧪 [TEST] ' : ''}🧩 Crossword Daily JVC #${dayNum > 0 ? dayNum : date} · ${date}${!testMode && date !== realDate ? ' (archive)' : ''}`;
    if (finished()) {
      const net = Math.floor(state.activeMs / 1000);
      const { current } = computeStreaks(stats.history, realDate);
      const streak = !testMode && date === realDate ? `\n🔥 Série : ${current}` : '';
      return `${head}\n${n}×${n} · ⏱ ${formatTime(state.finalSeconds)} (net ${formatTime(net)}, ${state.hints} indice(s), ${state.checks} vérif.)${streak}`;
    }
    return `${head}\n${n}×${n} · en cours : ${solvedSet().size}/${entries.length} mots · ⏱ ${formatTime(scoreSeconds())}`;
  }

  function renderResult() {
    if (!finished()) { resultEl.hidden = true; return; }
    const net = Math.floor(state.activeMs / 1000);
    resultEl.hidden = false;
    const pen = state.hints * HINT_PENALTY + state.checks * CHECK_PENALTY;
    resultEl.textContent = !testMode && date !== realDate
      ? `Grille d’archive terminée en ${formatTime(state.finalSeconds)} : ${formatTime(net)} de jeu + ${pen} s de pénalités. Elle ne compte pas dans votre série.`
      : `Terminé en ${formatTime(state.finalSeconds)} : ${formatTime(net)} de jeu + ${pen} s de pénalités. Revenez demain pour le défi n°${dayNum + 1}.`;
  }

  function applyStateToUI() {
    inputs.forEach((input, i) => { if (input) input.value = state.cells[i] || ''; });
    refreshLocks();
    renderTimer(); renderPenalties(); renderResult();
  }

  // ───────────────────────────── Chrono ─────────────────────────────
  let timerId = null;
  let tickAt = null;
  let ticks = 0;
  const counting = () => !panel.hidden && !document.hidden && !finished();

  function tick() {
    const now = Date.now();
    if (tickAt !== null && counting()) state.activeMs += Math.min(now - tickAt, 5000); // plafond anti mise en veille
    tickAt = now;
    ticks++;
    renderTimer();
    if (ticks % 5 === 0) save();
    if (ticks % 30 === 0) checkRollover();
  }
  function startTimer() { if (timerId === null) { tickAt = Date.now(); timerId = setInterval(tick, 1000); } }
  function stopTimer() { if (timerId !== null) { clearInterval(timerId); timerId = null; } tickAt = null; save(); }

  function checkRollover() {
    if (!testMode && parisDate() !== realDate) bannerEl.hidden = false;
  }

  function syncFromStorage() {
    const raw = readJSON(KEY_DAY);
    if (raw && Number.isFinite(raw.rev) && raw.rev > state.rev) { state = sanitize(raw); applyStateToUI(); }
    stats = loadStats();
    renderStats();
  }

  // ───────────────────────────── Grilles passées (archive) ─────────────────────────────
  const dateFr = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  // État d'un jour, lu dans le stockage : « ✓ 05:12 » (terminé), « en cours » ou vide.
  function dayStatus(d) {
    const raw = readJSON(`cdj:${KEY_PREFIX[modeOf(d)]}:${d}`);
    if (!raw || typeof raw !== 'object') return '';
    if (Number.isFinite(raw.finalSeconds) && raw.finalSeconds >= 0) return `✓ ${formatTime(raw.finalSeconds)}`;
    return Array.isArray(raw.cells) && raw.cells.some(Boolean) ? 'en cours' : '';
  }
  function renderDayNav() {
    const nav = panel.querySelector('.daynav');
    nav.hidden = testMode; // le mode test a son propre sélecteur de date
    panel.querySelector('.archnote').hidden = testMode || date === realDate;
    if (testMode) return;
    save(); // le statut du jour affiché doit être à jour
    const sel = panel.querySelector('.daysel');
    sel.textContent = '';
    for (let d = realDate, k = 0; d >= EPOCH && k < 500; d = prevDay(d), k++) {
      const o = document.createElement('option');
      const st = dayStatus(d);
      o.value = d;
      o.textContent = `n°${dayNumber(d)} · ${dateFr(d)}${d === realDate ? ' (aujourd’hui)' : ''}${st ? ' — ' + st : ''}`;
      if (d === date) o.selected = true;
      sel.append(o);
    }
    panel.querySelector('[data-a="day-prev"]').disabled = prevDay(date) < EPOCH;
    panel.querySelector('[data-a="day-next"]').disabled = date >= realDate;
  }
  // Affiche la grille d'un autre jour (passé uniquement), avec sa propre progression et son propre chrono.
  function switchDay(d) {
    if (testMode || d === date || d < EPOCH || d > realDate) return;
    const wasOpen = !panel.hidden;
    stopTimer(); // enregistre la progression du jour quitté
    removeFallback();
    if (!configureDay(d)) { say('Grille indisponible pour ce jour.'); return; }
    state = sanitize(readJSON(KEY_DAY));
    stats = loadStats();
    buildBoard();
    renderMode();
    selected = order[0]; currentIdx = -1; pendingDir = null;
    choose(selected, { focus: false });
    applyStateToUI();
    renderStats();
    renderDayNav();
    panel.scrollTop = 0;
    if (wasOpen && !finished()) startTimer();
    say(date === realDate ? 'Retour à la grille du jour.' : `Grille d’archive du ${date} (n°${dayNum}).`);
  }

  // ───────────────────────────── Actions ─────────────────────────────
  let resetArmed = null;
  const say = (msg) => { statusEl.textContent = msg; };

  function removeFallback() { panel.querySelectorAll('.fallback').forEach((el) => el.remove()); }

  // Ouverture des outils sur demande explicite : commande console `document.dispatchEvent(new Event('cdj-admin'))`.
  // La commande ne fait que DEMANDER l'ouverture ; aucun privilège sur les autres joueurs n'existe dans ce script.
  function openTools() {
    toolsTouch();
    if (!ADMIN) { ADMIN = true; buildAdmin(); audit('outils-ouverts'); refreshAudit(); }
    open(true);
    say('Outils locaux ouverts (expiration après 15 min d’inactivité).');
  }
  function closeTools(msg) {
    audit('outils-fermes', msg ? 'expiration' : 'manuel');
    toolsClear();
    ADMIN = false;
    panel.querySelectorAll('details.admin').forEach((el) => el.remove());
    if (testMode) { try { localStorage.removeItem('cdj:testdate'); } catch { /* ignoré */ } location.reload(); return; }
    say(msg || 'Outils locaux fermés.');
  }
  document.addEventListener('cdj-admin', openTools);
  setInterval(() => { if (ADMIN && !toolsActive()) closeTools('Session des outils expirée (15 min d’inactivité).'); }, 15000);

  // Actions du mode administrateur : double clic de confirmation (4 s), comme « Effacer mes erreurs ».
  const adminArmed = new Map();
  function adminAction(btn, a) {
    toolsTouch(); // chaque action prolonge la session
    if (a === 'admin-off') { closeTools(); return; }
    if (a === 'admin-testdate' || a === 'admin-realdate') { // pas de confirmation : aucune donnée n'est effacée
      const v = a === 'admin-testdate' ? panel.querySelector('.tdate').value : '';
      if (a === 'admin-testdate' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) { say('Choisissez d’abord une date de test.'); return; }
      audit(v ? 'date-de-test' : 'retour-jour-reel', v);
      try { if (v) localStorage.setItem('cdj:testdate', v); else localStorage.removeItem('cdj:testdate'); } catch { /* ignoré */ }
      location.reload();
      return;
    }
    if (!adminArmed.has(btn)) {
      btn.dataset.label = btn.textContent;
      btn.textContent = 'Confirmer ?';
      adminArmed.set(btn, setTimeout(() => { btn.textContent = btn.dataset.label; adminArmed.delete(btn); }, 4000));
      return;
    }
    clearTimeout(adminArmed.get(btn)); adminArmed.delete(btn);
    btn.textContent = btn.dataset.label;
    if (a === 'admin-today') {
      // Grille du jour entièrement remise à zéro : lettres, chrono, indices, vérifications, résultat et entrée de stats du jour.
      const rev = state.rev + 1; // révision supérieure : les autres onglets de CE navigateur suivent
      state = sanitize(null); state.rev = rev;
      if (!testMode) { delete stats.history[date]; writeJSON(KEY_STATS, stats); }
      save();
      applyStateToUI(); renderStats();
      if (!panel.hidden) startTimer();
      choose(order[0]);
      audit('grille-recommencee', date);
      say('Grille du jour recommencée (chrono, indices et vérifications remis à zéro).');
    } else if (a === 'admin-stats') {
      stats = { history: {} };
      writeJSON(KEY_STATS, stats); renderStats();
      audit('stats-effacees');
      say('Statistiques et séries effacées (ce navigateur uniquement).');
    }
    refreshAudit();
  }

  panel.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-a]');
    if (!btn) return;
    const a = btn.dataset.a;
    removeFallback();
    if (a.startsWith('admin-')) { if (ADMIN) adminAction(btn, a); return; }
    if (a === 'day-prev') { switchDay(prevDay(date)); return; }
    if (a === 'day-next') { switchDay(nextDay(date)); return; }
    if (a === 'day-today') { switchDay(realDate); return; }
    if (a === 'reload') { location.reload(); return; }
    if (a === 'prev' || a === 'next') {
      const k = order.indexOf(selected);
      choose(order[(k + (a === 'next' ? 1 : order.length - 1)) % order.length]);
      return;
    }
    if (a === 'check') {
      if (finished()) return;
      if (!state.cells.some(Boolean)) { say('Rien à vérifier pour l’instant.'); return; }
      state.checks++;
      touch();
      const total = inputs.filter(Boolean).length;
      const correct = inputs.filter((el, i) => el && state.cells[i] === solutionAt(i)).length;
      renderPenalties(); renderTimer();
      say(`${correct}/${total} lettres correctes (+${CHECK_PENALTY} s).`);
      return;
    }
    if (a === 'hint') {
      if (finished()) return;
      const i = selected.cells.find((j) => state.cells[j] !== solutionAt(j));
      if (i === undefined) { say('Ce mot est déjà correct.'); return; }
      state.cells[i] = solutionAt(i);
      inputs[i].value = state.cells[i];
      state.hints++;
      touch();
      refreshLocks();
      renderPenalties(); renderTimer();
      say(`Une lettre révélée (+${HINT_PENALTY} s).`);
      return;
    }
    if (a === 'share') {
      const text = shareText();
      try {
        await navigator.clipboard.writeText(text);
        say('Résultat copié : collez-le dans votre topic.');
      } catch {
        const ta = document.createElement('textarea');
        ta.className = 'fallback';
        ta.readOnly = true;
        ta.value = text;
        statusEl.after(ta);
        ta.select();
        say('Copie automatique impossible : copiez le texte ci-dessous (Ctrl+C).');
      }
      return;
    }
    if (a === 'reset') {
      if (finished()) { say('Grille terminée : rien à effacer.'); return; }
      if (!resetArmed) {
        btn.textContent = 'Confirmer ?';
        resetArmed = setTimeout(() => { btn.textContent = 'Effacer mes erreurs'; resetArmed = null; }, 4000);
        return;
      }
      clearTimeout(resetArmed); resetArmed = null;
      btn.textContent = 'Effacer mes erreurs';
      // Seules les cases non validées sont effacées ; chrono, indices et vérifications sont conservés.
      const solved = solvedSet();
      const keep = new Set();
      for (const e of entries) if (solved.has(entryId(e))) e.cells.forEach((p) => keep.add(p));
      state.cells = state.cells.map((c, i) => (keep.has(i) ? c : ''));
      inputs.forEach((input, i) => { if (input) input.value = state.cells[i]; });
      touch();
      refreshLocks();
      say('Cases non validées effacées (chrono et pénalités conservés).');
    }
  });

  panel.querySelector('.daysel').addEventListener('change', (ev) => switchDay(ev.target.value));

  // Barre d'accents (mode strict) : clavier virtuel pour les claviers sans touches mortes ou sur mobile.
  panel.querySelectorAll('.accents button').forEach((btn) => {
    btn.addEventListener('mousedown', (ev) => ev.preventDefault()); // garde le focus dans la case
    btn.addEventListener('click', () => {
      if (finished()) return;
      if (currentIdx < 0 || inputs[currentIdx].readOnly) { say('Choisissez d’abord une case non validée.'); return; }
      enterLetters(currentIdx, normalizeInput(btn.dataset.ch, true));
    });
  });

  // ───────────────────────────── Ouverture / fermeture ─────────────────────────────
  function open(v) {
    panel.hidden = !v;
    [launch, fab].forEach((x) => x.setAttribute('aria-expanded', String(v)));
    if (v) {
      checkRollover();
      syncFromStorage();
      renderDayNav();
      if (!storageOk) say('Stockage local indisponible : votre progression ne sera pas sauvegardée.');
      choose(selected);
      panel.scrollTop = 0;
      startTimer();
    } else {
      if (learnEl) learnEl.hidden = true;
      stopTimer();
      (opener && opener.isConnected ? opener : launch.isConnected ? launch : fab).focus();
    }
  }
  let opener = null;
  [launch, fab].forEach((x) => x.addEventListener('click', () => { opener = x; open(panel.hidden); }));
  $('.close').addEventListener('click', () => open(false));
  // Les frappes dans le panneau ne doivent pas déclencher d'éventuels raccourcis d'autres scripts.
  panel.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); open(false); }
    ev.stopPropagation();
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !panel.hidden) open(false); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { save(); tickAt = null; } else { tickAt = Date.now(); syncFromStorage(); }
  });
  window.addEventListener('pagehide', save);
  window.addEventListener('storage', (ev) => { if (ev.key === KEY_DAY || ev.key === KEY_STATS) syncFromStorage(); });

  // ───────────────────────────── Intégration à la page du forum ─────────────────────────────
  // Deux boutons : un bouton « en ligne » placé dans la page, et un bouton flottant (bas gauche).
  // Emplacements du bouton en ligne, essayés dans l'ordre (le suivant est utilisé si le site rogne/masque le précédent) :
  //  1. à droite de la barre d'actions « ← Liste des sujets | ☆ 🔔 RSS ⚙ » (ou « Retour aux forums »),
  //  2. à la fin du fil d'Ariane (« Accueil / Tous les forums / Forum … / Topic … »),
  //  3. sous le fil d'Ariane, 4. à côté d'un titre « Forum … ».
  const t0 = Date.now();
  const inForums = /^\/forums(\/|\.htm)/.test(location.pathname);
  const titleText = (el) => {
    let t = '';
    el.childNodes.forEach((nd) => { if (nd !== launch) t += nd.textContent; });
    return t.replace(/\s+/g, ' ').trim();
  };
  const visibleEl = (el) => el.getClientRects().length > 0 && !el.closest('#cdj-panel');
  // Premier élément visible dont le texte est exactement l'un des libellés (quelle que soit la balise utilisée).
  function findByText(re) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let nd = walker.nextNode(); nd; nd = walker.nextNode()) {
      const el = nd.parentElement;
      if (el && re.test(nd.nodeValue.replace(/\s+/g, ' ').trim()) && visibleEl(el)) return el;
    }
    return null;
  }
  function findTitle() {
    const cands = [...document.querySelectorAll('h1,h2,[role="heading"]')]
      .filter((el) => visibleEl(el) && /^Forum\s+\S/i.test(titleText(el)));
    return cands.find((el) => el.tagName === 'H1') || cands[0] || null;
  }
  // Fil d'Ariane : plus proche ancêtre de « Tous les forums » dont le texte commence par « Accueil ».
  function findCrumbRoot() {
    let el = findByText(/^Tous les forums$/i);
    el = el && el.parentElement;
    for (let d = 0; el && d < 5; d++, el = el.parentElement) {
      if (/^Accueil/i.test(titleText(el)) && el.textContent.length < 600) return el;
    }
    return null;
  }
  // Barre d'actions : plus petit ancêtre du lien « Liste des sujets » / « Retour aux forums » qui contient
  // aussi la barre d'outils (≥ 3 liens ou boutons) et tient sur une ligne.
  function findActionRow() {
    let el = findByText(/^(Retour aux forums|Liste des sujets)$/i);
    for (let d = 0; el && d < 5 && el !== document.body; d++, el = el.parentElement) {
      if (el.querySelectorAll('a,button').length >= 3 && el.getBoundingClientRect().height <= 90) return el;
    }
    return null;
  }
  const STRATS = ['actions', 'crumb', 'crumb-after', 'heading'];
  let strat = 0;
  const place = {
    actions() {
      const row = findActionRow();
      if (!row) return false;
      launch.classList.remove('after');
      if (launch.parentElement !== row || row.lastElementChild !== launch) row.appendChild(launch);
      return true;
    },
    crumb() {
      const root = findCrumbRoot();
      if (!root) return false;
      const host = [...root.children].filter((c) => c !== launch && c.getClientRects().length > 0).pop() || root;
      launch.classList.remove('after');
      if (host === root) { if (launch.parentElement !== root) root.appendChild(launch); }
      else if (host.closest('a')) host.insertAdjacentElement('afterend', launch); // jamais de bouton à l'intérieur d'un lien
      else if (launch.parentElement !== host) host.appendChild(launch);
      return true;
    },
    'crumb-after'() {
      const root = findCrumbRoot();
      if (!root) return false;
      launch.classList.add('after');
      if (launch.previousElementSibling !== root) root.insertAdjacentElement('afterend', launch);
      return true;
    },
    heading() {
      const t = findTitle();
      if (!t) return false;
      launch.classList.remove('after');
      if (launch.parentElement !== t) t.appendChild(launch);
      return true;
    },
  };
  function attach() {
    for (let i = strat; i < STRATS.length; i++) {
      if (place[STRATS[i]]()) { strat = i; log('bouton placé :', STRATS[i], launch.parentElement); verifySoon(); return true; }
    }
    return false;
  }
  // Le bouton est-il rogné, masqué ou hors de l'écran à cause de son parent ?
  function isClipped() {
    if (!launch.isConnected) return false;
    const r = launch.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.right > document.documentElement.clientWidth + 1) return true;
    for (let el = launch.parentElement; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
      if (/(hidden|clip|auto|scroll)/.test(cs.overflowX + cs.overflowY)) {
        const a = el.getBoundingClientRect();
        if (r.right > a.right + 1 || r.left < a.left - 1 || r.bottom > a.bottom + 1 || r.top < a.top - 1) return true;
      }
    }
    return false;
  }
  function verifySoon() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!isClipped()) return;
      log('bouton rogné, emplacement suivant');
      launch.remove();
      if (strat < STRATS.length - 1) { strat++; ensure(); } else lastResort();
    }));
  }
  // Aucun emplacement utilisable : le bouton flottant prend le relais, même si l'utilisateur l'avait désactivé.
  function lastResort() {
    if (!inForums || fab.isConnected) return;
    document.body.append(fab);
    console.warn('[CDJ] Emplacement dans la page introuvable : bouton flottant utilisé.');
  }
  let nextTry = 0;
  function ensure() {
    if (!panel.isConnected && document.body) document.body.append(panel);
    if (!inForums || !document.body) return;
    if (FAB_PREF && !fab.isConnected) document.body.append(fab);
    if (launch.isConnected || Date.now() < nextTry) return;
    if (attach()) return;
    nextTry = Date.now() + 1500; // évite de rescanner la page à chaque mutation si rien n'est trouvé
    if (Date.now() - t0 >= 8000) lastResort();
  }
  let rz = 0;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (isClipped()) verifySoon(); }, 300); });
  let raf = 0;
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; ensure(); }); };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  setTimeout(ensure, 8200);

  // ───────────────────────────── Démarrage ─────────────────────────────
  buildBoard();
  renderMode();
  selected = order[0];
  choose(selected, { focus: false });
  refreshLocks();
  renderDayNav();
  renderTimer(); renderPenalties(); renderResult(); renderStats();
  ensure();
  log('prêt', { date, n, mots: entries.length, version: VERSION });
})();
