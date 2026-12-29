# Zeste Mobile — Caisse & stocks pour salons et marchés

Version **mobile** du logiciel Windows Zeste : une **PWA** (application web
installable) qui fonctionne **100 % hors-ligne** sur Android et iPhone, sans
Play Store ni App Store.

Mêmes fonctionnalités que le logiciel de bureau, même interface :

- Connexion par mot de passe (initial : `admin123`, à changer dans Admin → Sécurité)
- Salons (création, sélection, suppression, photo) et **duplication** : même
  sélection d'articles et mêmes seuils, stock de départ au choix (restant,
  initial ou vide)
- Vente avec panier : normale, dégustation (par 0.5), offert, **carton**
- **Ajout en un geste** : un appui sur un article ajoute 1 unité au panier
  (pastille du nombre au panier sur la carte) ; appui long, clic droit ou
  bouton « ⋯ » pour la fenêtre complète (dégustation, carton, quantité,
  remise). La quantité se modifie dans le panier (+ / −, dans la limite du
  stock), sauf sur une ligne remisée en € ou au prix fixé
- **Barre du panier** : quand le panier est plus bas que l'écran, le nombre
  d'articles et le total restent affichés au-dessus des onglets ; un appui mène
  au paiement
- **Remises** en %, en €, ou par le **prix final** (on saisit ce que le client
  paie, la remise est calculée) sur un article et/ou sur tout le ticket.
  Après une remise en % ou en €, le prix obtenu s'affiche avec des prix ronds
  proposés (15.27 € → 15.20 € ou 15.00 €, en un appui) ou « Autre prix »
- **TVA** : taux par article (20 % par défaut, ou 5,5 %), prix saisis TTC. Le
  taux est figé sur chaque vente ; le reçu, le Récap, le Z et l'export Excel
  donnent la TVA collectée par taux (HT, TVA, TTC)
- **Tickets** numérotés par salon : reçu à partager ou imprimer / PDF,
  annulation du ticket entier (stock restauré, ticket gardé « annulé »)
- Paiement Espèces (rendu monnaie), CB, Chèque, **Mixte** (validations bloquantes)
- **Son et vibration à la validation** : deux notes qui montent et une
  vibration brève pour une vente enregistrée, deux notes graves et trois
  secousses pour une vente refusée. Réglable par téléphone (Admin → Données,
  avec un bouton « Tester »). L'iPhone ne permet pas aux apps web de vibrer :
  le son seul y fait le retour, coupé par le mode silencieux
- Récap : CA global / par mode, compteurs, liste par ticket (les lignes saisies
  sur le PC restent supprimables à l'unité) ;
  le filtre par date recalcule les totaux de la journée
- **Tableau de bord** (onglet Bilan), sur toutes les dates ou une journée :
  chiffre d'affaires, tickets, ticket moyen, articles par ticket, remises ;
  meilleures ventes (par CA ou par quantité, part du CA) ; ventes par heure
  avec l'heure la plus forte ; CA et tickets par jour ; dégustations et
  offerts valorisés au prix de vente (le prix d'achat n'est pas connu)
- **Comparaison des salons** (Bilan → Comparer les salons) : salons classés par
  CA total, CA par jour de vente ou ticket moyen, avec tickets, meilleur article
  et valeur des dégustations. Prix du stand et prix d'achat non déduits
- **Z de caisse** (Récap → Z du jour) : rapport de fin de journée (CA par mode,
  détail par article, caisse espèces), à partager ou imprimer / enregistrer en
  PDF. Récapitulatif non certifié (pas une caisse NF525)
- Stocks en temps réel, barres de progression colorées
- **Filtres par catégorie** dans l'écran de vente (catégorie saisie sur l'article),
  combinables avec la recherche
- **Alertes de stock bas** : seuil réglable par article et par salon (5 par
  défaut, Stocks → Modifier), filtre « Stock bas », alerte après une vente qui
  fait passer un article sous son seuil
- Fond de caisse journalier ; les jours avec des espèces encaissées mais sans fond
  saisi sont signalés
- **Comptage de caisse** en fin de journée (Caisse → Compter la caisse) :
  billets et pièces, total compté, écart avec le solde théorique
  (excédent / manquant), repris dans le Z de caisse
- **Récap paginé** : 50 entrées à la fois (« Afficher les suivantes »), même
  pour un salon de plusieurs milliers de tickets
