// US-01 Registracija korisnika i US-16 Prijava na sistem
import { Router } from "express";
import bcrypt from "bcryptjs";
import { db } from "../db/index.js";
import { napraviToken, prijavljen } from "../middleware/auth.js";
import { proveriKorisnika, zauzetaPolja, MAX_DUZINA_LOZINKE } from "../validacija.js";
import {
  previseZahteva,
  cekanjeZaRegistraciju,
  zabeleziRegistraciju,
  cekanjeZaPrijavu,
  zabeleziNeuspesnuPrijavu,
  zabeleziUspesnuPrijavu,
} from "../ogranicenja.js";

const router = Router();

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
// Odgovor: 201 { id }  ili  400/409 { greska, polja }  ili  429 { greska } + Retry-After
// ---------------------------------------------------------------------------
router.post("/registracija", (req, res) => {
  // EN-07: najviše MAX_REGISTRACIJA_PO_SATU novih naloga na sat sa iste IP adrese
  const cekanje = cekanjeZaRegistraciju(req.ip);
  if (cekanje > 0) {
    return previseZahteva(res, cekanje, "Sa ove adrese je napravljeno previše novih naloga.");
  }

  // Kriterijum: sistem proverava obavezna polja i format e-maila.
  // `polja` kaže frontendu ispod kog polja da prikaže poruku.
  // Pravila su u validacija.js – ista važe i kad administrator pravi nalog (US-10).
  const { podaci, polja } = proveriKorisnika(req.body ?? {});

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }

  // Kriterijum: korisničko ime i e-mail moraju biti jedinstveni
  const zauzeto = zauzetaPolja(podaci);
  if (Object.keys(zauzeto).length > 0) {
    return res.status(409).json({ greska: "Korisnik već postoji", polja: zauzeto });
  }

  // Kriterijum: nalog se čuva u sistemu. Uloga je uvek GRADJANIN –
  // službenike i administratore pravi administrator (US-10).
  const lozinkaHash = bcrypt.hashSync(podaci.lozinka, 10);
  const rezultat = db
    .prepare(
      `INSERT INTO korisnik (ime, prezime, korisnicko_ime, email, lozinka_hash, uloga)
       VALUES (?, ?, ?, ?, ?, 'GRADJANIN')`
    )
    .run(podaci.ime, podaci.prezime, podaci.korisnickoIme, podaci.email, lozinkaHash);

  // Broje se samo napravljeni nalozi – neispravan ili zauzet podatak se ne računa
  zabeleziRegistraciju(req.ip);

  res.status(201).json({ id: Number(rezultat.lastInsertRowid) });
});

// ---------------------------------------------------------------------------
// US-16: POST /api/auth/prijava
// Telo: { korisnickoIme, lozinka }
// Odgovor: 200 { token, korisnik }  ili  400/401/403 { greska }  ili  429 { greska } + Retry-After
// ---------------------------------------------------------------------------
router.post("/prijava", (req, res) => {
  const korisnickoIme = String(req.body?.korisnickoIme ?? "").trim();
  const lozinka = String(req.body?.lozinka ?? "");

  if (!korisnickoIme || !lozinka) {
    return res.status(400).json({ greska: "Unesite korisničko ime i lozinku" });
  }

  // EN-07: posle MAX_NEUSPESNIH_PRIJAVA pogrešnih lozinki ime je zaključano.
  // Dok traje zaključavanje odbija se i tačna lozinka, a poruka je ista za
  // postojeće i nepostojeće ime – ne otkriva da li nalog postoji.
  const cekanje = cekanjeZaPrijavu(korisnickoIme);
  if (cekanje > 0) {
    return previseZahteva(res, cekanje, "Previše neuspešnih pokušaja prijave.");
  }

  // Lozinka duža od dozvoljene ne može biti ispravna – odbijamo je odmah, bez bcrypt poređenja
  if (lozinka.length > MAX_DUZINA_LOZINKE) {
    zabeleziNeuspesnuPrijavu(korisnickoIme);
    return res.status(401).json({ greska: "Pogrešno korisničko ime ili lozinka" });
  }

  const korisnik = db.prepare("SELECT * FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme);

  // Ista poruka za pogrešno ime i pogrešnu lozinku – ne otkrivamo koji nalozi postoje
  if (!korisnik || !bcrypt.compareSync(lozinka, korisnik.lozinka_hash)) {
    zabeleziNeuspesnuPrijavu(korisnickoIme);
    return res.status(401).json({ greska: "Pogrešno korisničko ime ili lozinka" });
  }

  // Kriterijum: neaktivan nalog ne može da se prijavi
  if (!korisnik.aktivan) {
    return res.status(403).json({ greska: "Nalog je deaktiviran. Obratite se administratoru." });
  }

  // EN-07: uspešna prijava briše brojač neuspešnih pokušaja za ovo ime
  zabeleziUspesnuPrijavu(korisnickoIme);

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
