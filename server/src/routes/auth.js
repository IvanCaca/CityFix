// US-01 Registracija korisnika i US-16 Prijava na sistem
import { Router } from "express";
import bcrypt from "bcryptjs";
import { db } from "../db/index.js";
import { napraviToken, prijavljen } from "../middleware/auth.js";

const router = Router();

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KORISNICKO_IME_FORMAT = /^[a-zA-Z0-9._-]{3,30}$/;
const MIN_DUZINA_LOZINKE = 8;
const MAX_DUZINA_LOZINKE = 64;
const MAX_DUZINA_IMENA = 50; // važi i za prezime
const MAX_DUZINA_EMAILA = 254;

// Podaci o korisniku koje šaljemo frontendu (bez lozinke)
function javniPodaci(k) {
  return {
    id: k.id,
    ime: k.ime,
    prezime: k.prezime,
    korisnickoIme: k.korisnicko_ime,
    uloga: k.uloga,
  };
}

// ---------------------------------------------------------------------------
// US-01: POST /api/auth/registracija
// Telo: { ime, prezime, korisnickoIme, email, lozinka }
// Odgovor: 201 { id }  ili  400/409 { greska, polja }
// ---------------------------------------------------------------------------
router.post("/registracija", (req, res) => {
  const telo = req.body ?? {};
  const ime = String(telo.ime ?? "").trim();
  const prezime = String(telo.prezime ?? "").trim();
  const korisnickoIme = String(telo.korisnickoIme ?? "").trim();
  const email = String(telo.email ?? "").trim().toLowerCase();
  const lozinka = String(telo.lozinka ?? "");

  // Kriterijum: sistem proverava obavezna polja i format e-maila.
  // `polja` kaže frontendu ispod kog polja da prikaže poruku.
  const polja = {};
  if (!ime) polja.ime = "Ime je obavezno";
  else if (ime.length > MAX_DUZINA_IMENA)
    polja.ime = `Ime može imati najviše ${MAX_DUZINA_IMENA} znakova`;
  if (!prezime) polja.prezime = "Prezime je obavezno";
  else if (prezime.length > MAX_DUZINA_IMENA)
    polja.prezime = `Prezime može imati najviše ${MAX_DUZINA_IMENA} znakova`;
  if (!korisnickoIme) polja.korisnickoIme = "Korisničko ime je obavezno";
  else if (!KORISNICKO_IME_FORMAT.test(korisnickoIme))
    polja.korisnickoIme =
      "Korisničko ime mora imati 3–30 znakova: slova a–z i A–Z, brojevi i . _ - " +
      "(slova č, ć, š, ž, đ i razmak nisu dozvoljeni)";
  if (!email) polja.email = "E-mail je obavezan";
  else if (email.length > MAX_DUZINA_EMAILA)
    polja.email = `E-mail može imati najviše ${MAX_DUZINA_EMAILA} znaka`;
  else if (!EMAIL_FORMAT.test(email)) polja.email = "E-mail adresa nije ispravna";
  // Lozinka se ne trimuje (razmaci su deo lozinke), ali ne sme biti samo od razmaka
  if (!lozinka) polja.lozinka = "Lozinka je obavezna";
  else if (!lozinka.trim()) polja.lozinka = "Lozinka ne sme da se sastoji samo od razmaka";
  else if (lozinka.length < MIN_DUZINA_LOZINKE)
    polja.lozinka = `Lozinka mora imati najmanje ${MIN_DUZINA_LOZINKE} znakova`;
  else if (lozinka.length > MAX_DUZINA_LOZINKE)
    polja.lozinka = `Lozinka može imati najviše ${MAX_DUZINA_LOZINKE} znaka`;

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }

  // Kriterijum: korisničko ime i e-mail moraju biti jedinstveni
  const postojeci = db
    .prepare("SELECT korisnicko_ime, email FROM korisnik WHERE korisnicko_ime = ? OR email = ?")
    .all(korisnickoIme, email);

  if (postojeci.some((k) => k.korisnicko_ime === korisnickoIme))
    polja.korisnickoIme = "Korisničko ime je zauzeto";
  if (postojeci.some((k) => k.email === email))
    polja.email = "Nalog sa ovom e-mail adresom već postoji";

  if (Object.keys(polja).length > 0) {
    return res.status(409).json({ greska: "Korisnik već postoji", polja });
  }

  // Kriterijum: nalog se čuva u sistemu. Uloga je uvek GRADJANIN –
  // službenike i administratore pravi administrator (US-10).
  const lozinkaHash = bcrypt.hashSync(lozinka, 10);
  const rezultat = db
    .prepare(
      `INSERT INTO korisnik (ime, prezime, korisnicko_ime, email, lozinka_hash, uloga)
       VALUES (?, ?, ?, ?, ?, 'GRADJANIN')`
    )
    .run(ime, prezime, korisnickoIme, email, lozinkaHash);

  res.status(201).json({ id: Number(rezultat.lastInsertRowid) });
});

// ---------------------------------------------------------------------------
// US-16: POST /api/auth/prijava
// Telo: { korisnickoIme, lozinka }
// Odgovor: 200 { token, korisnik }  ili  400/401/403 { greska }
// ---------------------------------------------------------------------------
router.post("/prijava", (req, res) => {
  const korisnickoIme = String(req.body?.korisnickoIme ?? "").trim();
  const lozinka = String(req.body?.lozinka ?? "");

  if (!korisnickoIme || !lozinka) {
    return res.status(400).json({ greska: "Unesite korisničko ime i lozinku" });
  }

  // Lozinka duža od dozvoljene ne može biti ispravna – odbijamo je odmah, bez bcrypt poređenja
  if (lozinka.length > MAX_DUZINA_LOZINKE) {
    return res.status(401).json({ greska: "Pogrešno korisničko ime ili lozinka" });
  }

  const korisnik = db.prepare("SELECT * FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme);

  // Ista poruka za pogrešno ime i pogrešnu lozinku – ne otkrivamo koji nalozi postoje
  if (!korisnik || !bcrypt.compareSync(lozinka, korisnik.lozinka_hash)) {
    return res.status(401).json({ greska: "Pogrešno korisničko ime ili lozinka" });
  }

  // Kriterijum: neaktivan nalog ne može da se prijavi
  if (!korisnik.aktivan) {
    return res.status(403).json({ greska: "Nalog je deaktiviran. Obratite se administratoru." });
  }

  // Kriterijum: posle prijave korisnik pristupa funkcijama svoje uloge –
  // frontend na osnovu `korisnik.uloga` bira koji meni i ekrane prikazuje.
  res.json({ token: napraviToken(korisnik), korisnik: javniPodaci(korisnik) });
});

// ---------------------------------------------------------------------------
// GET /api/auth/ja – podaci o trenutno prijavljenom korisniku
// Frontend ga poziva pri učitavanju stranice da proveri da li je token još važeći.
// ---------------------------------------------------------------------------
router.get("/ja", prijavljen, (req, res) => {
  res.json(javniPodaci(req.korisnik));
});

export default router;