- **Export Excel** (3 onglets du desktop ; l'onglet des ventes a en plus les
  colonnes TVA (%), HT et TVA, et la TVA collectée par taux), plus un onglet
  **Tickets** : une ligne par ticket avec articles, montant brut, remises
  (articles et ticket), total TTC et HT, TVA par taux, mode de paiement,
  répartition espèces / CB / chèque, montant remis et rendu ; tickets annulés
  en gris, ligne de totaux hors annulés
- Photos des articles et salons
- **Import du catalogue** (Admin → Articles → Importer) depuis un fichier
  Excel (.xlsx) ou CSV, avec aperçu avant import : colonnes Nom, Prix,
  Catégorie, Carton, Prix carton, TVA (20 ou 5,5), Stock (titres reconnus dans n'importe quel
  ordre, synonymes acceptés). Les articles existants sont reconnus à leur nom ;
  une case vide ne change rien. **Exporter** donne le catalogue au même format

## Comment ça marche (architecture)

Le backend Flask/Python du desktop ne peut pas tourner sur un téléphone. Il a
été réécrit en JavaScript :

- **Interface** : React + Tailwind, reprise à l'identique du desktop
- **Base de données** : SQLite compilé en WebAssembly (`sql.js`), **même schéma
  que `zeste.db`**, persistée dans le stockage du navigateur (IndexedDB)
- **Photos** : rangées à part dans IndexedDB (la base ne garde qu'un marqueur),
  pour que la base réécrite à chaque vente reste légère. L'export `.db`
  réinjecte les images : le fichier reste identique à celui du desktop
- **Logique métier** : `src/db/operations.js` — portage fidèle de
  `backend/app.py` (validations serveur, transactions, prorata mixte…)
- **Hors-ligne** : service worker qui précache toute l'application ; après la
  première ouverture, plus aucun réseau n'est nécessaire
- **Mots de passe** : hachage compatible werkzeug (scrypt + pbkdf2) — une base
  venant du PC garde son mot de passe, et inversement

## Échange de données avec le PC

Dans **Admin → 💾 Données** :

- **Exporter la base (.db)** : produit un fichier SQLite standard. Sur le PC,
  remplacez `zeste.db` à côté de `Zeste.exe` par ce fichier : le logiciel
  Windows l'ouvre directement.
- **Importer une base (.db)** : chargez le `zeste.db` du PC pour repartir
  sur le téléphone avec les mêmes produits/stocks/ventes.
- **Sauvegardes automatiques** : une copie à chaque ouverture (les 5 dernières
  + une par jour sur 14 jours),
  restaurables en un clic — l'équivalent du dossier `backups/` du desktop.
  Les sauvegardes ne contiennent pas les photos : en restaurer une garde les
  photos actuelles. L'export `.db`, lui, contient tout.

- **Stockage plein** : une vente qui ne peut pas être enregistrée est refusée
  avec un message, le panier est gardé et rien n'est compté ; la valider de
  nouveau ne la double pas. L'app s'ouvre quand même, pour pouvoir exporter.
- **Une seule fenêtre à la fois** : l'app installée et un onglet du navigateur
  partagent la même base. La deuxième ouverture propose « Utiliser ici », et la
  première se met en pause.
- **Base illisible à l'ouverture** : l'app propose la sauvegarde automatique
  saine la plus récente.
- **Import** : le fichier est vérifié en entier avant de remplacer les données.

Les taux de TVA des articles sont propres au mobile (le logiciel Windows ne
les connaît pas) : une base importée du PC met tous les articles à 20 %, à
corriger dans Admin → Articles pour ceux à 5,5 %.

⚠️ Il n'y a **pas de synchronisation automatique** : chaque appareil a sa
propre base. Pour un salon donné, tenez la caisse sur **un seul appareil**,
puis rapatriez le fichier `.db` sur le PC.

## Installer sur le téléphone

L'application est déployée sur GitHub Pages :

**https://simon-brocas.github.io/viticole-mobile/**

> L'URL garde le nom du dépôt (`viticole-mobile`) volontairement : la changer
> casserait les applications déjà installées sur les téléphones. Seul le nom
> affiché de l'app a changé.

Sur le téléphone :

- **Android (Chrome)** : ouvrir l'URL → menu ⋮ → **« Installer l'application »**
- **iPhone (Safari)** : ouvrir l'URL → Partager → **« Sur l'écran d'accueil »**

L'icône apparaît comme une vraie app, en plein écran, et fonctionne ensuite
sans réseau.

**Mises à jour** : l'app cherche une nouvelle version à l'ouverture, à chaque
retour à l'écran et toutes les heures (avec internet). Une nouvelle version
s'installe seule et l'app se recharge, le panier en cours est conservé ; elle
attend qu'aucune fenêtre ni saisie ne soit en cours. La version installée
(date et commit) est affichée dans **Admin → Données**, avec un bouton
« Rechercher une mise à jour ». Chaque personne qui installe l'app a **sa propre base locale** —
l'hébergeur ne voit jamais les données, tout reste sur le téléphone.

💡 Conseil : après chaque salon, faites **Admin → Données → Exporter** pour
mettre le fichier à l'abri (le stockage d'un navigateur peut être effacé si on
« vide les données de navigation », surtout sur iPhone).

