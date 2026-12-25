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
│   │   ├── validacija.js  zajednička provera podataka o korisniku (US-01, US-10)
│   │   ├── fotografije.js prijem, provera i čuvanje fotografija bez EXIF/GPS (EN-04)
│   │   ├── obavestenja.js pravljenje obaveštenja pri promeni na prijavi (EN-05)
│   │   ├── ogranicenja.js zaštita od spama: granice broja prijava, registracija i pokušaja prijave (EN-07)
│   │   ├── routes/
│   │   │   ├── auth.js      registracija i prijava (US-01, US-16)
│   │   │   ├── prijave.js   prijave problema, fotografije i oznake duplikata (US-02, US-03, US-04, US-08, US-09, US-12, US-13)
│   │   │   ├── admin.js     administracija naloga i kategorija, statistika (US-10, US-17, US-14)
│   │   │   └── obavestenja.js obaveštenja prijavljenog korisnika (US-06)
│   │   ├── middleware/
│   │   │   └── auth.js      provera tokena i uloge
│   │   └── db/
│   │       ├── schema.sql   model baze (EN-02)
│   │       ├── seed.js      početni podaci (EN-03)
│   │       ├── reset.js     brisanje i ponovno pravljenje baze
│   │       └── index.js     konekcija ka bazi
│   ├── test/            automatski testovi (npm test)
│   ├── api.http         ručno testiranje API-ja (REST Client)
│   └── data/            lokalna baza i fotografije u data/uploads/ (ne ide na Git)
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
| `npm run db:reset` | **Briše lokalnu bazu i sve sačuvane fotografije** i pravi bazu ponovo; koristiti posle izmene `schema.sql` |
| `npm test` | Pokreće automatske testove (koriste posebnu privremenu bazu i veće granice EN-07 iz `test/ogranicenja.env`) |

> **Posle spajanja grane EN-05/US-06 (obaveštenja)** svi članovi tima pokreću `npm run db:reset` u folderu `server` – dodata je nova tabela `obavestenje`.

> **Posle spajanja grane US-14/US-13 (statistika i duplikati)** svi članovi tima ponovo pokreću `npm run db:reset` u folderu `server` – dodata je nova tabela `oznaka_duplikata`.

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
| `fotografija` | Fotografija uz prijavu (najviše jedna): ime fajla na disku, dimenzije, veličina, da li je javna | EN-04, US-03 |
| `obavestenje` | Obaveštenje podnosiocu o promeni statusa ili dodeli službe: tip, stari i novi status, gotova poruka, da li je pročitano | EN-05, US-06 |
| `oznaka_duplikata` | Oznaka građanina da je prijava mogući duplikat: ko je označio, opciono koje prijave, napomena; jedan korisnik istu prijavu samo jednom | US-13 |

Pravila koja baza sama proverava:
- prijava mora imati adresu **ili** koordinate,
- odbijena prijava mora imati razlog odbijanja,
- status i uloga mogu imati samo dozvoljene vrednosti.

Tabele za kasnije priče (komentar, glas, ocena) dodajemo kad te priče uđu u sprint.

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
| PATCH | `/api/prijave/:id/status` | službenik, admin | US-09: promena statusa (uz razlog kod odbijanja) |
| PATCH | `/api/prijave/:id/sluzba` | službenik, admin | US-12: dodela prijave nadležnoj službi |
| POST | `/api/prijave/:id/fotografija` | građanin (samo svoja) | US-03: dodavanje fotografije (JPG ili PNG, do 5 MB) |
| GET | `/api/prijave/:id/fotografija` | građanin (samo svoja), službenik, admin | US-03: sama slika (`image/jpeg`) |
| DELETE | `/api/prijave/:id/fotografija` | građanin (samo svoja) | US-03: brisanje fotografije dok prijava čeka pregled |
| POST | `/api/prijave/:id/duplikat` | građanin (svoja ili tuđa javna) | US-13: označava prijavu kao mogući duplikat |
| GET | `/api/obavestenja` | prijavljeni (samo svoja) | US-06: moja obaveštenja, najnovija prva, najviše 50 (filter `?neprocitana=1`) |
| GET | `/api/obavestenja/broj` | prijavljeni (samo svoja) | US-06: broj nepročitanih, za brojač u meniju |
| PATCH | `/api/obavestenja/:id/procitano` | prijavljeni (samo svoja) | US-06: označava jedno obaveštenje kao pročitano |
| PATCH | `/api/obavestenja/procitana` | prijavljeni (samo svoja) | US-06: označava sva moja obaveštenja kao pročitana |
| GET | `/api/admin/korisnici` | admin | US-10: lista naloga (filteri `?uloga=&aktivan=&pretraga=`) |
| POST | `/api/admin/korisnici` | admin | US-10: novi nalog sa izabranom ulogom |
| PATCH | `/api/admin/korisnici/:id` | admin | US-10: izmena podataka, uloge, aktiviranje i deaktiviranje |
| GET | `/api/admin/kategorije` | admin | US-17: sve kategorije, i neaktivne, sa brojem prijava |
| POST | `/api/admin/kategorije` | admin | US-17: nova kategorija |
| PATCH | `/api/admin/kategorije/:id` | admin | US-17: promena naziva, aktiviranje i deaktiviranje |
| DELETE | `/api/admin/kategorije/:id` | admin | US-17: brisanje kategorije koju ne koristi nijedna prijava |
| GET | `/api/admin/statistika` | admin | US-14: statistika prijava (filter `?od=&do=`, YYYY-MM-DD) |

