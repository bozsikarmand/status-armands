[English](README.md) · **Magyar**

# status.armands.dev

Egy [vivace](https://github.com/bozsikarmand/vivace)-példány, amely az armands-oldalak élő elérhetőségét mutatja:
<https://status.armands.dev>.

## Állapot

2026 novembere óta aktív. Az oldal kétnyelvű (alapból magyar, angolra
váltható), és van világos/sötét kapcsolója, amely alapértelmezésként a
rendszerbeállítást követi. Az ellenőrző job a korábbi `uptime` repóból került
ide, így a szolgáltatáslista csak egy helyen létezik.

## Mit figyel

A szolgáltatáslista a `status.yml`-ben van (ez az egyetlen forrás az oldal és
az ellenőrző számára is). Jelenleg tizenegy szolgáltatást tartalmaz, mindegyiket
15 percenként ellenőrzi: armands.dev, armands.site, armands.blog, armands.cv,
neumann.armands.dev, bar.armands.dev, labs.armands.dev,
kesesfigyelo.armands.dev (Késésfigyelő), a Késésfigyelő Laravel- és Oracle
APEX-demója (az APEX-ellenőrzés sütikkel követi az átirányításokat,
`cookies: true`, mert az APEX addig irányít tovább, amíg vissza nem kapja a
munkamenet-sütijét) és a gtfsrt-delays gyűjtő
állapotvégpontja (gtfsrt.armands.dev/healthz), amely hibát jelez, ha 5 perce
nem került új perc az adatbázisba. Az előzményeket 90 napig őrzi.

## Bírálóknak

Ez a repó **telepítési overlay**, nem alkalmazás: a státuszoldal kódja a
[vivace](https://github.com/bozsikarmand/vivace) repóban van (itt a
`vendor/vivace` git-almodulként rögzítve). Ez a repó csak a példányhoz tartozó
fájlokat hordozza: `status.yml` (a figyelt oldalak), `web/theme.css` (a skin),
`wrangler.toml` (Cloudflare Worker + D1-kötés), a telepítő szkript, valamint a
független ellenőrző, a `tools/check-and-push.mjs`, amelyet egy ütemezett
GitHub Actions-workflow futtat 15 percenként.

Helyi futtatás – Cloudflare-fiók nélkül, Node.js 22.13+:

```bash
git clone --recurse-submodules https://github.com/bozsikarmand/status-armands.git
cd status-armands
npm ci
npm test            # ellenőrző hamis célpontokkal + hamis ingest-végponttal
npm run local       # overlay ráfésülése a vendor/vivace-ra a .build/-ben, kb. 90 napnyi demó-előzmény, kiszolgálás a :8787-en
```

Nyisd meg a <http://localhost:8787> címet (másik port: `PORT=8790 npm run
local`). A helyi szerver a vivace Node-adapterét futtatja kikapcsolt
ütemezővel – akárcsak élesben, ahol az ellenőrzések csak a `POST /api/ingest`
végponton érkeznek. Ha a listában szereplő oldalak valódi ellenőrzését akarod a
helyi oldalra küldeni (B mód), egy második terminálban:

```bash
npm run check                                   # csak ellenőrzés, a payload kiírása (--dry-run)
INGEST_URL=http://localhost:8787/api/ingest INGEST_TOKEN=local-dev-token \
  node tools/check-and-push.mjs                 # ellenőrzés és beküldés a helyi szervernek
```

A `local-dev-token` csak az `npm run local` alapértéke; az `INGEST_TOKEN`
beállításával felülírható. Ha `--recurse-submodules` nélkül klónoztál, futtasd
a `git submodule update --init` parancsot, vagy állítsd a `VIVACE_DIR` változót
bármely vivace-checkoutra (tartalékként a `../vivace` szolgál, mint a
`deploy.sh`-ban).

## A repó felépítése

| Útvonal | Tartalom |
|---|---|
| `status.yml` | Oldalbeállítások, színtokenek és a figyelt szolgáltatások |
| `incidents/` | Incidensbejegyzések (Markdown front matterrel); egyelőre üres |
| `web/theme.css` | A skin |
| `wrangler.toml` | `armands-status` Cloudflare Worker, D1-kötés, egyedi domain; nincs cron trigger |
| `deploy.sh` | Az overlayt egy vivace-checkoutra fésüli a `.build/`-ben, majd telepít |
| `tools/check-and-push.mjs` | Független ellenőrző, a GitHub Actions futtatja |
| `tools/local.mjs` | Helyi futtatás a vivace Node-szerverén (`npm run local`) |
| `test/` | `node:test` tesztek az ellenőrzőhöz |
| `vendor/vivace` | A vivace, git-almodulként rögzítve |
| `.github/workflows/check.yml` | Ütemezett `check` workflow (15 percenként) |
| `.gitlab-ci.yml` | Ugyanez az ellenőrzés, csak kézi futtatásra |

## Éles üzem

- **Megjelenítés + tárolás:** Cloudflare Worker (`armands-status`) + D1 – ebből a repóból telepítve a `./deploy.sh` segítségével.
- **Mérés:** független – egy ütemezett GitHub Actions-workflow **ebben a repóban** (`.github/workflows/check.yml` → `tools/check-and-push.mjs`, 15 percenként) beolvassa a `status.yml`-t, és az eredményeket a `POST /api/ingest` végpontra küldi. Cloudflare-cron szándékosan nincs: az ellenőrzés az oldalt kiszolgáló infrastruktúrán kívül fut.
- **Az ellenőrző működése:** szolgáltatásonként egy `GET` (alapból 10 s időkorlát, `expect_status` 200, ha nincs más megadva), majd egyetlen kötegelt POST bearer tokennel. A `cookies: true` sütikkel követi az átirányításokat (pl. APEX-hez). Sikertelen ellenőrzésnél a futás elbukik, így a GitHub e-mailben riaszt; a sikertelen beküldés csak figyelmeztetés.
- **Miért GitHub Actions:** nyilvános repóban az Actions-percek ingyenesek. A GitLab.com ingyenes kerete (havi 400 perc) nem bírna el 15 perces ütemezést, ezért a GitLab-job csak kézi futtatásra maradt. A figyelt zónákon a Cloudflare Bot Fight Mode ki van kapcsolva: ingyenes csomagon nem lehet kivételt adni alóla, és az Actions-futókat megállította (minden ellenőrzés 403-at kapott).
- **Repó-secretek** (csak a nevek): `INGEST_URL`, `INGEST_TOKEN`. A workflow ütemezésre fut, vagy kézzel (`workflow_dispatch`).

## Beállítás (első futtatás)

```bash
# 1. adatbázis
npx wrangler d1 create armands-status     # a database_id-t másold a wrangler.toml-ba
npx wrangler d1 execute armands-status --remote --file=vendor/vivace/schema.sql   # a schema.sql a vivace submodule-ból jön

# 2. token az ellenőrzőhöz (ugyanaz az érték, mint a repó INGEST_TOKEN GitHub-secretje)
npx wrangler secret put INGEST_TOKEN

# 3. telepítés (az egyedi domainhez a status.armands.dev DNS-ének Cloudflare-en kell lennie)
./deploy.sh
```

## Mindennapi teendők

- Szolgáltatás hozzáadása/eltávolítása → `status.yml` szerkesztése, majd `./deploy.sh`.
- Incidens bejelentése → Markdown-fájl az `incidents/` mappába (a front matter formátuma a vivace [`docs/config-reference.md`](https://github.com/bozsikarmand/vivace/blob/main/docs/config-reference.md) fájljában), majd `./deploy.sh`.
- A megjelenés módosítása → `web/theme.css` szerkesztése, majd `./deploy.sh`.

- Az ellenőrző próbafuttatása → `npm run check` (kiírja az eredményeket és a payloadot, sosem küld POST-ot).

A `./deploy.sh` a szomszédos `../vivace` checkoutot használja (felülírható a
`VIVACE_DIR` változóval, pl. `VIVACE_DIR=vendor/vivace ./deploy.sh`). A
`.build/` mappa a vivace magjának és ennek az overlaynek eldobható
összefésülése, amelyet a `deploy.sh` és az `npm run local` is használ; a git
figyelmen kívül hagyja.

## Licenc

A repóban nincs licencfájl. Maga a vivace [MIT](https://github.com/bozsikarmand/vivace/blob/main/LICENSE) licencű.

## Szerző

Bozsik Armand Viktor
