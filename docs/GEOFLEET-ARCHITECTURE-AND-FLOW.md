# GeoFleet — Architecture, flux de données et fonctionnalités géospatiales

## 1. Objectif du projet

GeoFleet est une application de démonstration de dispatch de livraison basée sur des données géographiques simulées.

Elle combine :

- PostgreSQL/PostGIS pour le stockage et les requêtes spatiales
- Apache Kafka pour le transport des événements en temps réel
- Apache Sedona/Spark pour les traitements géospatiaux distribués
- Next.js 16 et React pour les API et l'interface
- React Leaflet/OpenStreetMap pour l'affichage cartographique
- Prisma 7 pour une partie du modèle relationnel
- Docker Compose pour l'orchestration locale

Le projet montre :

- des chauffeurs simulés en mouvement
- des commandes actives et nouvelles commandes
- des zones de livraison
- des zones restreintes
- des affectations proposées aux chauffeurs
- des requêtes PostGIS réelles avec index GiST
- des événements entrants visibles en temps réel

## 2. Architecture générale

```mermaid
flowchart LR
    S[Seed TypeScript<br/>scripts/seed.ts] --> PG[(PostgreSQL + PostGIS)]

    P[Producer Node.js] --> K[Kafka]
    PG --> P

    K --> SP[Apache Sedona / Spark Streaming]
    PG --> SP
    SP --> PG
    SP --> K

    PG --> API[Route Handlers Next.js]
    K --> API
    API --> UI[React + Leaflet]

    UI -->|POST /api/orders| API
```

### 2.1 Flux statique

Au démarrage, `scripts/seed.ts` crée :

- une ville correspondant au couloir Casablanca–Mohammedia
- cinq zones de livraison
- quatre zones restreintes
- quatre entrepôts
- 15 000 clients
- 1 000 chauffeurs
- 2 500 commandes
- 150 000 traces GPS

Ces données sont persistées dans PostgreSQL/PostGIS. Elles constituent l'état initial de l'application.

### 2.2 Flux temps réel

```text
Producer Node.js
  -> positions des chauffeurs
  -> commandes existantes/nouvelles
  -> Kafka

Kafka
  -> driver.positions
  -> order.events
  -> zone.events
  -> dispatch.assignments

Apache Sedona
  -> position récente des chauffeurs
  -> événements d'entrée de zone
  -> affectations chauffeur/commande

PostgreSQL/PostGIS
  -> driver_positions_latest
  -> zone_events
  -> dispatch_assignments
  -> orders

Next.js SSE/API
  -> Dashboard React

React Leaflet
  -> marqueurs, zones, polygones, itinéraires et lignes d'affectation
```

## 3. Rôle des services

## 3.1 PostgreSQL/PostGIS

PostgreSQL stocke les données métier et PostGIS ajoute les types et fonctions géographiques.

Exemples de types :

- `Point` pour une position
- `Polygon` pour une zone
- `LineString` pour un itinéraire
- `geography` pour les distances réelles en mètres

Les colonnes géométriques sont ensuite utilisées par les requêtes PostGIS.

### Tables spatiales principales

| Table | Contenu spatial |
|---|---|
| `cities` | Polygone du couloir servi |
| `delivery_zones` | Polygones des zones de livraison |
| `restricted_areas` | Polygones restreints |
| `warehouses` | Points des entrepôts |
| `customers` | Points de livraison |
| `drivers` | Position initiale des chauffeurs |
| `orders` | Point de destination et itinéraire |
| `driver_gps_logs` | Historique des positions GPS |
| `driver_positions_latest` | Dernière position live |
| `zone_events` | Entrées de chauffeurs dans les zones |
| `dispatch_assignments` | Propositions d'affectation |

## 3.2 Prisma

Prisma 7 fournit le modèle relationnel et le client TypeScript.

Dans ce projet :

- les relations normales passent par le client Prisma
- les colonnes géométriques sont déclarées comme `Unsupported("geometry(..., 4326)")`
- les opérations géométriques passent directement par SQL paramétré avec `$queryRaw`
- le datasource URL est configuré dans `prisma7.config.ts`

