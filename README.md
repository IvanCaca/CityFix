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
│   │   ├── index.js     pokreće server
│   │   ├── app.js       registracija svih ruta
│   │   ├── routes/
│   │   │   ├── auth.js      registracija i prijava (US-01, US-16)
│   │   │   └── prijave.js   prijave problema (US-02, US-04, US-08)
│   │   ├── middleware/
│   │   │   └── auth.js      provera tokena i uloge
│   │   └── db/
│   │       ├── schema.sql   model baze (EN-02)
│   │       ├── seed.js      početni podaci (EN-03)
│   │       ├── reset.js     brisanje i ponovno pravljenje baze
│   │       └── index.js     konekcija ka bazi
│   ├── test/            automatski testovi (npm test)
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
| `npm test` | Pokreće automatske testove (koriste posebnu privremenu bazu) |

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
| `prijava` | Prijava problema: naslov, opis, lokacija, status, dodeljena služba | US-02, US-04, US-08, US-09, US-12 |
| `istorija_statusa` | Svaka promena statusa: ko, kada, iz kog u koji status | US-09 |

Pravila koja baza sama proverava:
- prijava mora imati adresu **ili** koordinate,
- odbijena prijava mora imati razlog odbijanja,
- status i uloga mogu imati samo dozvoljene vrednosti.

Tabele za kasnije priče (fotografija, komentar, glas, ocena, obaveštenje) dodajemo kad te priče uđu u sprint.

## API (trenutno)

| Metoda | Ruta | Pristup | Opis |
|---|---|---|---|
| GET | `/api/health` | svi | Provera da server i baza rade |
| GET | `/api/kategorije` | svi | Aktivne kategorije problema |
| GET | `/api/sluzbe` | službenik, admin | Nadležne službe |
| POST | `/api/auth/registracija` | svi | US-01: nalog građanina |
| POST | `/api/auth/prijava` | svi | US-16: vraća token i podatke o korisniku |
| GET | `/api/auth/ja` | prijavljeni | Podaci o prijavljenom korisniku |
| POST | `/api/prijave` | građanin | US-02: prijava novog problema |
| GET | `/api/prijave/moje` | građanin | US-04: moje prijave, najnovije prve (filter `?status=`) |
| GET | `/api/prijave` | službenik, admin | US-08: pristigle prijave, najstarije prve (filteri `?status=&kategorijaId=&pretraga=`) |
| GET | `/api/prijave/brojaci` | službenik, admin | US-08: brojevi za kartice (na čekanju, prihvaćene danas, u obradi) |
| GET | `/api/prijave/:id` | građanin (samo svoja), službenik, admin | US-04, US-08: detalji prijave sa istorijom statusa |

### Registracija – `POST /api/auth/registracija`
```json
{ "ime": "Pera", "prezime": "Perić", "korisnickoIme": "pera", "email": "pera@primer.rs", "lozinka": "lozinka123" }
```
- `201 { "id": 4 }` – uspešno
- `400` (neispravni podaci) ili `409` (zauzeto ime ili e-mail):
  `{ "greska": "...", "polja": { "email": "E-mail adresa nije ispravna" } }`. Frontend prikazuje `polja.X` ispod odgovarajućeg polja.

Pravila: sva polja obavezna, korisničko ime 3–30 znakova (slova, brojevi, `. _ -`), lozinka najmanje 8 znakova. Uloga je uvek GRADJANIN.

### Prijava – `POST /api/auth/prijava`
```json
{ "korisnickoIme": "pera", "lozinka": "lozinka123" }
```
- `200 { "token": "...", "korisnik": { "id", "ime", "prezime", "korisnickoIme", "uloga" } }`
- `401 { "greska": "Pogrešno korisničko ime ili lozinka" }`
- `403 { "greska": "Nalog je deaktiviran..." }`

### Nova prijava problema – `POST /api/prijave` (US-02)
Samo uloga GRADJANIN. Lokacija je adresa, tačka na mapi (`lat` i `lng`) ili oboje:
```json
{ "naslov": "Rupa na kolovozu", "opis": "Velika rupa ispred zgrade.", "kategorijaId": 1, "adresa": "Bulevar oslobođenja 10" }
```
```json
{ "naslov": "Rupa na kolovozu", "opis": "Velika rupa ispred zgrade.", "kategorijaId": 1, "lat": 45.2671, "lng": 19.8335 }
```
- `201 { "id": 7, "status": "NA_CEKANJU" }` – uspešno
- `400 { "greska": "Proverite unete podatke", "polja": { "naslov": "...", "lokacija": "Unesite adresu ili označite lokaciju na mapi" } }`
- `401` (nije prijavljen), `403` (službenik ili admin)

Pravila: naslov 3–100 znakova, opis obavezan (do 2000), kategorija iz `GET /api/kategorije` (`kategorijaId` može biti broj ili broj kao tekst), adresa do 200 znakova, `lat` i `lng` se šalju **kao brojevi** (ne tekst), `lat` od -90 do 90, `lng` od -180 do 180. Moguća polja u `polja`: `naslov`, `opis`, `kategorijaId`, `adresa`, `lat`, `lng`, `lokacija`.

