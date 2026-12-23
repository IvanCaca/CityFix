// US-10 Upravljanje korisnicima i US-17 Upravljanje kategorijama problema
// Sve rute u ovom fajlu su samo za administratora.
import { Router } from "express";
import bcrypt from "bcryptjs";
import { db } from "../db/index.js";
import { prijavljen, uloga } from "../middleware/auth.js";
import { proveriKorisnika, zauzetaPolja } from "../validacija.js";

const router = Router();

// Kriterijum US-10: pristup administraciji nije dozvoljen građaninu (ni službeniku).
// Važi za svaku rutu ispod: bez tokena 401, druga uloga 403.
router.use(prijavljen, uloga("ADMIN"));

const ULOGE = ["GRADJANIN", "SLUZBENIK", "ADMIN"];
const PORUKA_NEPOZNATA_ULOGA = `Nepoznata uloga. Dozvoljene: ${ULOGE.join(", ")}`;

const MIN_DUZINA_NAZIVA = 2;
const MAX_DUZINA_NAZIVA = 60;

// Liste se slažu po srpskoj latinici (c, č, ć, d, dž, đ …), bez obzira na velika i mala slova
const azbucnoPoredjenje = new Intl.Collator("sr-Latn", { sensitivity: "base" }).compare;

function ispravanId(id) {
  return /^\d+$/.test(id);
}

// Da li je polje uopšte poslato u telu zahteva (i null se računa kao poslato)
function imaPolje(telo, naziv) {
  return Object.hasOwn(telo, naziv) && telo[naziv] !== undefined;
}

// Prihvatamo true/false, a zbog formi i 1/0. Vraća true, false ili null (neispravno).
function daNe(vrednost) {
  if (vrednost === true || vrednost === 1) return true;
  if (vrednost === false || vrednost === 0) return false;
  return null;
}

// ===========================================================================
// US-10: korisnički nalozi
// ===========================================================================

// lozinka_hash se namerno ne čita – nikad ne izlazi iz baze ka frontendu
const UPIT_KORISNIKA = `
  SELECT k.id, k.ime, k.prezime, k.korisnicko_ime, k.email, k.uloga, k.aktivan, k.kreiran,
         (SELECT COUNT(*) FROM prijava p WHERE p.podnosilac_id = k.id) AS broj_prijava
  FROM korisnik k
`;

// Korisnik u obliku koji šaljemo frontendu
function javniKorisnik(k) {
  return {
    id: k.id,
    ime: k.ime,
    prezime: k.prezime,
    korisnickoIme: k.korisnicko_ime,
    email: k.email,
    uloga: k.uloga,
    aktivan: Boolean(k.aktivan),
    kreiran: k.kreiran,
    brojPrijava: k.broj_prijava,
  };
}

function ucitajKorisnika(id) {
  return db.prepare(`${UPIT_KORISNIKA} WHERE k.id = ?`).get(Number(id));
}

// ---------------------------------------------------------------------------
// US-10: GET /api/admin/korisnici?uloga=&aktivan=&pretraga=
// Odgovor: 200 [ { id, ime, prezime, korisnickoIme, email, uloga, aktivan, kreiran, brojPrijava } ]
// ---------------------------------------------------------------------------
router.get("/korisnici", (req, res) => {
  const trazenaUloga = req.query.uloga;
  const aktivan = req.query.aktivan;
  const pretraga = String(req.query.pretraga ?? "").trim();

  // Prazan filter (?uloga=) znači „sve”, kao kod filtera za prijave
  if (trazenaUloga !== undefined && trazenaUloga !== "" && !ULOGE.includes(trazenaUloga)) {
    return res.status(400).json({ greska: PORUKA_NEPOZNATA_ULOGA });
  }
  if (aktivan !== undefined && aktivan !== "" && aktivan !== "1" && aktivan !== "0") {
    return res.status(400).json({ greska: "Filter aktivan može biti 1 (aktivni) ili 0 (deaktivirani)" });
  }

  const uslovi = [];
  const parametri = [];

  if (trazenaUloga) {
    uslovi.push("k.uloga = ?");
    parametri.push(trazenaUloga);
  }
  if (aktivan) {
    uslovi.push("k.aktivan = ?");
    parametri.push(Number(aktivan));
  }
  if (pretraga) {
    // Bez obzira na velika i mala slova, radi i sa č, ć, š, ž, đ (kao pretraga prijava)
    const trazeno = pretraga.toLocaleLowerCase("sr");
    uslovi.push(
      `(instr(mala_slova(k.ime), ?) > 0 OR instr(mala_slova(k.prezime), ?) > 0
        OR instr(mala_slova(k.korisnicko_ime), ?) > 0 OR instr(mala_slova(k.email), ?) > 0)`
    );
    parametri.push(trazeno, trazeno, trazeno, trazeno);
  }

  const where = uslovi.length > 0 ? `WHERE ${uslovi.join(" AND ")}` : "";
  const korisnici = db.prepare(`${UPIT_KORISNIKA} ${where}`).all(...parametri);

  // Kriterijum: administrator vidi listu naloga – po prezimenu, pa po imenu
  korisnici.sort(
    (a, b) => azbucnoPoredjenje(a.prezime, b.prezime) || azbucnoPoredjenje(a.ime, b.ime) || a.id - b.id
  );

  res.json(korisnici.map(javniKorisnik));
});