Prisma ne remplace pas PostGIS pour les opérations spatiales.

## 3.3 Producer Node.js

Le Producer est situé dans `services/producer/src/index.ts`.

Il fournit :

- un serveur HTTP de contrôle sur le port `8090`
- une connexion PostgreSQL
- un producteur Kafka
- une simulation de déplacements
- la publication des commandes
- la publication des affectations vers Kafka si nécessaire

### Mouvements des chauffeurs

Le Producer charge les chauffeurs depuis PostgreSQL puis :

1. choisit une destination simulée proche
2. calcule la vitesse cible
3. calcule le cap
4. calcule la prochaine position
5. vérifie que la position reste sur terre
6. publie la position dans `driver.positions`

La vitesse, la direction et le statut sont ajoutés au message.

### Éviter la mer

Le simulateur possède une frontière terrestre simplifiée couvrant le couloir Casablanca–Mohammedia.

Une position est acceptée seulement si elle appartient au polygone terrestre. Sinon :

- le chauffeur reçoit une position terrestre de secours
- le mouvement actuel peut être rejeté
- une nouvelle cible terrestre est calculée

Cette frontière évite l'affichage des chauffeurs dans l'océan, mais reste une approximation simplifiée adaptée à la démonstration.

### Arrêt et démarrage

Le Producer expose des endpoints :

- `GET /status`
- `POST /start`
- `POST /stop`
- `POST /publish-order`

La variable `SPEED_FACTOR` accélère la simulation.

## 3.4 Kafka

Kafka transporte les événements entre les composants. Il ne fait pas les calculs géométriques.

### Topics

| Topic | Contenu |
|---|---|
| `driver.positions` | Position GPS, vitesse, direction et statut |
| `order.events` | Création ou mise à jour de commandes |
| `zone.events` | Entrée d'un chauffeur dans une zone |
| `dispatch.assignments` | Propositions d'affectation chauffeur/commande |

Les topics ont une partition unique ou plusieurs partitions selon Docker Compose, avec une réplication locale de un.

Kafka conserve temporairement les événements selon sa durée de rétention et permet :

- le rejeu
- le découplage des composants
- plusieurs consommateurs
- la tolérance aux pannes
- le traitement distribué

## 3.5 Apache Sedona / PySpark

Sedona est exécuté par les jobs Python dans `services/sedona/jobs/`.

Apache Sedona étend Apache Spark avec :

- des types géographiques
- des fonctions spatiales SQL
- des joins géographiques
- des opérations sur les points, polygones et lignes
- des traitements distribués en streaming

### Job des positions

Le fichier `positions_job.py` lit `driver.positions`.

```text
JSON Kafka
  -> DataFrame Spark
  -> ST_Point(lon, lat)
  -> SRID 4326
  -> mise à jour de la position récente
  -> détection des zones
  -> événement ENTER
```

Fonctions utilisées :

- `ST_Point` crée un point
- `ST_SetSRID(..., 4326)` affecte le système WGS 84
- `ST_Contains` vérifie qu'un point appartient à une zone
- `ST_AsEWKT` prépare la géométrie pour PostgreSQL
- `ST_GeomFromWKT` reconvertit les polygones chargés depuis JDBC

`ST_Contains(z.zone_geom, p.geom)` produit les événements d'entrée dans les zones.

Les dernières positions sont écrites dans `driver_positions_latest` avec un upsert JDBC. Une ligne existante est remplacée uniquement si son horodatage est plus récent.

### Job des affectations

Le fichier `dispatch_job.py` lit `order.events`.

Pour chaque nouvelle commande :

1. crée un point de retrait depuis `pickup_lat/pickup_lon`
2. lit les chauffeurs disponibles depuis PostgreSQL
3. crée leur point géographique
4. calcule `ST_DistanceSphere`
5. conserve les chauffeurs dans un rayon de 5 kilomètres
6. les classe par distance
7. conserve les trois premiers
8. écrit les propositions dans `dispatch_assignments`
9. publie les résultats dans `dispatch.assignments`

`ST_DistanceSphere` calcule une distance sphérique approximative entre deux points.