### Moje prijave – `GET /api/prijave/moje` (US-04)
Samo uloga GRADJANIN. Vraća samo prijave prijavljenog korisnika, najnovije prve.
Opcioni filter: `?status=NA_CEKANJU` (dozvoljeno: `NA_CEKANJU`, `PRIHVACENA`, `U_OBRADI`, `RESENA`, `ODBIJENA`; prazno `?status=` = sve).
```json
[
  {
    "id": 7, "naslov": "Rupa na kolovozu", "opis": "Velika rupa ispred zgrade.",
    "kategorija": { "id": 1, "naziv": "Oštećeni putevi i trotoari" },
    "adresa": "Bulevar oslobođenja 10", "lat": null, "lng": null,
    "status": "NA_CEKANJU", "kreirana": "2026-12-16 09:15:02", "izmenjena": "2026-12-16 09:15:02"
  }
]
```
- `400 { "greska": "Nepoznat status. Dozvoljeni: ..." }`, `401`, `403` (službenik ili admin)

### Pristigle prijave – `GET /api/prijave` (US-08)
Samo SLUZBENIK i ADMIN. Prijave svih građana, **najstarije prve** (redom kojim su stigle). Opcioni filteri se mogu kombinovati:
- `status` – kao kod „Moje prijave”; prazno ili izostavljeno = svi statusi. Za ekran „nove prijave”: `?status=NA_CEKANJU`.
- `kategorijaId` – id iz `GET /api/kategorije`; nepostojeći id daje praznu listu.
- `pretraga` – traži u naslovu i adresi (velika/mala slova nisu bitna, radi i sa č, ć, š, ž, đ); `42` ili `#42` traži i prijavu broj 42. U URL-u `#` mora biti kodiran: `encodeURIComponent("#42")` → `%2342`.

Primer: `GET /api/prijave?status=NA_CEKANJU&kategorijaId=1&pretraga=bulevar`
```json
[
  {
    "id": 7, "naslov": "Rupa na kolovozu", "opis": "Velika rupa ispred zgrade.",
    "kategorija": { "id": 1, "naziv": "Oštećeni putevi i trotoari" },
    "adresa": "Bulevar oslobođenja 10", "lat": null, "lng": null,
    "status": "NA_CEKANJU", "kreirana": "2026-12-16 09:15:02", "izmenjena": "2026-12-16 09:15:02",
    "podnosilac": { "id": 3, "ime": "Ana", "prezime": "Građanin" },
    "sluzba": null
  }
]
```
- `400 { "greska": "Nepoznat status. Dozvoljeni: ..." }` ili `400 { "greska": "Neispravan broj kategorije" }`
- `401`, `403` (građanin)

### Brojači – `GET /api/prijave/brojaci` (US-08)
Samo SLUZBENIK i ADMIN. Brojevi za kartice na vrhu ekrana „Pristigle prijave”:
```json
{ "naCekanju": 5, "prihvaceneDanas": 2, "uObradi": 3 }
```
- `naCekanju`, `uObradi` – koliko prijava trenutno ima taj status.
- `prihvaceneDanas` – koliko puta je danas (po UTC-u) neka prijava prebačena u `PRIHVACENA`, prema istoriji statusa.

### Detalji prijave – `GET /api/prijave/:id` (US-04, US-08)
Građanin vidi samo svoju prijavu, a službenik i admin bilo koju. Otvaranje prijave **ne menja** njen status. Isti podaci kao u listi, plus nadležna služba i istorija statusa (od najstarije). Odgovor za građanina:
```json
{
  "id": 7, "naslov": "Rupa na kolovozu", "...": "...", "status": "U_OBRADI",
  "sluzba": { "id": 1, "naziv": "JKP „Putevi”" },
  "istorija": [
    { "stariStatus": null, "noviStatus": "NA_CEKANJU", "vreme": "2026-12-16 09:15:02" },
    { "stariStatus": "NA_CEKANJU", "noviStatus": "U_OBRADI", "vreme": "2026-12-17 11:40:00" }
  ]
}
```
Službenik i admin dobijaju još i podnosioca, a uz svaku promenu statusa i ko ju je napravio:
```json
{
  "id": 7, "naslov": "Rupa na kolovozu", "...": "...", "status": "PRIHVACENA",
  "sluzba": null,
  "podnosilac": { "id": 3, "ime": "Ana", "prezime": "Građanin" },
  "istorija": [
    { "stariStatus": null, "noviStatus": "NA_CEKANJU", "vreme": "2026-12-16 09:15:02",
      "promenio": { "ime": "Ana", "prezime": "Građanin", "uloga": "GRADJANIN" } },
    { "stariStatus": "NA_CEKANJU", "noviStatus": "PRIHVACENA", "vreme": "2026-12-17 11:40:00",
      "promenio": { "ime": "Marko", "prezime": "Službenik", "uloga": "SLUZBENIK" } }
  ]
}
```
- `sluzba` je `null` dok prijava nije dodeljena službi.
- `400` neispravan broj prijave, `404` prijava ne postoji (za građanina i kad je **tuđa**, sa istom porukom), `401`.

Vremena (`kreirana`, `izmenjena`, `vreme`) su u UTC, u formatu `YYYY-MM-DD HH:MM:SS`. Za prikaz u lokalnom vremenu: `new Date(vreme.replace(" ", "T") + "Z")`.

### Za frontend
- Token sačuvati (npr. u `localStorage`) i slati uz svaki zahtev: `Authorization: Bearer <token>`.
- Posle prijave izabrati ekrane prema `korisnik.uloga`: `GRADJANIN` → Moje prijave, `SLUZBENIK` → Pristigle prijave, `ADMIN` → admin panel.
- Pri učitavanju aplikacije pozvati `GET /api/auth/ja`. Ako vrati `401`, obrisati token i poslati korisnika na prijavu.
- Greške uvek dolaze kao `{ "greska": "poruka" }`.
