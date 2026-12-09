# CityFix

Sistem za prijavljivanje komunalnih problema u gradu.

**Tehnologije (odluka iz SP-02):** React (Vite) · Node.js (Express) · SQLite (ugrađen u Node.js, ništa se posebno ne instalira)

## Struktura projekta

```
cityfix/
├── client/              React aplikacija (ono što korisnik vidi)
│   └── src/
│       ├── App.jsx      početna strana
│       └── main.jsx
├── server/              Node.js API i baza
│   ├── src/
│   │   ├── index.js     server i rute (/api/...)
│   │   └── db/
│   │       ├── schema.sql   model baze (EN-02)
│   │       ├── seed.js      početni podaci (EN-03)
│   │       ├── reset.js     brisanje i ponovno pravljenje baze
│   │       └── index.js     konekcija ka bazi
│   └── data/            lokalna baza (ne ide na Git)
└── CONTRIBUTING.md      pravila rada u timu
```

## Postavljanje na GitHub (radi jedan član tima, jednom)

1. Na GitHubu napravite prazan repozitorijum `cityfix` i dodajte ostale članove kao saradnike (Settings → Collaborators).
2. U folderu `cityfix`:
```bash
git init -b main
git add .
git commit -m "EN-01, EN-02, EN-03: početna struktura projekta, model baze i početni podaci"
git remote add origin https://github.com/KORISNIK/cityfix.git
git push -u origin main
```
3. Ostali članovi: `git clone https://github.com/KORISNIK/cityfix.git`

## Pokretanje (prvi put)

Potreban je **Node.js 22.13 ili noviji**, preporuka je Node.js 24 LTS sa https://nodejs.org (proverite sa `node -v`).

**1. Server** (terminal 1):
```bash
cd server
npm install
cp .env.example .env      # na Windowsu: copy .env.example .env
npm run db:seed           # pravi bazu i unosi početne podatke
npm run dev               # http://localhost:3001
```

**2. Klijent** (terminal 2):
```bash
cd client
npm install
npm run dev               # http://localhost:5173
```

Otvorite http://localhost:5173. Treba da piše „Baza: povezana” i da se vidi lista kategorija.

## Korisne komande (u folderu `server`)

| Komanda | Šta radi |
|---|---|
| `npm run dev` | Pokreće server i restartuje ga pri svakoj izmeni koda |
| `npm run db:seed` | Unosi početne podatke (može više puta, ne duplira) |
| `npm run db:reset` | **Briše lokalnu bazu** i pravi je ponovo; koristiti posle izmene `schema.sql` |

## Test nalozi (samo za razvoj)

| Uloga | Korisničko ime | Lozinka |
|---|---|---|
| Administrator | `admin` | `admin123` |
| Komunalni službenik | `sluzbenik` | `sluzbenik123` |
| Građanin | `gradjanin` | `gradjanin123` |

Lozinke su u bazi sačuvane kao hash (bcrypt), nikad kao običan tekst.

## Model baze (EN-02)

| Tabela | Za šta služi | Priče |
|---|---|---|
| `korisnik` | Nalozi sa ulogom GRADJANIN, SLUZBENIK ili ADMIN | US-01, US-10, US-16 |
| `kategorija` | Kategorije problema | US-02, US-17 |
| `sluzba` | Nadležne službe | US-12 |
| `prijava` | Prijava problema sa lokacijom, statusom i dodeljenom službom | US-02, US-04, US-08, US-09, US-12 |
| `istorija_statusa` | Svaka promena statusa: ko, kada, iz kog u koji status | US-09 |

Pravila koja baza sama proverava:
- prijava mora imati adresu **ili** koordinate,
- odbijena prijava mora imati razlog odbijanja,
- status i uloga mogu imati samo dozvoljene vrednosti.

Tabele za kasnije priče (fotografija, komentar, glas, ocena, obaveštenje) dodajemo kad te priče uđu u sprint.

## API (trenutno)

| Metoda | Ruta | Opis |
|---|---|---|
| GET | `/api/health` | Provera da server i baza rade |
| GET | `/api/kategorije` | Aktivne kategorije problema |
| GET | `/api/sluzbe` | Nadležne službe |
