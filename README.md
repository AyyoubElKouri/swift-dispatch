# GeoFleet

GeoFleet is a single-screen dispatch dashboard backed by PostgreSQL and PostGIS. It includes five live spatial queries, a GeoJSON map API, GiST index controls, and query-plan timing from PostgreSQL.

## Requirements

- Node.js 24 or newer
- npm
- Docker with Compose

## Local setup

```bash
cp .env.example .env
npm install
npm run db:up
npm run db:migrate
npm run db:generate
npm run db:seed
npm run dev
```

The local PostGIS service listens on port `5435`. `DATABASE_URL` is read from `.env`; do not expose it to the browser.

## Seed data

`npm run db:seed` inserts the Casablanca–Mohammedia corridor, five delivery zones, four restricted areas and warehouses, 15,000 customers, 1,000 drivers, 2,500 orders, and 150,000 GPS logs. The script uses stable IDs and upserts its own records, so rerunning it refreshes the same sample data without truncating unrelated rows.

## Démo streaming

### Architecture

```
producer (services/producer) ──▶ Kafka ──▶ Sedona ──▶ PostGIS ──▶ SSE ──▶ Dashboard
        │                          │          │           │          │
        │                          │          │           │          └─ /api/stream/live (Next.js)
        │                          │          │           └─ driver_positions_latest, dispatch_assignments, zone_events
        │                          │          └─ jobs/positions_job.py, jobs/dispatch_job.py
        │                          └─ topics: driver.positions, order.events, dispatch.assignments, zone.events
        └─ simulateur de positions + POST /publish-order (appelé par POST /api/orders)
```

Le producer rejoue les commandes existantes et déplace 1 000 chauffeurs. Sedona consomme
les événements, calcule les 3 chauffeurs les plus proches de chaque entrepôt et écrit ses
résultats dans PostGIS. Next.js les relit (`/api/stream/live`, SSE) et le dashboard les
affiche sur la carte et dans les panneaux « Temps réel » / « Nouvelle commande ».
La création d'une commande passe par `POST /api/orders` (Next.js) : insertion dans PostGIS,
puis appel HTTP `POST /publish-order` sur le producer qui publie un événement `CREATED`.
Le producer assigne ensuite automatiquement le meilleur chauffeur éligible du top 3
(`AUTO_ASSIGN=true` par défaut) et pilote son cycle de vie jusqu'à la livraison.

### Lancement

```bash
cp .env.example .env      # si .env n'existe pas
npm install               # première fois (postinstall génère le client Prisma)
npm run stream:up         # PostGIS + Kafka + Kafka UI + producer + Sedona
npm run dev               # dashboard sur http://localhost:3000

# démarrer le rejeu (AUTO_START=false par défaut)
curl -X POST http://localhost:8090/start
```

Base vierge uniquement (volume Docker vide) :

```bash
npm run db:migrate
npm run db:generate
npm run db:seed
```

### Arrêt

```bash
curl -X POST http://localhost:8090/stop   # arrête le rejeu, garde la stack
npm run stream:down                      # docker compose down (conserve les volumes)
docker compose down -v                   # supprime aussi les données (repart de zéro)
```

### Ports