Dans l'état actuel, Sedona propose les affectations mais ne modifie pas automatiquement le statut de la commande ou du chauffeur.

## 4. Next.js

L'application Next.js utilise les Route Handlers sous `app/api/`.

### Chargement initial

```text
GET /api/map-data
  -> villes
  -> zones de livraison
  -> zones restreintes
  -> entrepôts
  -> clients
  -> chauffeurs
  -> commandes
  -> traces GPS
```

L'entité principale de l'interface charge toutes ces données dans `DispatchWorkspace`.

### Flux temps réel

```text
GET /api/stream/live
  -> positions live
  -> événements de zones
  -> affectations récentes
```

L'écran récupère les données via un stream/SSE côté Next.js ou par l'API live configurable.

## 5. Fonctionnalités géospatiales

## 5.1 Recherche des chauffeurs les plus proches — Q1

Opérateur principal : `<->`, opérateur de distance KNN de PostgreSQL/PostGIS.

```sql
ORDER BY d.current_location <-> w.location
LIMIT 3;
```

Fonctionnalités :

- filtre les chauffeurs disponibles
- utilise l'entrepôt comme origine
- utilise l'index GiST pour accélérer la recherche
- ajoute `ST_Distance(...::geography)` pour afficher la distance réelle

Résultat : les trois chauffeurs disponibles les plus proches.

## 5.2 Zone du client — Q2

Fonction principale : `ST_Contains`.

```sql
WHERE ST_Contains(zone.geom, point)
```

Utilisations :

- sélectionner un client
- cliquer n'importe quel point sur la carte
- trouver le polygone contenant le point
- afficher les frais de base du district
- empêcher les adresses hors corridor

## 5.3 Commandes dans un rayon — Q3

Fonction principale : `ST_DWithin`.

```sql
ST_DWithin(point::geography, warehouse::geography, rayon_metre)
```

Fonctionnalités :

- cercle/rayon autour d'un entrepôt
- recherche les points clients ou chauffeurs dans le rayon
- limite configurable de 1 à 5 kilomètres
- index GiST via la condition géographique

## 5.4 Alertes de zones restreintes — Q4

Fonction principale : `ST_Intersects`.

```sql
JOIN restricted_areas r
  ON ST_Intersects(o.delivery_route, r.geom)
```

Fonctionnalités :

- détecte si un itinéraire coupe une zone restreinte
- affiche la zone concernée
- affiche l'itinéraire en rouge
- vérifie seulement les restrictions actives

## 5.5 Agrégation par district — Q5

Fonctions principales :

- `ST_Within`
- `ST_Length(...::geography)`
- `COUNT`
- `AVG`

```sql
JOIN customers c ON ST_Within(c.address_point, z.geom)
```

Résultats :

- nombre de livraisons par zone
- longueur moyenne des itinéraires
- statistiques agrégées par district

## 5.6 Conversion GeoJSON

PostGIS convertit les géométries avec `ST_AsGeoJSON`.

Exemples :

- `ST_AsGeoJSON(boundary)` pour un polygone
- `ST_AsGeoJSON(location)` pour un point
- `ST_AsGeoJSON(delivery_route)` pour une ligne

Next.js transforme ensuite ces données en tableaux de coordonnées compatibles avec React Leaflet.

## 5.7 Itinéraires simulés

Les itinéraires ne sont pas calculés par une API routière réelle.

Ils sont créés avec `ST_MakeLine` :

```sql
ST_MakeLine(warehouse.location, customer.address_point)
```

Pour certaines commandes :

```text
entrepôt -> centroïde de zone restreinte -> client
```

Ils représentent donc des trajectoires de démonstration en ligne droite, pas les routes routières réelles.

## 5.8 Devis et création de commande

La fonctionnalité de nouvelle commande utilise plusieurs opérations spatiales.

### Devis

`POST /api/orders/quote` vérifie :

- existence de l'entrepôt
- distance maximale de 40 kilomètres
- appartenance au corridor via `ST_Contains`
- zone de livraison contenant la destination
- chauffeurs disponibles dans un rayon de 3 kilomètres via `ST_DWithin`
- commandes récemment créées dans la même zone