### Registracija – `POST /api/auth/registracija`
```json
{ "ime": "Pera", "prezime": "Perić", "korisnickoIme": "pera", "email": "pera@primer.rs", "lozinka": "lozinka123" }
```
- `201 { "id": 4 }` – uspešno
- `400` (neispravni podaci) ili `409` (zauzeto ime ili e-mail):
  `{ "greska": "...", "polja": { "email": "E-mail adresa nije ispravna" } }`. Frontend prikazuje `polja.X` ispod odgovarajućeg polja.
- `429 { "greska": "Sa ove adrese je napravljeno previše novih naloga. Pokušajte ponovo za N minuta." }` – vidi [Zaštita od zloupotrebe](#zaštita-od-zloupotrebe-en-07)

Pravila (usklađena sa frontendom):
- sva polja su obavezna; razmaci na početku i kraju se brišu kod imena, prezimena, korisničkog imena i e-maila,
- ime i prezime: najviše 50 znakova (posle brisanja razmaka),
- korisničko ime: 3–30 znakova, samo slova `a–z` i `A–Z` (bez `č, ć, š, ž, đ`), brojevi i `. _ -`; razmak nije dozvoljen,
- e-mail: ispravan format, najviše 254 znaka (čuva se malim slovima),
- lozinka: 8–64 znaka; ne sme da se sastoji samo od razmaka. Lozinka se čuva tačno kako je uneta (razmaci se ne brišu).

Uloga je uvek GRADJANIN. Moguća polja u `polja`: `ime`, `prezime`, `korisnickoIme`, `email`, `lozinka`.

### Prijava – `POST /api/auth/prijava`
```json
{ "korisnickoIme": "pera", "lozinka": "lozinka123" }
```
- `200 { "token": "...", "korisnik": { "id", "ime", "prezime", "korisnickoIme", "uloga" } }`
- `401 { "greska": "Pogrešno korisničko ime ili lozinka" }` – i kad je lozinka duža od 64 znaka
- `403 { "greska": "Nalog je deaktiviran..." }`
- `429 { "greska": "Previše neuspešnih pokušaja prijave. Pokušajte ponovo za N minuta." }` – posle 5 pogrešnih lozinki, vidi [Zaštita od zloupotrebe](#zaštita-od-zloupotrebe-en-07)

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
- `429 { "greska": "Poslali ste previše prijava. Pokušajte ponovo za N minuta." }` – više od 10 prijava u sat vremena, vidi [Zaštita od zloupotrebe](#zaštita-od-zloupotrebe-en-07)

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
{ "naCekanju": 5, "prihvaceneDanas": 2, "uObradi": 3, "oznaceniDuplikati": 1 }
```
- `naCekanju`, `uObradi` – koliko prijava trenutno ima taj status.
- `prihvaceneDanas` – koliko puta je danas (po UTC-u) neka prijava prebačena u `PRIHVACENA`, prema istoriji statusa.
- `oznaceniDuplikati` (US-13) – koliko prijava na čekanju (`NA_CEKANJU`) ima bar jednu oznaku mogućeg duplikata.

### Detalji prijave – `GET /api/prijave/:id` (US-04, US-08)
Građanin vidi samo svoju prijavu, a službenik i admin bilo koju. Otvaranje prijave **ne menja** njen status. Isti podaci kao u listi, plus razlog odbijanja, nadležna služba (sa vremenom dodele) i istorija statusa (od najstarije). Odgovor za građanina:
```json
{
  "id": 7, "naslov": "Rupa na kolovozu", "...": "...", "status": "U_OBRADI",
  "razlogOdbijanja": null,
  "sluzba": { "id": 1, "naziv": "JKP „Putevi”", "dodeljena": "2026-12-17 11:45:00" },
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
  "razlogOdbijanja": null,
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
- `sluzba` je `null` dok prijava nije dodeljena službi. U listama (`/moje`, `/prijave`) služba je i dalje samo `{ id, naziv }`.
- `razlogOdbijanja` je tekst samo kad je status `ODBIJENA`, inače `null`.
- `400` neispravan broj prijave, `404` prijava ne postoji (za građanina i kad je **tuđa**, sa istom porukom), `401`.

### Promena statusa – `PATCH /api/prijave/:id/status` (US-09)
Samo SLUZBENIK i ADMIN. Dozvoljeni statusi: `NA_CEKANJU`, `PRIHVACENA`, `U_OBRADI`, `RESENA`, `ODBIJENA`.
```json
{ "status": "PRIHVACENA" }
```
```json
{ "status": "ODBIJENA", "razlog": "Problem nije u nadležnosti komunalnih službi." }
```
- `200` – isti odgovor kao službenički `GET /api/prijave/:id` (već sa novim statusom i novim redom u istoriji).
- `400 { "greska": "Proverite unete podatke", "polja": { "status": "..." } }` – status nije poslat ili nije dozvoljen.
- `400 { "greska": "Proverite unete podatke", "polja": { "razlog": "..." } }` – kod `ODBIJENA` razlog je obavezan, 5–500 znakova (razmaci na početku i kraju se ne računaju).
- `400 { "greska": "Prijava već ima taj status" }`, `400` neispravan broj prijave, `404` prijava ne postoji, `401`, `403` (građanin).

Pravila: novi status, vreme izmene, red u istoriji (stari → novi status, ko je promenio) i obaveštenje podnosiocu (EN-05) upisuju se zajedno. Za sve statuse osim `ODBIJENA` poslati razlog se ignoriše, a ranije upisan razlog se briše. Svaka promena u `PRIHVACENA` povećava brojač `prihvaceneDanas`.

### Dodela službi – `PATCH /api/prijave/:id/sluzba` (US-12)
Samo SLUZBENIK i ADMIN. `sluzbaId` je id iz `GET /api/sluzbe` (broj ili broj kao tekst):
```json
{ "sluzbaId": 2 }
```
- `200` – isti odgovor kao službenički `GET /api/prijave/:id`, sa `"sluzba": { "id": 2, "naziv": "JKP „Javna rasveta”", "dodeljena": "2026-12-17 11:45:00" }`.
- `400 { "greska": "Proverite unete podatke", "polja": { "sluzbaId": "..." } }` – služba nije izabrana ili ne postoji.
- `400 { "greska": "Odbijenoj prijavi ne može se dodeliti služba" }`, `400` neispravan broj prijave, `404` prijava ne postoji, `401`, `403` (građanin).

Pravila: prijava se može ponovo dodeliti drugoj službi (tada se osvežava `dodeljena`). Ponovni izbor iste službe ne menja ništa (ni obaveštenje se ne pravi). Dodela ne menja status prijave. Svaka stvarna dodela pravi obaveštenje podnosiocu (EN-05), u istoj transakciji.

### Fotografija uz prijavu (US-03, EN-04)
Fotografija nije obavezna. Prijava se pravi kao i do sada (`POST /api/prijave`, JSON), a fotografija se šalje **posle**, posebnim zahtevom. Prijava može imati najviše jednu fotografiju.

#### Dodavanje – `POST /api/prijave/:id/fotografija`
Samo GRADJANIN, za **svoju** prijavu dok je u statusu `NA_CEKANJU`. Telo je `multipart/form-data` sa fajlom u polju `fotografija`:
```js
const forma = new FormData();
forma.append("fotografija", fajl);            // fajl iz <input type="file" accept="image/jpeg,image/png">
await fetch(`/api/prijave/${id}/fotografija`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` }, // Content-Type NE postavljati ručno – pregledač ga sam dodaje
  body: forma,
});
```
- `201 { "url": "/api/prijave/7/fotografija", "sirina": 1920, "visina": 1440, "javna": false }`
- `400 { "greska": "Proverite unete podatke", "polja": { "fotografija": "Fotografija je obavezna" } }` – nije poslat fajl. Ako je fajl poslat u drugom polju, `400` sa porukom „Fotografija se šalje u polju „fotografija””.
- `400 { "greska": "Podržane su samo fotografije u formatu JPG i PNG", "polja": { "fotografija": "..." } }` – drugi format ili pokvaren fajl.
- `400 { "greska": "Fotografija može imati najviše 5 MB", "polja": { "fotografija": "..." } }`
- `409` – prijava više nije `NA_CEKANJU` ili već ima fotografiju (prvo je obrisati).
- `400` neispravan broj prijave, `404` prijava ne postoji ili je **tuđa**, `401`, `403` (službenik, admin).

Šta server radi sa slikom (EN-04):
- format se proverava iz **sadržaja** fajla, ne iz imena ili tipa – tekst preimenovan u `.jpg` se odbija, a PNG nazvan `slika.txt` prihvata;
- slika se uspravlja prema orijentaciji sa telefona, smanjuje tako da duža strana bude najviše 1920 px (manje slike se ne uvećavaju) i čuva kao JPEG;
- **EXIF i GPS podaci** (lokacija, model telefona, vreme snimanja) **se uklanjaju**;
- fajl se čuva u folderu `UPLOAD_DIR` (podrazumevano `server/data/uploads`) pod nasumičnim imenom; `npm run db:reset` briše i ovaj folder.

#### Prikaz – `GET /api/prijave/:id/fotografija`
Vraća samu sliku (`Content-Type: image/jpeg`). Pristup kao za detalje prijave: građanin samo za svoju, službenik i admin za svaku. Pošto je potreban token, slika se ne može staviti direktno u `<img src>` – preuzeti je sa `fetch` i prikazati preko `URL.createObjectURL(await odgovor.blob())`.
- `404 { "greska": "Prijava nema fotografiju" }`, `404` prijava ne postoji ili je tuđa, `400`, `401`.

#### Brisanje – `DELETE /api/prijave/:id/fotografija`
Samo GRADJANIN, za svoju prijavu dok je `NA_CEKANJU`. Briše se i zapis i fajl, pa se može dodati nova fotografija.
- `204` (bez tela); `404` nema fotografije, prijava ne postoji ili je tuđa; `409` prijava više nije `NA_CEKANJU`; `400`, `401`, `403`.

#### Gde se fotografija vidi
- `GET /api/prijave/:id` (građanin, službenik, admin) i odgovori na `PATCH .../status` i `PATCH .../sluzba` imaju polje `"fotografija": { "url", "sirina", "visina", "javna" }` ili `null`.
- U listama `GET /api/prijave/moje` i `GET /api/prijave` svaka prijava ima `"imaFotografiju": true/false`.

**Javno tek posle pregleda:** `javna` je `false` dok službenik ne pregleda prijavu. Kad je prebaci u `PRIHVACENA`, `U_OBRADI` ili `RESENA`, fotografija postaje javna (`true`), u istoj transakciji sa promenom statusa. Za `ODBIJENA` i `NA_CEKANJU` je `false` (i ako je ranije bila javna). Javne rute za slike dolaze sa mapom (US-05).

### Obaveštenja (EN-05, US-06)
Kad službenik ili admin promeni status prijave (`PATCH .../status`) ili je dodeli drugoj službi (`PATCH .../sluzba`), server **u istoj transakciji** pravi obaveštenje za **podnosioca** prijave – ako promena ne uspe, nema ni obaveštenja. Ko je sam napravio promenu ne dobija obaveštenje o njoj. Poruku pravi server:

| Događaj | `tip` | `stariStatus` → `noviStatus` | `poruka` |
|---|---|---|---|
| prihvatanje | `PROMENA_STATUSA` | npr. `NA_CEKANJU` → `PRIHVACENA` | Vaša prijava „Rupa na kolovozu” je prihvaćena. |
| u obradu | `PROMENA_STATUSA` | … → `U_OBRADI` | Vaša prijava „Rupa na kolovozu” je u obradi. |
| rešena | `PROMENA_STATUSA` | … → `RESENA` | Vaša prijava „Rupa na kolovozu” je rešena. |
| odbijena | `PROMENA_STATUSA` | … → `ODBIJENA` | Vaša prijava „Rupa na kolovozu” je odbijena. Razlog: … |
| vraćena na čekanje | `PROMENA_STATUSA` | … → `NA_CEKANJU` | Vaša prijava „Rupa na kolovozu” je vraćena na čekanje. |
| dodela službi | `DODELA_SLUZBE` | `null` → `null` | Vaša prijava „Rupa na kolovozu” je dodeljena službi JKP „Putevi”. |

Sve rute ispod `/api/obavestenja` traže prijavljenog korisnika (bilo koja uloga; bez tokena `401`) i rade **samo sa njegovim** obaveštenjima.

#### Lista – `GET /api/obavestenja`
Najnovija prva, najviše 50. `?neprocitana=1` vraća samo nepročitana (`0`, prazno ili izostavljeno = sva; drugo → `400`).
```json
[
  {
    "id": 12, "tip": "PROMENA_STATUSA",
    "poruka": "Vaša prijava „Rupa na kolovozu” je u obradi.",
    "stariStatus": "PRIHVACENA", "noviStatus": "U_OBRADI",
    "procitano": false, "kreirano": "2026-12-17 11:50:00",
    "prijava": { "id": 7, "naslov": "Rupa na kolovozu" }
  },
  {
    "id": 11, "tip": "DODELA_SLUZBE",
    "poruka": "Vaša prijava „Rupa na kolovozu” je dodeljena službi JKP „Putevi”.",
    "stariStatus": null, "noviStatus": null,
    "procitano": true, "kreirano": "2026-12-17 11:45:00",
    "prijava": { "id": 7, "naslov": "Rupa na kolovozu" }
  }
]
```
Klik na obaveštenje može da otvori prijavu preko `GET /api/prijave/{prijava.id}`.

#### Brojač – `GET /api/obavestenja/broj`
```json
{ "neprocitana": 3 }
```

#### Označi jedno kao pročitano – `PATCH /api/obavestenja/:id/procitano`
Bez tela. Ponovno označavanje već pročitanog nije greška.
- `200` – obaveštenje u istom obliku kao u listi, sa `"procitano": true`.
- `404 { "greska": "Obaveštenje ne postoji" }` – ne postoji ili je **tuđe** (ista poruka); `400 { "greska": "Neispravan broj obaveštenja" }`.

#### Označi sva kao pročitana – `PATCH /api/obavestenja/procitana`
Bez tela. Odgovor: `200 { "oznaceno": 2 }` – koliko je obaveštenja do tada bilo nepročitano (`0` ako nijedno).

### Mogući duplikati (US-13)
Građanin može da ukaže službeniku da je neka prijava možda duplikat. Oznaka je **samo podatak za službenika**: ne menja status prijave, ništa ne briše i ne odlučuje da je prijava zaista duplikat – o tome i dalje odlučuje službenik (npr. odbijanjem preko `PATCH .../status`).

#### Označavanje – `POST /api/prijave/:id/duplikat`
Samo GRADJANIN (službenik i admin `403`, bez tokena `401`). Može se označiti **svoja** prijava (u bilo kom statusu) ili **tuđa javna** – u statusu `PRIHVACENA`, `U_OBRADI` ili `RESENA`. Oba polja u telu nisu obavezna:
```json
{ "originalId": 7, "napomena": "Ista rupa kao u prijavi #7." }
```
```json
{}
```
- `201 { "id": 3, "prijavaId": 12, "originalId": 7, "napomena": "Ista rupa kao u prijavi #7.", "kreirana": "2026-12-20 10:15:00" }` – bez originala ili napomene tu je `null`.
- `400 { "greska": "Proverite unete podatke", "polja": { "originalId": "...", "napomena": "..." } }`:
  - `originalId` – broj (ili broj kao tekst) **druge** prijave koja postoji i koju građanin vidi (svoja ili tuđa javna); za tuđu nejavnu ista poruka kao za nepostojeću („Izabrana prijava ne postoji”); ista prijava → „Prijava ne može biti duplikat same sebe”;
  - `napomena` – najviše 300 znakova posle brisanja razmaka na početku i kraju; prazna se čuva kao `null`.
- `404 { "greska": "Prijava ne postoji" }` – ne postoji, ili je tuđa i nije javna (`NA_CEKANJU`, `ODBIJENA`) – ne otkrivamo da postoji.
- `409 { "greska": "Već ste označili ovu prijavu kao mogući duplikat" }` – isti korisnik istu prijavu samo jednom (drugi korisnici mogu).
- `400` neispravan broj prijave.

#### Gde se oznake vide
- **Službenik i admin:**
  - `GET /api/prijave` – svaka prijava ima `"brojOznakaDuplikata": 2` (koliko građana ju je označilo; `0` ako niko).
  - `GET /api/prijave/brojaci` – `oznaceniDuplikati`: koliko prijava **na čekanju** ima bar jednu oznaku.
  - `GET /api/prijave/:id` (i odgovori na `PATCH .../status` i `PATCH .../sluzba`) – lista oznaka, od najstarije (`[]` ako ih nema):
    ```json
    "oznakeDuplikata": [
      { "korisnik": { "ime": "Ana", "prezime": "Anić" }, "original": { "id": 7, "naslov": "Rupa na kolovozu" },
        "napomena": "Ista rupa kao u prijavi #7.", "kreirana": "2026-12-20 10:15:00" },
      { "korisnik": { "ime": "Pera", "prezime": "Perić" }, "original": null, "napomena": null, "kreirana": "2026-12-20 11:00:00" }
    ]
    ```
- **Građanin** u `GET /api/prijave/:id` (svoja prijava) dobija samo `"moguciDuplikatOznacioSam": true/false` – da li ju je **on** označio. Ne vidi ko je još označio prijavu ni tuđe napomene. U `GET /api/prijave/moje` nema `brojOznakaDuplikata`.

### Administracija (US-10, US-17, US-14)
Sve rute ispod `/api/admin` su **samo za ulogu ADMIN**: bez tokena `401`, građanin i službenik `403`. Nijedan odgovor ne sadrži lozinku ni njen hash.

#### Lista naloga – `GET /api/admin/korisnici` (US-10)
Opcioni filteri se mogu kombinovati (prazan filter = sve):
- `uloga` – `GRADJANIN`, `SLUZBENIK` ili `ADMIN`; drugo → `400`.
- `aktivan` – `1` (aktivni) ili `0` (deaktivirani); drugo → `400`.
- `pretraga` – traži u imenu, prezimenu, korisničkom imenu i e-mailu (velika/mala slova nisu bitna, radi i sa č, ć, š, ž, đ).

Lista je poređana po prezimenu, pa po imenu (srpska latinica: c, č, ć, d, dž, đ …). Primer: `GET /api/admin/korisnici?uloga=SLUZBENIK&aktivan=1&pretraga=marko`
```json
[
  {
    "id": 2, "ime": "Marko", "prezime": "Službenik", "korisnickoIme": "sluzbenik",
    "email": "sluzbenik@cityfix.test", "uloga": "SLUZBENIK", "aktivan": true,
    "kreiran": "2026-12-16 09:00:00", "brojPrijava": 0
  }
]
```
`brojPrijava` – koliko je prijava problema taj korisnik podneo.

#### Novi nalog – `POST /api/admin/korisnici` (US-10)
Isto telo kao registracija, plus obavezna `uloga`:
```json
{ "ime": "Jelena", "prezime": "Jelić", "korisnickoIme": "jelena", "email": "jelena@cityfix.test", "lozinka": "sluzbenik123", "uloga": "SLUZBENIK" }
```
- `201` – nov nalog u istom obliku kao element liste (uvek je aktivan).
- `400` / `409 { "greska": "...", "polja": { ... } }` – **ista pravila i iste poruke kao registracija**, plus `polja.uloga` („Uloga je obavezna” ili nepoznata uloga).

#### Izmena naloga – `PATCH /api/admin/korisnici/:id` (US-10)
Šalje se bilo šta od `ime`, `prezime`, `email`, `uloga`, `aktivan` – menja se samo ono što je poslato, uz ista pravila kao kod registracije:
```json
{ "prezime": "Jelić Marković", "email": "jelena.markovic@cityfix.test" }
```
```json
{ "aktivan": false }
```
- `200` – ažuriran nalog u istom obliku kao element liste.
- `400 { "greska": "Proverite unete podatke", "polja": { ... } }` – neispravna vrednost; `korisnickoIme` i `lozinka` se ovde ne mogu menjati (ako su u telu → `400` sa porukom za to polje); `aktivan` je `true` ili `false`.
- `400 { "greska": "Nema podataka za izmenu" }` – prazno telo.
- `409` – e-mail koristi drugi nalog (`polja.email`).
- `400` zaštita od zaključavanja: „Ne možete deaktivirati sopstveni nalog”, „Ne možete sebi oduzeti ulogu administratora”, „U sistemu mora ostati bar jedan aktivan administrator”.
- `400` neispravan broj korisnika, `404` korisnik ne postoji.

Deaktiviran korisnik **odmah** gubi pristup: i njegov već izdat token dobija `401`, a nova prijava `403`. Promena uloge takođe važi odmah.

#### Kategorije – `GET /api/admin/kategorije` (US-17)
Sve kategorije, i neaktivne, po nazivu:
```json
[
  { "id": 3, "naziv": "Divlje deponije", "aktivna": true, "brojPrijava": 4 },
  { "id": 6, "naziv": "Neispravni hidranti", "aktivna": false, "brojPrijava": 0 }
]
```
Javna ruta `GET /api/kategorije` (za formu prijave) i dalje vraća samo aktivne, kao `{ id, naziv }`.

#### Nova kategorija – `POST /api/admin/kategorije` (US-17)
```json
{ "naziv": "Oštećeni hidranti" }
```
- `201 { "id": 6, "naziv": "Oštećeni hidranti", "aktivna": true, "brojPrijava": 0 }` – odmah se nudi u formi za prijavu problema.
- `400 { "greska": "Proverite unete podatke", "polja": { "naziv": "..." } }` – naziv je obavezan, 2–60 znakova (razmaci na početku i kraju se brišu).
- `409 { "greska": "Kategorija već postoji", "polja": { "naziv": "Kategorija sa ovim nazivom već postoji" } }` – velika/mala slova nisu bitna („divlje deponije” = „Divlje deponije”).

#### Izmena kategorije – `PATCH /api/admin/kategorije/:id` (US-17)
Šalje se `naziv`, `aktivna` (`true`/`false`) ili oba:
```json
{ "naziv": "Neispravni hidranti" }
```
```json
{ "aktivna": false }
```
- `200` – kategorija u istom obliku kao u listi. Novi naziv se odmah vidi i na postojećim prijavama.
- Deaktivirana kategorija nestaje iz `GET /api/kategorije` i više se ne može izabrati u `POST /api/prijave` (`polja.kategorijaId`), a postojeće prijave je zadržavaju.
- `400` / `409` – ista pravila za naziv kao kod nove kategorije; `400 { "greska": "Nema podataka za izmenu" }` za prazno telo; `400` neispravan broj kategorije; `404` kategorija ne postoji.

#### Brisanje kategorije – `DELETE /api/admin/kategorije/:id` (US-17)
- `204` (bez tela) – kategorija je obrisana.
- `409 { "greska": "Kategorija se koristi u prijavama (4) i ne može se obrisati. Umesto brisanja je deaktivirajte." }` – briše se samo kategorija bez ijedne prijave; ostale se deaktiviraju preko `PATCH`.
- `400` neispravan broj kategorije, `404` kategorija ne postoji.

#### Statistika – `GET /api/admin/statistika` (US-14)
Samo ADMIN (građanin i službenik `403`, bez tokena `401`). Brojevi se računaju iz prijava i istorije statusa u bazi, u trenutku zahteva.

Opcioni period po **datumu podnošenja** prijave (UTC), oba datuma su uključena; može se poslati samo jedan od njih, a prazan (`?od=`) znači „bez ograničenja”. Period važi za **sve** delove odgovora, i za `poMesecima`.

Primer: `GET /api/admin/statistika?od=2026-07-01&do=2026-12-31`
```json
{
  "ukupno": { "prijavljeno": 42, "obradjeno": 35, "reseno": 20, "odbijeno": 4 },
  "poStatusu": { "NA_CEKANJU": 7, "PRIHVACENA": 5, "U_OBRADI": 6, "RESENA": 20, "ODBIJENA": 4 },
  "poKategoriji": [
    { "id": 3, "naziv": "Divlje deponije", "ukupno": 10, "reseno": 6 },
    { "id": 4, "naziv": "Oštećena urbana oprema", "ukupno": 0, "reseno": 0 }
  ],
  "poSluzbi": [
    { "id": 3, "naziv": "JKP „Čistoća i zelenilo”", "dodeljeno": 9, "reseno": 6 },
    { "id": 4, "naziv": "JKP „Urbana oprema”", "dodeljeno": 0, "reseno": 0 }
  ],
  "prosecnoVremeResavanjaDana": 3.4,
  "poMesecima": [
    { "mesec": "2026-07", "prijavljeno": 5, "reseno": 2 },
    { "mesec": "2026-08", "prijavljeno": 0, "reseno": 0 },
    { "mesec": "2026-09", "prijavljeno": 8, "reseno": 4 },
    { "mesec": "2026-10", "prijavljeno": 9, "reseno": 5 },
    { "mesec": "2026-11", "prijavljeno": 11, "reseno": 5 },
    { "mesec": "2026-12", "prijavljeno": 9, "reseno": 4 }
  ]
}
```
- `ukupno.prijavljeno` – sve prijave u periodu; `obradjeno` – sve koje službenik više ne drži na čekanju (svi statusi osim `NA_CEKANJU`, i odbijene); `reseno` i `odbijeno` – prema **trenutnom** statusu.
- `poStatusu` – uvek svih pet statusa, i oni sa 0.
- `poKategoriji` – **sve** kategorije (i neaktivne i one bez prijava), po srpskoj abecedi; `reseno` = od toga trenutno rešene.
- `poSluzbi` – **sve** službe, po nazivu; broji se služba kojoj je prijava **trenutno** dodeljena.
- `prosecnoVremeResavanjaDana` – za prijave koje su trenutno `RESENA`: prosek vremena od podnošenja do **prvog** prelaska u `RESENA` (iz istorije statusa), u danima, na jednu decimalu. `null` kad u periodu nema rešenih prijava.
- `poMesecima` – uvek tačno 6 meseci, od najstarijeg do tekućeg (po UTC-u), i meseci sa 0. `prijavljeno` po mesecu podnošenja, `reseno` po mesecu prvog prelaska u `RESENA`.
- `400 { "greska": "Neispravan period", "polja": { "od": "...", "do": "..." } }` – datum nije ispravan datum u obliku `YYYY-MM-DD` (npr. `2026-02-30`), ili je `do` pre `od` (tada `polja.do`).

Vremena (`kreirana`, `izmenjena`, `vreme`, `dodeljena`, `kreiran`, `kreirano`) su u UTC, u formatu `YYYY-MM-DD HH:MM:SS`. Za prikaz u lokalnom vremenu: `new Date(vreme.replace(" ", "T") + "Z")`.

### Za frontend
- Token sačuvati (npr. u `localStorage`) i slati uz svaki zahtev: `Authorization: Bearer <token>`.
- Posle prijave izabrati ekrane prema `korisnik.uloga`: `GRADJANIN` → Moje prijave, `SLUZBENIK` → Pristigle prijave, `ADMIN` → admin panel.
- Pri učitavanju aplikacije pozvati `GET /api/auth/ja`. Ako vrati `401`, obrisati token i poslati korisnika na prijavu.
- Greške uvek dolaze kao `{ "greska": "poruka" }`.
- Uspešan `DELETE` vraća `204` **bez tela** – tada ne pozivati `response.json()`.
- `429` znači „previše zahteva” – prikazati `greska` kao poruku (vidi ispod).

## Zaštita od zloupotrebe (EN-07)

Botovi i zlonamerni korisnici ne mogu da preplave sistem prijavama, masovno prave naloge ni da pogađaju lozinke. Ograničenja su u `server/src/ogranicenja.js`.

### Šta je ograničeno

| Šta | Granica | Po čemu se broji | Gde se pamti | `.env` |
|---|---|---|---|---|
| Nove prijave problema (`POST /api/prijave`) | 10 na sat | po nalogu, prijave iz poslednjih 60 minuta | u bazi – važi i posle restarta servera | `MAX_PRIJAVA_PO_SATU` |
| Prijava na sistem (`POST /api/auth/prijava`) | posle 5 pogrešnih lozinki u 15 minuta ime je zaključano 15 minuta | po korisničkom imenu (velika i mala slova su isto ime) | u memoriji servera | `MAX_NEUSPESNIH_PRIJAVA`, `ZAKLJUCAVANJE_MINUTA` |
| Registracija (`POST /api/auth/registracija`) | 5 novih naloga na sat | po IP adresi | u memoriji servera | `MAX_REGISTRACIJA_PO_SATU` |

- Broji se „klizni prozor”: gleda se poslednjih 60 (ili 15) minuta od ovog trenutka, a ne pun sat na satu.
- **Prijava na sistem:** dok traje zaključavanje, odbija se **i tačna lozinka**. Poruka je ista za postojeće i nepostojeće korisničko ime, pa ne otkriva da li nalog postoji. Uspešna prijava briše brojač pogrešnih pokušaja; posle isteka zaključavanja korisnik opet ima 5 pokušaja. Drugi korisnici (druga imena) nisu pogođeni.
- **Registracija:** broje se samo napravljeni nalozi – neispravni ili zauzeti podaci se ne računaju.
- Brojači u memoriji se brišu pri restartu servera, a stari unosi se sami čiste.
- Granice se menjaju u `server/.env` (vidi `.env.example`) i važe posle restarta servera.

> **Napomena za razvoj:** kad se aplikacija otvara preko klijenta (`npm run dev` u `client`), svi zahtevi stižu sa iste adrese (`localhost`), pa se registracije svih članova tima na istom računaru broje zajedno. Ako vam to smeta pri ručnom testiranju, u `server/.env` povećajte `MAX_REGISTRACIJA_PO_SATU`.

### Odgovor

```
HTTP/1.1 429 Too Many Requests
Retry-After: 840

{ "greska": "Previše neuspešnih pokušaja prijave. Pokušajte ponovo za 14 minuta." }
```

- `Retry-After` – za koliko **sekundi** sme ponovo da se pokuša.
- Poruke:
  - nova prijava: „Poslali ste previše prijava. Pokušajte ponovo za N minuta.”
  - prijava na sistem: „Previše neuspešnih pokušaja prijave. Pokušajte ponovo za N minuta.”
  - registracija: „Sa ove adrese je napravljeno previše novih naloga. Pokušajte ponovo za N minuta.”

### Kako frontend da prikaže poruku

- Na status `429` prikazati `greska` **iznad forme** (ne ispod jednog polja – odgovor nema `polja`), isto kao druge opšte greške. Poruka je već na srpskom i kaže koliko treba čekati.
- Uneti podaci ostaju u formi, da korisnik ne mora ponovo da ih kuca.
- Po želji: dugme za slanje onemogućiti na `Retry-After` sekundi (`response.headers.get("Retry-After")`) i prikazati odbrojavanje.

### Šta već štiti sistem od ranije

- **Lozinke** se čuvaju kao bcrypt hash, nikad kao običan tekst (US-01); poruka „Pogrešno korisničko ime ili lozinka” ne otkriva koji nalozi postoje (US-16).
- **JWT token i uloge:** svaka zaštićena ruta traži važeći token, a uloga se proverava na serveru (`prijavljen`, `uloga(...)`). Korisnik se uvek čita iz baze, pa deaktiviran nalog odmah gubi pristup (US-10, US-16).
- **Tuđe prijave:** građanin za tuđu prijavu dobija `404`, isto kao za nepostojeću – ne saznaje ni da postoji (US-04, US-03, US-13).
- **SQL injection:** svi upiti su parametrizovani (`?`), podaci korisnika se nikad ne lepe u tekst SQL upita.
- **Fotografije:** prihvataju se samo JPG i PNG do 5 MB; slika se ponovo obrađuje i čuva pod nasumičnim imenom, bez EXIF i GPS podataka (lokacija, model telefona, vreme snimanja) (US-03, EN-04).
- **Validacija** dužine i formata svih polja na serveru, bez obzira na proveru u frontendu.

## Ručno testiranje API-ja

1. U VS Code-u instalirajte ekstenziju **REST Client** (autor Huachao Mao).
2. U folderu `server` pokrenite `npm run dev` (posle `npm run db:seed`, da postoje test nalozi).
3. Otvorite `server/api.http`.
4. Kliknite **Send Request** iznad svakog zahteva, **redom odozgo nadole**. Tokeni i brojevi prijava se sami prenose iz prethodnih odgovora, a odgovor se otvara sa desne strane.

Scenario prolazi kroz sve rute: registracija i prijava građanina → nova prijava sa fotografijom (primer slika je `server/test/primeri/rupa.jpg`) → službenik pregleda, prihvata, dodeljuje službi i prebacuje u obradu → građanin vidi novi status i službu → odbijanje druge prijave sa razlogom → građanin čita obaveštenja o tim promenama i označava ih kao pročitana → građanin ponovo prijavljuje isti problem i označava ga kao mogući duplikat, a službenik vidi oznake → administrator upravlja nalozima i kategorijama i pregleda statistiku.