// ---------------------------------------------------------------------------
// US-10: POST /api/admin/korisnici – administrator pravi nalog sa bilo kojom ulogom
// Telo: { ime, prezime, korisnickoIme, email, lozinka, uloga }
// Odgovor: 201 { ...korisnik kao u listi }  ili  400/409 { greska, polja }
// ---------------------------------------------------------------------------
router.post("/korisnici", (req, res) => {
  const telo = req.body ?? {};

  // Ista pravila kao kod registracije (validacija.js), plus obavezna uloga
  const { podaci, polja } = proveriKorisnika(telo);
  if (telo.uloga === undefined || telo.uloga === null || telo.uloga === "") polja.uloga = "Uloga je obavezna";
  else if (!ULOGE.includes(telo.uloga)) polja.uloga = PORUKA_NEPOZNATA_ULOGA;

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }

  const zauzeto = zauzetaPolja(podaci);
  if (Object.keys(zauzeto).length > 0) {
    return res.status(409).json({ greska: "Korisnik već postoji", polja: zauzeto });
  }

  const rezultat = db
    .prepare(
      `INSERT INTO korisnik (ime, prezime, korisnicko_ime, email, lozinka_hash, uloga)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(
      podaci.ime,
      podaci.prezime,
      podaci.korisnickoIme,
      podaci.email,
      bcrypt.hashSync(podaci.lozinka, 10),
      telo.uloga
    );

  res.status(201).json(javniKorisnik(ucitajKorisnika(rezultat.lastInsertRowid)));
});

// ---------------------------------------------------------------------------
// US-10: PATCH /api/admin/korisnici/:id – izmena podataka, uloge i aktivnosti naloga
// Telo: bilo šta od { ime, prezime, email, uloga, aktivan } – menja se samo poslato
// Odgovor: 200 { ...korisnik kao u listi }  ili  400/409 { greska [, polja] } / 404 { greska }
// ---------------------------------------------------------------------------
router.patch("/korisnici/:id", (req, res) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: "Neispravan broj korisnika" });
  }
  const korisnik = ucitajKorisnika(req.params.id);
  if (!korisnik) {
    return res.status(404).json({ greska: "Korisnik ne postoji" });
  }

  const telo = req.body ?? {};
  const polja = {};

  // Korisničko ime je trajno, a lozinku ovde ne menjamo
  if (imaPolje(telo, "korisnickoIme")) polja.korisnickoIme = "Korisničko ime se ne može menjati";
  if (imaPolje(telo, "lozinka")) polja.lozinka = "Lozinka se ne može menjati na ovom mestu";

  // Ime, prezime i e-mail – ista pravila kao kod registracije, ali samo za poslata polja
  const provera = proveriKorisnika(telo, ["ime", "prezime", "email"].filter((n) => imaPolje(telo, n)));
  Object.assign(polja, provera.polja);
  const izmene = { ...provera.podaci };

  if (imaPolje(telo, "uloga")) {
    if (!ULOGE.includes(telo.uloga)) polja.uloga = PORUKA_NEPOZNATA_ULOGA;
    else izmene.uloga = telo.uloga;
  }
  if (imaPolje(telo, "aktivan")) {
    const aktivan = daNe(telo.aktivan);
    if (aktivan === null) polja.aktivan = "Aktivan mora biti true ili false";
    else izmene.aktivan = aktivan;
  }

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }
  if (Object.keys(izmene).length === 0) {
    return res.status(400).json({ greska: "Nema podataka za izmenu" });
  }

  if (izmene.email !== undefined) {
    const zauzeto = zauzetaPolja({ email: izmene.email }, korisnik.id);
    if (Object.keys(zauzeto).length > 0) {
      return res.status(409).json({ greska: "Korisnik već postoji", polja: zauzeto });
    }
  }

  // Zaštita od zaključavanja: u sistemu uvek mora ostati bar jedan aktivan administrator,
  // a administrator ne može sam sebe da deaktivira ni da sebi oduzme ulogu ADMIN.
  const bioAktivanAdmin = korisnik.uloga === "ADMIN" && korisnik.aktivan;
  const ostajeAktivanAdmin = (izmene.uloga ?? korisnik.uloga) === "ADMIN" && (izmene.aktivan ?? Boolean(korisnik.aktivan));
  if (bioAktivanAdmin && !ostajeAktivanAdmin) {
    const ostaliAdmini = db
      .prepare("SELECT COUNT(*) AS n FROM korisnik WHERE uloga = 'ADMIN' AND aktivan = 1 AND id <> ?")
      .get(korisnik.id).n;
    if (ostaliAdmini === 0) {
      return res.status(400).json({ greska: "U sistemu mora ostati bar jedan aktivan administrator" });
    }
  }
  if (korisnik.id === req.korisnik.id) {
    if (izmene.aktivan === false) {
      return res.status(400).json({ greska: "Ne možete deaktivirati sopstveni nalog" });
    }
    if (izmene.uloga !== undefined && izmene.uloga !== "ADMIN") {
      return res.status(400).json({ greska: "Ne možete sebi oduzeti ulogu administratora" });
    }
  }

  // Jedan UPDATE sa samo poslatim kolonama. Ključevi u `izmene` mogu biti samo
  // ime, prezime, email, uloga i aktivan (postavlja ih kod iznad), a vrednosti idu kao parametri (?).
  const delovi = Object.keys(izmene).map((n) => `${n} = ?`);
  const vrednosti = Object.values(izmene).map((v) => (typeof v === "boolean" ? Number(v) : v));
  db.prepare(`UPDATE korisnik SET ${delovi.join(", ")} WHERE id = ?`).run(...vrednosti, korisnik.id);

  // Deaktiviran korisnik odmah gubi pristup: middleware `prijavljen` pri svakom
  // zahtevu čita nalog iz baze i odbija neaktivan (401), čak i sa starim tokenom.
  res.json(javniKorisnik(ucitajKorisnika(korisnik.id)));
});

// ===========================================================================
// US-17: kategorije problema
// ===========================================================================

const UPIT_KATEGORIJE = `
  SELECT k.id, k.naziv, k.aktivna,
         (SELECT COUNT(*) FROM prijava p WHERE p.kategorija_id = k.id) AS broj_prijava
  FROM kategorija k
`;

function javnaKategorija(k) {
  return { id: k.id, naziv: k.naziv, aktivna: Boolean(k.aktivna), brojPrijava: k.broj_prijava };
}

function ucitajKategoriju(id) {
  return db.prepare(`${UPIT_KATEGORIJE} WHERE k.id = ?`).get(Number(id));
}

const PORUKA_NEISPRAVNA_KATEGORIJA = "Neispravan broj kategorije";
const PORUKA_KATEGORIJA_NE_POSTOJI = "Kategorija ne postoji";

// Proverava naziv kategorije. Vraća { naziv, greska }.
function proveriNaziv(vrednost) {
  const naziv = String(vrednost ?? "").trim();
  if (!naziv) return { naziv, greska: "Naziv kategorije je obavezan" };
  if (naziv.length < MIN_DUZINA_NAZIVA || naziv.length > MAX_DUZINA_NAZIVA)
    return { naziv, greska: `Naziv kategorije mora imati ${MIN_DUZINA_NAZIVA}–${MAX_DUZINA_NAZIVA} znakova` };
  return { naziv };
}

// Naziv je jedinstven bez obzira na velika i mala slova („Rasveta” = „RASVETA”, „Čistoća” = „čistoća”)
function nazivZauzet(naziv, izuzetiId = null) {
  return Boolean(
    db
      .prepare("SELECT id FROM kategorija WHERE mala_slova(naziv) = ? AND id IS NOT ?")
      .get(naziv.toLocaleLowerCase("sr"), izuzetiId)
  );
}

const ODGOVOR_NAZIV_ZAUZET = {
  greska: "Kategorija već postoji",
  polja: { naziv: "Kategorija sa ovim nazivom već postoji" },
};

// ---------------------------------------------------------------------------
// US-17: GET /api/admin/kategorije – sve kategorije, i neaktivne
// Odgovor: 200 [ { id, naziv, aktivna, brojPrijava } ], po nazivu
// ---------------------------------------------------------------------------
router.get("/kategorije", (req, res) => {
  const kategorije = db.prepare(UPIT_KATEGORIJE).all();
  kategorije.sort((a, b) => azbucnoPoredjenje(a.naziv, b.naziv) || a.id - b.id);
  res.json(kategorije.map(javnaKategorija));
});

// ---------------------------------------------------------------------------
// US-17: POST /api/admin/kategorije – nova kategorija
// Telo: { naziv }
// Odgovor: 201 { id, naziv, aktivna, brojPrijava }  ili  400/409 { greska, polja }
// ---------------------------------------------------------------------------
router.post("/kategorije", (req, res) => {
  const { naziv, greska } = proveriNaziv(req.body?.naziv);
  if (greska) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja: { naziv: greska } });
  }
  if (nazivZauzet(naziv)) {
    return res.status(409).json(ODGOVOR_NAZIV_ZAUZET);
  }

  // Kriterijum: nova kategorija je odmah aktivna, pa se odmah nudi u formi za prijavu (US-02)
  const rezultat = db.prepare("INSERT INTO kategorija (naziv, aktivna) VALUES (?, 1)").run(naziv);
  res.status(201).json(javnaKategorija(ucitajKategoriju(rezultat.lastInsertRowid)));
});

// ---------------------------------------------------------------------------
// US-17: PATCH /api/admin/kategorije/:id – preimenovanje i aktiviranje/deaktiviranje
// Telo: { naziv?, aktivna? }
// Odgovor: 200 { id, naziv, aktivna, brojPrijava }  ili  400/409 { greska [, polja] } / 404 { greska }
// ---------------------------------------------------------------------------
router.patch("/kategorije/:id", (req, res) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVNA_KATEGORIJA });
  }
  const kategorija = ucitajKategoriju(req.params.id);
  if (!kategorija) {
    return res.status(404).json({ greska: PORUKA_KATEGORIJA_NE_POSTOJI });
  }

  const telo = req.body ?? {};
  const polja = {};
  const izmene = {};

  if (imaPolje(telo, "naziv")) {
    const { naziv, greska } = proveriNaziv(telo.naziv);
    if (greska) polja.naziv = greska;
    else izmene.naziv = naziv;
  }
  if (imaPolje(telo, "aktivna")) {
    const aktivna = daNe(telo.aktivna);
    if (aktivna === null) polja.aktivna = "Aktivna mora biti true ili false";
    else izmene.aktivna = aktivna;
  }

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }
  if (Object.keys(izmene).length === 0) {
    return res.status(400).json({ greska: "Nema podataka za izmenu" });
  }
  if (izmene.naziv !== undefined && nazivZauzet(izmene.naziv, kategorija.id)) {
    return res.status(409).json(ODGOVOR_NAZIV_ZAUZET);
  }

  // Deaktivirana kategorija ostaje na postojećim prijavama, ali se više ne nudi u formi
  db.prepare("UPDATE kategorija SET naziv = ?, aktivna = ? WHERE id = ?").run(
    izmene.naziv ?? kategorija.naziv,
    Number(izmene.aktivna ?? Boolean(kategorija.aktivna)),
    kategorija.id
  );

  res.json(javnaKategorija(ucitajKategoriju(kategorija.id)));
});

// ---------------------------------------------------------------------------
// US-17: DELETE /api/admin/kategorije/:id – brisanje nekorišćene kategorije
// Odgovor: 204 (bez tela)  ili  400/404/409 { greska }
// ---------------------------------------------------------------------------
router.delete("/kategorije/:id", (req, res) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVNA_KATEGORIJA });
  }
  const kategorija = ucitajKategoriju(req.params.id);
  if (!kategorija) {
    return res.status(404).json({ greska: PORUKA_KATEGORIJA_NE_POSTOJI });
  }

  // Kriterijum: ne može se ukloniti kategorija koja se koristi u postojećim prijavama
  if (kategorija.broj_prijava > 0) {
    return res.status(409).json({
      greska:
        `Kategorija se koristi u prijavama (${kategorija.broj_prijava}) i ne može se obrisati. ` +
        "Umesto brisanja je deaktivirajte.",
    });
  }

  db.prepare("DELETE FROM kategorija WHERE id = ?").run(kategorija.id);
  res.status(204).end();
});

export default router;