Le prix est calculé ainsi :

```text
distance_km = ST_Distance(entrepôt, destination) / 1000
base = frais de la zone, sinon 25 MAD
subtotal = base + distance_km × tarif
surge = 1 + sensibilité × demande / offre
surge = limité entre 1 et 2
total = subtotal × surge
```

### Création

`POST /api/orders` :

1. revalide le devis
2. vérifie ou crée un client anonyme
3. insère la commande
4. crée son point de livraison avec `ST_SetSRID(ST_MakePoint(...), 4326)`
5. crée son itinéraire avec `ST_MakeLine`
6. publie l'événement `CREATED` dans Kafka

## 6. Index géographiques GiST

Les index GiST accélèrent les relations spatiales.

Index principaux :

- `cities_boundary_gist_idx`
- `delivery_zones_geom_gist_idx`
- `restricted_areas_geom_gist_idx`
- `warehouses_location_gist_idx`
- `customers_address_point_gist_idx`
- `drivers_current_location_gist_idx`
- `orders_delivery_route_gist_idx`
- `driver_gps_logs_recorded_point_gist_idx`
- `driver_positions_latest_geom_gist_idx`

L'application peut activer ou désactiver les principaux index pour comparer :

- `Index Scan` avec GiST
- `Sequential Scan` sans GiST
- temps d'exécution réel
- nombre de lignes examinées

Les plans proviennent de `EXPLAIN (ANALYZE, FORMAT JSON)`.

## 7. Interface cartographique

`components/geofleet/MapCanvas.tsx` affiche :

- polygone du couloir
- zones de livraison
- zones restreintes
- entrepôts
- clients
- chauffeurs live
- traces GPS
- itinéraires actifs
- itinéraires conflictuels
- point sondé lors d'une requête Q2
- lignes entre entrepôts, commandes et affectations

Les chauffeurs live sont également regroupés en clusters lors des zooms éloignés.

## 8. API Next.js principales

| Endpoint | Méthode | Rôle |
|---|---|---|
| `/api/map-data` | GET | Charge les entités géographiques |
| `/api/index/status` | GET | Retourne l'état des index |
| `/api/index/toggle` | POST | Active/désactive les index |
| `/api/stream/live` | GET | Retourne les positions et événements live |
| `/api/stream/control` | GET/POST | Contrôle le Producer |
| `/api/live/drivers` | GET | Dernières positions des chauffeurs |
| `/api/live/zone-events` | GET | Événements d'entrée de zone |
| `/api/live/assignments` | GET | Affectations proposées |
| `/api/orders/quote` | POST | Calcule un prix |
| `/api/orders` | POST | Crée une nouvelle commande |
| `/api/queries/nearest-drivers` | GET | Requête KNN |
| `/api/queries/customer-zone` | GET | Recherche `ST_Contains` |
| `/api/queries/orders-radius` | GET | Recherche `ST_DWithin` |
| `/api/queries/restricted-alerts` | GET | Recherche `ST_Intersects` |
| `/api/queries/district-stats` | GET | Agrégation `ST_Within` |

## 9. Séquence complète d'une nouvelle commande

```mermaid
sequenceDiagram
    participant U as Utilisateur
    participant N as Next.js
    participant PG as PostgreSQL/PostGIS
    participant P as Producer Kafka
    participant K as Kafka
    participant S as Apache Sedona

    U->>N: Clique sur la carte ou choisit une destination
    N->>PG: POST /api/orders/quote
    PG-->>N: distance, zone, chauffeurs, surge, prix
    N-->>U: Affiche le devis

    U->>N: Confirme la commande
    N->>PG: Insert order + Point + LineString
    PG-->>N: orderId
    N->>P: POST /publish-order
    P->>K: Publie order.events

    K->>S: Consomme l'événement CREATED
    S->>PG: Recherche les chauffeurs disponibles
    S->>PG: ST_DistanceSphere, classement top 3
    PG-->>S: dispatch_assignments
    S->>K: Publie dispatch.assignments

    K->>N: Nouveau événement disponible
    N-->>U: Mise à jour de la carte et du panneau live
```