L'app le rappelle d'elle-même : à l'ouverture de la vente quand des ventes
d'un jour passé n'ont jamais été exportées (« Plus tard » reporte au
lendemain), et dans le Récap et le Z du jour quand des ventes du salon restent
à exporter, avec un message appuyé le dernier jour du salon (date de fin).
La date du dernier export est affichée dans Admin → Données. Un partage
annulé ne compte pas comme un export.

## Mettre à jour l'application déployée

**Automatique** : chaque modification de `main` (la fusion d'une pull
request) est mise en ligne par GitHub dès que les tests sont verts (workflow
« Tests », étape « deploiement »). Rien à lancer à la main ; si un test
échoue, rien n'est déployé.

À la main, si besoin (depuis un ordinateur avec accès au dépôt) :

```
npm run deploy
```

(tests métier, build, puis push sur la branche `gh-pages` ; le déploiement
est annulé si un test échoue). L'app installée sur les téléphones se met à jour
d'elle-même : à l'ouverture, au retour à l'écran et toutes les heures, avec
internet.

## Tests automatiques

À chaque pull request et à chaque modification de `main`, GitHub lance
(onglet **Actions**, workflow « Tests ») :

1. les **tests métier** (`npm test`) ;
2. le **build** de production ;
3. les **tests navigateur** (`test/e2e/`) : l'app construite est ouverte dans
   Chromium sur un écran de téléphone et chaque parcours est rejoué (vente,
   ajout en un geste, son et vibration, tableau de bord, tickets et remises, TVA et remise par le prix, mises à
   jour, rappel d'export, fiabilité des données, Récap paginé, Z et
   comptage, photos, catégories et stock bas, duplication et import du
   catalogue).

En cas d'échec, les captures d'écran sont jointes au résultat
(« captures-echec »). Mieux vaut attendre que la pull request soit verte avant
de la fusionner et de déployer.

## Développement

Prérequis : Node.js 22.12+

```
npm install
npm run dev       # http://127.0.0.1:3000
npm test          # tests métier et classeur Excel (sous Node)
npm run test:e2e  # build + tests navigateur (Playwright / Chromium)
npm run test:e2e -- tickets   # un seul scénario (nom de fichier de test/e2e/scenarios)
node test/import-desktop-db.mjs <viticole.db>   # ouvre une base du logiciel Windows
npm run icons     # régénère les icônes PWA (public/)
npm run build     # build de production dans build/
```

## Structure

```
src/
  api.js              Même interface que le desktop, mais 100 % locale
  verrou.js           Une seule fenêtre de l'app ouverte à la fois
  excel.js            Export Excel 4 onglets (exceljs)
  db/
    operations.js     Logique métier (portage de app.py) — testable sous Node
    database.js       sql.js + persistance IndexedDB + sauvegardes
    auth.js           Hachage compatible werkzeug (scrypt / pbkdf2)
  pages/              Login, Salons, SaisieVente, Recap, Stocks, Caisse, Admin
  components/         Layout (safe-area), Modal
test/                 smoke.mjs (tests métier), excel-check.mjs, import-desktop-db.mjs
  e2e/                tests navigateur : lancer.mjs, bases d'exemple, scenarios/
.github/workflows/    tests.yml (tests automatiques sur GitHub)
```
