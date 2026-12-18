// US-02 Prijavljivanje problema i US-04 Praćenje statusa prijave
import { Router } from "express";
import { db, transakcija } from "../db/index.js";
import { prijavljen, uloga } from "../middleware/auth.js";

const router = Router();

const MIN_DUZINA_NASLOVA = 3;
const MAX_DUZINA_NASLOVA = 100;
const MAX_DUZINA_OPISA = 2000;
const MAX_DUZINA_ADRESE = 200;

// Da li je vrednost poslata (prazan string i null se računaju kao da nije)
function poslato(vrednost) {
  return vrednost !== undefined && vrednost !== null && vrednost !== "";
}

// Proverava telo zahteva za novu prijavu.
// Vraća { podaci, polja } – ako `polja` nije prazno, prijava se odbija.
function proveriNovuPrijavu(telo) {
  const naslov = String(telo.naslov ?? "").trim();
  const opis = String(telo.opis ?? "").trim();
  const adresa = String(telo.adresa ?? "").trim();
  const imaLat = poslato(telo.lat);
  const imaLng = poslato(telo.lng);

  const polja = {};

  // Kriterijum: naslov i opis su obavezni
  if (!naslov) polja.naslov = "Naslov je obavezan";
  else if (naslov.length < MIN_DUZINA_NASLOVA || naslov.length > MAX_DUZINA_NASLOVA)
    polja.naslov = `Naslov mora imati ${MIN_DUZINA_NASLOVA}–${MAX_DUZINA_NASLOVA} znakova`;

  if (!opis) polja.opis = "Opis je obavezan";
  else if (opis.length > MAX_DUZINA_OPISA)
    polja.opis = `Opis može imati najviše ${MAX_DUZINA_OPISA} znakova`;

  // Kriterijum: kategorija je obavezna i mora biti jedna od aktivnih
  let kategorijaId = null;
  if (!poslato(telo.kategorijaId)) {
    polja.kategorijaId = "Kategorija je obavezna";
  } else {
    // Prihvatamo broj (3) ili broj kao tekst ("3"), jer select na formi šalje tekst
    const k = telo.kategorijaId;
    if (Number.isInteger(k) || (typeof k === "string" && /^\d+$/.test(k))) kategorijaId = Number(k);
    const kategorija = kategorijaId !== null
      ? db.prepare("SELECT id FROM kategorija WHERE id = ? AND aktivna = 1").get(kategorijaId)
      : undefined;
    if (!kategorija) polja.kategorijaId = "Izabrana kategorija ne postoji";
  }

  // Kriterijum: lokacija je obavezna – adresa ili tačka na mapi (oba lat i lng)
  if (adresa.length > MAX_DUZINA_ADRESE)
    polja.adresa = `Adresa može imati najviše ${MAX_DUZINA_ADRESE} znakova`;

  if (imaLat || imaLng) {
    if (!imaLat || !imaLng) {
      polja.lokacija = "Za tačku na mapi potrebne su i geografska širina (lat) i dužina (lng)";
    } else {
      if (typeof telo.lat !== "number" || !Number.isFinite(telo.lat) || telo.lat < -90 || telo.lat > 90)
        polja.lat = "Geografska širina mora biti broj od -90 do 90";
      if (typeof telo.lng !== "number" || !Number.isFinite(telo.lng) || telo.lng < -180 || telo.lng > 180)
        polja.lng = "Geografska dužina mora biti broj od -180 do 180";
    }
  } else if (!adresa) {
    polja.lokacija = "Unesite adresu ili označite lokaciju na mapi";
  }

  return {
    polja,
    podaci: {
      naslov,
      opis,
      kategorijaId,
      adresa: adresa || null,
      lat: imaLat ? telo.lat : null,
      lng: imaLng ? telo.lng : null,
    },
  };
}

// ---------------------------------------------------------------------------
// US-02: POST /api/prijave – građanin prijavljuje problem
// Telo: { naslov, opis, kategorijaId, adresa }  i/ili  { ..., lat, lng }
// Odgovor: 201 { id, status }  ili  400 { greska, polja }
// ---------------------------------------------------------------------------
router.post("/", prijavljen, uloga("GRADJANIN"), (req, res) => {
  const { podaci, polja } = proveriNovuPrijavu(req.body ?? {});

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }

  // Kriterijum: prijava se čuva sa statusom NA_CEKANJU, a početni status
  // se odmah upisuje i u istoriju (US-09) – oba upisa ili nijedan.
  const id = transakcija(() => {
    const rezultat = db
      .prepare(
        `INSERT INTO prijava (naslov, opis, adresa, lat, lng, status, podnosilac_id, kategorija_id)
         VALUES (?, ?, ?, ?, ?, 'NA_CEKANJU', ?, ?)`
      )
      .run(
        podaci.naslov,
        podaci.opis,
        podaci.adresa,
        podaci.lat,
        podaci.lng,
        req.korisnik.id,
        podaci.kategorijaId
      );
    const prijavaId = Number(rezultat.lastInsertRowid);

    db.prepare(
      `INSERT INTO istorija_statusa (prijava_id, stari_status, novi_status, promenio_id)
       VALUES (?, NULL, 'NA_CEKANJU', ?)`
    ).run(prijavaId, req.korisnik.id);

    return prijavaId;
  });

  res.status(201).json({ id, status: "NA_CEKANJU" });
});