## 10. Séquence complète des positions live

```mermaid
sequenceDiagram
    participant P as Producer
    participant K as Kafka
    participant S as Sedona
    participant PG as PostgreSQL/PostGIS
    participant N as Next.js
    participant UI as Dashboard

    P->>P: Charge 1 000 chauffeurs
    P->>P: Calcule leurs prochaines positions terrestres
    P->>K: Publie driver.positions
    K->>S: Lit les messages en streaming
    S->>S: ST_Point(lon, lat)
    S->>PG: ST_Contains, détection de zone
    S->>PG: Upsert driver_positions_latest
    PG-->>N: Dernière position disponible
    N-->>UI: SSE/API live
    UI-->>UI: Mise à jour des marqueurs Leaflet
```

## 11. Configuration Docker

Docker Compose démarre :

- `db` : PostgreSQL/PostGIS sur `5435`
- `kafka` : broker Kafka sur `9095` depuis l'hôte
- `kafka-init` : création des topics
- `kafka-ui` : interface Kafka sur `8080`
- `producer` : simulateur sur `8090`
- `sedona` : jobs Spark streaming
- Next.js : application sur `3000`

## 12. Commandes importantes

```bash
npm run db:up
npm run db:migrate
npm run db:generate
npm run db:seed
npm run dev
npm run stream:up
npm run stream:producer
npm run stream:sedona
npm run stream:down
npm run typecheck
npm run build
```

Vérifier les positions live :

```bash
curl -s http://localhost:8090/status
curl -s http://localhost:3000/api/live/drivers
curl -s http://localhost:3000/api/stream/live
```

Vérifier les affectations :

```bash
curl -s "http://localhost:3000/api/live/assignments?limit=50"
```

## 13. Fonctions PostGIS et Sedona utilisées

| Fonction | Technologie | Utilisation |
|---|---|---|
| `ST_Point` | PostGIS/Sedona | Créer un point |
| `ST_SetSRID` | PostGIS/Sedona | Affecter SRID 4326 |
| `ST_MakeLine` | PostGIS | Construire un itinéraire |
| `ST_MakePoint` | PostGIS | Construire un point |
| `ST_AsGeoJSON` | PostGIS | Exporter vers Leaflet |
| `ST_Contains` | PostGIS/Sedona | Point dans une zone |
| `ST_Within` | PostGIS | Point dans un polygone |
| `ST_Intersects` | PostGIS | Route coupant une zone |
| `ST_DWithin` | PostGIS | Recherche par rayon |
| `ST_Distance` | PostGIS | Distance géographique |
| `ST_DistanceSphere` | Sedona | Distance sphérique pour l'affectation |
| `ST_Length` | PostGIS | Longueur d'un itinéraire |
| `ST_Expand` | PostGIS | Préfiltre géométrique |
| `ST_Centroid` | PostGIS | Point central d'une zone |
| `<->` | PostGIS | Recherche KNN avec GiST |

## 14. Limites actuelles

- les itinéraires ne sont pas des itinéraires routiers réels
- les routes sont des lignes droites ou des lignes avec un point intermédiaire
- la frontière terrestre est une approximation polygonale
- les affectations Sedona sont des propositions
- aucune mise à jour automatique du statut de commande après affectation n'est encore implémentée
- Sedona utilise `latest` par défaut pour Kafka, donc les anciens événements ne sont pas rejoués automatiquement
- les distances routières ne sont pas calculées par OSRM, Google Maps ou Mapbox

## 15. Résumé pédagogique

Le projet peut être présenté en quatre couches :

1. **PostgreSQL/PostGIS** conserve les entités et exécute les requêtes spatiales.
2. **Kafka** transporte les événements entre les simulateurs et les traitements.
3. **Sedona** transforme les flux en informations géospatiales distribuées.
4. **Next.js/Leaflet** expose les données et les affiche sur la carte.

Kafka transporte les mouvements. Sedona comprend leur signification spatiale. PostGIS stocke durablement les données et exécute les requêtes analytiques. Next.js les transforme en une interface temps réel.
