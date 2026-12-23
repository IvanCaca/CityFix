// Zajednička provera podataka o korisniku – koriste je registracija (US-01)
// i administracija naloga (US-10), da bi pravila i poruke bili isti na oba mesta.
import { db } from "./db/index.js";

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KORISNICKO_IME_FORMAT = /^[a-zA-Z0-9._-]{3,30}$/;
const MIN_DUZINA_LOZINKE = 8;
export const MAX_DUZINA_LOZINKE = 64;
const MAX_DUZINA_IMENA = 50; // važi i za prezime
const MAX_DUZINA_EMAILA = 254;

// Provera jednog polja: od poslate vrednosti pravi vrednost za bazu i,
// ako nešto nije u redu, poruku za prikaz ispod tog polja na formi.
const PROVERE = {
  ime(v) {
    const ime = String(v ?? "").trim();
    if (!ime) return { vrednost: ime, greska: "Ime je obavezno" };
    if (ime.length > MAX_DUZINA_IMENA)
      return { vrednost: ime, greska: `Ime može imati najviše ${MAX_DUZINA_IMENA} znakova` };
    return { vrednost: ime };
  },

  prezime(v) {
    const prezime = String(v ?? "").trim();
    if (!prezime) return { vrednost: prezime, greska: "Prezime je obavezno" };
    if (prezime.length > MAX_DUZINA_IMENA)
      return { vrednost: prezime, greska: `Prezime može imati najviše ${MAX_DUZINA_IMENA} znakova` };
    return { vrednost: prezime };
  },

  korisnickoIme(v) {
    const korisnickoIme = String(v ?? "").trim();
    if (!korisnickoIme) return { vrednost: korisnickoIme, greska: "Korisničko ime je obavezno" };
    if (!KORISNICKO_IME_FORMAT.test(korisnickoIme))
      return {
        vrednost: korisnickoIme,
        greska:
          "Korisničko ime mora imati 3–30 znakova: slova a–z i A–Z, brojevi i . _ - " +
          "(slova č, ć, š, ž, đ i razmak nisu dozvoljeni)",
      };
    return { vrednost: korisnickoIme };
  },

  email(v) {
    const email = String(v ?? "").trim().toLowerCase();
    if (!email) return { vrednost: email, greska: "E-mail je obavezan" };
    if (email.length > MAX_DUZINA_EMAILA)
      return { vrednost: email, greska: `E-mail može imati najviše ${MAX_DUZINA_EMAILA} znaka` };
    if (!EMAIL_FORMAT.test(email)) return { vrednost: email, greska: "E-mail adresa nije ispravna" };
    return { vrednost: email };
  },

  // Lozinka se ne trimuje (razmaci su deo lozinke), ali ne sme biti samo od razmaka
  lozinka(v) {
    const lozinka = String(v ?? "");
    if (!lozinka) return { vrednost: lozinka, greska: "Lozinka je obavezna" };
    if (!lozinka.trim()) return { vrednost: lozinka, greska: "Lozinka ne sme da se sastoji samo od razmaka" };
    if (lozinka.length < MIN_DUZINA_LOZINKE)
      return { vrednost: lozinka, greska: `Lozinka mora imati najmanje ${MIN_DUZINA_LOZINKE} znakova` };
    if (lozinka.length > MAX_DUZINA_LOZINKE)
      return { vrednost: lozinka, greska: `Lozinka može imati najviše ${MAX_DUZINA_LOZINKE} znaka` };
    return { vrednost: lozinka };
  },
};

const POLJA_KORISNIKA = Object.keys(PROVERE);

// Proverava podatke o korisniku iz tela zahteva.
// `nazivi` – koja polja se proveravaju (podrazumevano sva, kao kod registracije;
// kod izmene naloga samo ona koja su poslata).
// Vraća { podaci, polja } – ako `polja` nije prazno, zahtev se odbija sa 400.
export function proveriKorisnika(telo, nazivi = POLJA_KORISNIKA) {
  const podaci = {};
  const polja = {};
  for (const naziv of nazivi) {
    const { vrednost, greska } = PROVERE[naziv](telo[naziv]);
    podaci[naziv] = vrednost;
    if (greska) polja[naziv] = greska;
  }
  return { podaci, polja };
}

// Korisničko ime i e-mail moraju biti jedinstveni.
// `izuzetiId` – nalog koji se menja (njegov sopstveni e-mail nije „zauzet”).
// Vraća `polja` sa porukama za zauzete vrednosti – prazno ako je sve slobodno.
export function zauzetaPolja({ korisnickoIme, email }, izuzetiId = null) {
  const postojeci = db
    .prepare(
      `SELECT korisnicko_ime, email FROM korisnik
       WHERE (korisnicko_ime = ? OR email = ?) AND id IS NOT ?`
    )
    .all(korisnickoIme ?? null, email ?? null, izuzetiId);

  const polja = {};
  if (korisnickoIme !== undefined && postojeci.some((k) => k.korisnicko_ime === korisnickoIme))
    polja.korisnickoIme = "Korisničko ime je zauzeto";
  if (email !== undefined && postojeci.some((k) => k.email === email))
    polja.email = "Nalog sa ovom e-mail adresom već postoji";
  return polja;
}