| Service | Port |
|---|---|
| PostGIS | `5435` |
| Kafka (depuis l'hôte) | `9095` (`9092` en interne Docker) |
| Kafka UI | `8080` |
| Producer (contrôle HTTP) | `8090` |
| Dashboard Next.js | `3000` |

### Variables `.env` importantes

- `SPEED_FACTOR` : accélération de la simulation. `tickMs = max(500, 3000 / SPEED_FACTOR)`
  et `SIM_DT_S = tickMs / 1000 × SPEED_FACTOR` (à 5 : un tick de 600 ms simule 3 s).
- `ORDERS_PER_SEC` : débit de rejeu des commandes existantes (défaut `0.2`, soit ~12 commandes/min).
- `TARIF_KM` : prix au kilomètre en MAD (défaut `3`).
- `SURGE_SENSITIVITY` : poids de la demande récente sur le surge (défaut `10`).
- Également utiles : `DATABASE_URL`, `KAFKA_BROKERS`, `PRODUCER_URL`, `PRODUCER_LOOP`, `PRODUCER_AUTO_START`.
- `AUTO_ASSIGN` : assignation automatique du meilleur chauffeur éligible du top 3 Sedona
  aux nouvelles commandes (défaut `true`, désactivable ; voir ci-dessous).

### Formule du prix

```
distance_km = ST_Distance(entrepôt::geography, arrivée::geography) / 1000
base        = base_fee de la zone de livraison contenant l'arrivée, sinon 25 MAD
offre       = chauffeurs AVAILABLE à moins de 3 km de l'arrivée
demande     = commandes PENDING créées depuis 10 min dans la zone d'arrivée
surge       = clamp(1 + SURGE_SENSITIVITY × demande / max(1, offre), 1.0, 2.0)   (1.0 si demande = 0)
total       = (base + distance_km × TARIF_KM) × surge
```

### Points de vérification

```bash
# état du producer
curl -s http://localhost:8090/status

# fraîcheur des positions (< 10 s) et débit des affectations (~33 lignes/min)
docker compose exec db psql -U postgres -d swift_dispatch -c \
  "select now()-max(recorded_at) as lag from driver_positions_latest;
   select count(*) from dispatch_assignments where recorded_at > now() - interval '1 minute';"

# devis puis création d'une commande
curl -s -X POST http://localhost:3000/api/orders/quote -H 'Content-Type: application/json' \
  -d '{"warehouseId":930001,"dropoffLat":33.595,"dropoffLon":-7.618}'
curl -s -X POST http://localhost:3000/api/orders -H 'Content-Type: application/json' \
  -d '{"warehouseId":930001,"dropoffLat":33.595,"dropoffLon":-7.618}'

# top 3 Sedona pour la commande créée
curl -s "http://localhost:3000/api/live/assignments?orderId=<id>"

# cycle de vie (Niveau 2) : statut + chauffeur assigné
curl -s http://localhost:3000/api/orders/<id>
# assignation manuelle (secours si AUTO_ASSIGN=false)
curl -s -X POST http://localhost:3000/api/orders/<id>/assign
```

Kafka UI (`http://localhost:8080`) permet de vérifier les topics `driver.positions`,
`order.events`, `dispatch.assignments` et `zone.events`.

### Cycle de vie d'une commande (Niveau 2)

Dès que Sedona a publié le top 3 d'une commande récente, le producer assigne le
meilleur chauffeur **éligible** (rang 1, sinon 2 puis 3 : libre, position `AVAILABLE`,
sans autre commande active) : la commande passe à `ASSIGNED` (`assigned_at` renseigné,
`drivers.status = BUSY`). Le chauffeur roule ensuite réellement vers l'entrepôt
(`PICKED_UP` sur place), puis vers le client (`IN_TRANSIT` → `DELIVERED`,
`delivered_at` renseigné, chauffeur repassé `AVAILABLE`). Le statut est visible en
direct dans le panneau « Temps réel » et sur la carte ; `POST /api/orders/<id>/assign`
permet la même assignation manuellement.

### Limites connues

- Le cycle de vie ne concerne que les commandes ayant un `assigned_at` (nouvelles
  commandes assignées automatiquement ou manuellement) ; les commandes historiques
  du seed gardent leur statut initial.
- Les distances sont à vol d'oiseau (`ST_Distance` sur geography, `ST_DistanceSphere`
  côté Sedona), pas des itinéraires routiers.
- Les checkpoints Sedona vivent dans un volume Docker : à réinitialiser si le format des
  événements change.

## API

- `GET /api/map-data` returns GeoJSON geometries and the entities used by the map.
- `GET /api/index/status` reports the six benchmark GiST indexes.
- `POST /api/index/toggle` accepts `{ "enabled": true }` or `{ "enabled": false }`.
- `GET /api/queries/nearest-drivers?warehouseId=930001`
- `GET /api/queries/customer-zone?customerId=940001` or `?lat=33.607&lon=-7.562`
- `GET /api/queries/orders-radius?warehouseId=930001&radiusKm=2.5`
- `GET /api/queries/restricted-alerts`
- `GET /api/queries/district-stats`

Each query endpoint returns result data and actual `EXPLAIN (ANALYZE, FORMAT JSON)` timing and scan-plan metrics. The GiST switch creates or drops the six benchmark indexes and runs `ANALYZE`; use it only in a development or benchmark database because dropping those indexes affects all database clients. The indexes are also declared in `schema.prisma`, so restore them with the switch before running Prisma migrations after benchmarking.

## Useful commands

- `npm run typecheck`
- `npm run build`
- `npm run db:studio`
- `npm run db:down` (keeps the database volume)
