-- CityFix – model baze podataka (EN-02)
-- Baza: SQLite. Šema se automatski primenjuje pri pokretanju servera.
-- Kada menjate šemu: izmenite ovaj fajl i pokrenite `npm run db:reset`.

PRAGMA foreign_keys = ON;

-- US-01, US-10, US-16
CREATE TABLE IF NOT EXISTS korisnik (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  ime             TEXT    NOT NULL,
  prezime         TEXT    NOT NULL,
  korisnicko_ime  TEXT    NOT NULL UNIQUE,
  email           TEXT    NOT NULL UNIQUE,
  lozinka_hash    TEXT    NOT NULL,
  uloga           TEXT    NOT NULL DEFAULT 'GRADJANIN'
                  CHECK (uloga IN ('GRADJANIN', 'SLUZBENIK', 'ADMIN')),
  aktivan         INTEGER NOT NULL DEFAULT 1,      -- US-10: deaktiviran nalog ne može da se prijavi
  kreiran         TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Unapred definisane kategorije (EN-03); kasnije ih uređuje admin (US-17)
CREATE TABLE IF NOT EXISTS kategorija (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  naziv    TEXT    NOT NULL UNIQUE,
  aktivna  INTEGER NOT NULL DEFAULT 1
);

-- Nadležne službe kojima se dodeljuju prijave (US-12, EN-03)
CREATE TABLE IF NOT EXISTS sluzba (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  naziv  TEXT NOT NULL UNIQUE,
  opis   TEXT
);

-- Prijava problema (US-02, US-04, US-08, US-09, US-12)
CREATE TABLE IF NOT EXISTS prijava (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  naslov            TEXT    NOT NULL,              -- kratak naziv problema (iz dizajna)
  opis              TEXT    NOT NULL,

  -- Lokacija je obavezna: adresa ILI tačka na mapi
  adresa            TEXT,
  lat               REAL,
  lng               REAL,

  status            TEXT    NOT NULL DEFAULT 'NA_CEKANJU'
                    CHECK (status IN ('NA_CEKANJU', 'PRIHVACENA', 'U_OBRADI', 'RESENA', 'ODBIJENA')),
  razlog_odbijanja  TEXT,                          -- US-09: obavezan kad je status ODBIJENA

  podnosilac_id     INTEGER NOT NULL REFERENCES korisnik(id),
  kategorija_id     INTEGER NOT NULL REFERENCES kategorija(id),

  sluzba_id         INTEGER REFERENCES sluzba(id), -- US-12: dodela nadležnoj službi
  dodeljena         TEXT,

  kreirana          TEXT    NOT NULL DEFAULT (datetime('now')),
  izmenjena         TEXT    NOT NULL DEFAULT (datetime('now')),

  CHECK (adresa IS NOT NULL OR (lat IS NOT NULL AND lng IS NOT NULL)),
  CHECK (status <> 'ODBIJENA' OR razlog_odbijanja IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_prijava_podnosilac ON prijava(podnosilac_id);
CREATE INDEX IF NOT EXISTS idx_prijava_status     ON prijava(status);

-- US-09: sistem čuva svaku promenu statusa i vreme promene
CREATE TABLE IF NOT EXISTS istorija_statusa (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  prijava_id    INTEGER NOT NULL REFERENCES prijava(id) ON DELETE CASCADE,
  stari_status  TEXT,
  novi_status   TEXT    NOT NULL,
  promenio_id   INTEGER NOT NULL REFERENCES korisnik(id),
  vreme         TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_istorija_prijava ON istorija_statusa(prijava_id);

-- EN-04, US-03: fotografija uz prijavu – najviše jedna po prijavi.
-- Sama slika je fajl na disku (folder UPLOAD_DIR); ovde se čuva samo ime fajla.
CREATE TABLE IF NOT EXISTS fotografija (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  prijava_id  INTEGER NOT NULL UNIQUE REFERENCES prijava(id) ON DELETE CASCADE,
  ime_fajla   TEXT    NOT NULL UNIQUE,             -- nasumično ime (UUID.jpg), nikad ime koje je poslao korisnik
  sirina      INTEGER NOT NULL,                    -- u pikselima, posle obrade
  visina      INTEGER NOT NULL,
  velicina    INTEGER NOT NULL,                    -- u bajtovima, posle obrade
  javna       INTEGER NOT NULL DEFAULT 0,          -- US-03: 1 tek kad službenik pregleda prijavu
  kreirana    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- EN-05, US-06: obaveštenje podnosiocu o promeni na njegovoj prijavi.
-- Upisuje se u istoj transakciji sa promenom statusa ili dodelom službe.
CREATE TABLE IF NOT EXISTS obavestenje (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  korisnik_id   INTEGER NOT NULL REFERENCES korisnik(id),         -- kome je namenjeno (podnosilac prijave)
  prijava_id    INTEGER NOT NULL REFERENCES prijava(id) ON DELETE CASCADE,
  tip           TEXT    NOT NULL
                CHECK (tip IN ('PROMENA_STATUSA', 'DODELA_SLUZBE')),
  stari_status  TEXT,                                             -- samo za PROMENA_STATUSA
  novi_status   TEXT,
  poruka        TEXT    NOT NULL,                                 -- gotov tekst za prikaz, pravi ga server
  procitano     INTEGER NOT NULL DEFAULT 0,
  kreirano      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Lista i brojač nepročitanih uvek traže obaveštenja jednog korisnika
CREATE INDEX IF NOT EXISTS idx_obavestenje_korisnik ON obavestenje(korisnik_id, procitano);

-- US-13: građanin označava prijavu kao mogući duplikat (opciono i koje prijave).
-- Oznaka je samo podatak za službenika: ne menja status prijave i ništa ne briše.
-- Jedan korisnik istu prijavu može označiti samo jednom.
CREATE TABLE IF NOT EXISTS oznaka_duplikata (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  prijava_id   INTEGER NOT NULL REFERENCES prijava(id) ON DELETE CASCADE,  -- prijava koja je možda duplikat
  korisnik_id  INTEGER NOT NULL REFERENCES korisnik(id),                   -- građanin koji je označio
  original_id  INTEGER REFERENCES prijava(id),                             -- prijava koju duplira (nije obavezno)
  napomena     TEXT,                                                       -- do 300 znakova
  kreirana     TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (prijava_id, korisnik_id)
);

-- Tabele za kasnije sprintove dodajemo kada te priče uđu u sprint:
-- komentar (US-07), glas (US-11), ocena (US-15).