// ---------------------------------------------------------------------------
// US-04: praćenje statusa prijave
// ---------------------------------------------------------------------------

const STATUSI = ["NA_CEKANJU", "PRIHVACENA", "U_OBRADI", "RESENA", "ODBIJENA"];

// Zajednički deo upita za listu i detalje prijave
const UPIT_PRIJAVE = `
  SELECT p.id, p.naslov, p.opis, p.adresa, p.lat, p.lng, p.status, p.kreirana, p.izmenjena,
         p.podnosilac_id, k.id AS kategorija_id, k.naziv AS kategorija_naziv,
         s.id AS sluzba_id, s.naziv AS sluzba_naziv
  FROM prijava p
  JOIN kategorija k ON k.id = p.kategorija_id
  LEFT JOIN sluzba s ON s.id = p.sluzba_id
`;

// Prijava u obliku koji šaljemo frontendu
function javnaPrijava(p) {
  return {
    id: p.id,
    naslov: p.naslov,
    opis: p.opis,
    kategorija: { id: p.kategorija_id, naziv: p.kategorija_naziv },
    adresa: p.adresa,
    lat: p.lat,
    lng: p.lng,
    status: p.status,
    kreirana: p.kreirana,
    izmenjena: p.izmenjena,
  };
}

// ---------------------------------------------------------------------------
// US-04: GET /api/prijave/moje?status=NA_CEKANJU – prijave prijavljenog građanina
// Odgovor: 200 [ { id, naslov, opis, kategorija, adresa, lat, lng, status, kreirana, izmenjena } ]
// ---------------------------------------------------------------------------
router.get("/moje", prijavljen, uloga("GRADJANIN"), (req, res) => {
  const status = req.query.status;

  // Prazan status (?status=) znači „sve”, kao opcija „Sve” u filteru na ekranu
  if (status !== undefined && status !== "" && !STATUSI.includes(status)) {
    return res.status(400).json({ greska: `Nepoznat status. Dozvoljeni: ${STATUSI.join(", ")}` });
  }

  // Kriterijum: građanin vidi samo svoje prijave, najnovije prve
  const prijave = status
    ? db
        .prepare(`${UPIT_PRIJAVE} WHERE p.podnosilac_id = ? AND p.status = ? ORDER BY p.kreirana DESC, p.id DESC`)
        .all(req.korisnik.id, status)
    : db
        .prepare(`${UPIT_PRIJAVE} WHERE p.podnosilac_id = ? ORDER BY p.kreirana DESC, p.id DESC`)
        .all(req.korisnik.id);

  res.json(prijave.map(javnaPrijava));
});

// ---------------------------------------------------------------------------
// US-04: GET /api/prijave/:id – detalji prijave sa istorijom statusa
// Odgovor: 200 { ...prijava, sluzba, istorija }  ili  400/403/404 { greska }
// ---------------------------------------------------------------------------
router.get("/:id", prijavljen, (req, res) => {
  // Službenički pregled prijava dolazi u US-08
  if (req.korisnik.uloga !== "GRADJANIN") {
    return res.status(403).json({ greska: "Pregled pojedinačne prijave za službenike još nije dostupan" });
  }

  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ greska: "Neispravan broj prijave" });
  }

  const p = db.prepare(`${UPIT_PRIJAVE} WHERE p.id = ?`).get(Number(req.params.id));

  // Kriterijum: građanin vidi samo svoju prijavu. Za tuđu vraćamo isti
  // odgovor kao za nepostojeću – ne otkrivamo da ona postoji.
  if (!p || p.podnosilac_id !== req.korisnik.id) {
    return res.status(404).json({ greska: "Prijava ne postoji" });
  }

  // Kriterijum: građanin vidi sve promene statusa, od najstarije
  const istorija = db
    .prepare(
      `SELECT stari_status AS stariStatus, novi_status AS noviStatus, vreme
       FROM istorija_statusa WHERE prijava_id = ? ORDER BY vreme, id`
    )
    .all(p.id);

  res.json({
    ...javnaPrijava(p),
    sluzba: p.sluzba_id ? { id: p.sluzba_id, naziv: p.sluzba_naziv } : null,
    istorija,
  });
});

export default router;
