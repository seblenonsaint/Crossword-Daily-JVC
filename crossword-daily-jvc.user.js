// ==UserScript==
// @name         Crossword Daily JVC
// @namespace    https://jvscript.fr/
// @version      1.1.0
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
 * Crossword Daily JVC — v0.10.0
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
  const VERSION = '1.1.0';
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
      li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(e); } });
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
    if (solved.size === entries.length && !finished()) finish();
    renderControls();
    return solved;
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
