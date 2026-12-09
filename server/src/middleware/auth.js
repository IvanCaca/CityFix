// Zaštita ruta (US-16): ko je prijavljen i koju ulogu ima.
//
// Upotreba u ruti:
//   router.get("/moje", prijavljen, handler)                         – bilo koji prijavljeni korisnik
//   router.get("/", prijavljen, uloga("SLUZBENIK", "ADMIN"), handler) – samo navedene uloge
import jwt from "jsonwebtoken";
import { db } from "../db/index.js";

export const JWT_SECRET = process.env.JWT_SECRET || "promeni-me-cityfix-razvoj";
const TRAJANJE_TOKENA = "8h";

export function napraviToken(korisnik) {
  return jwt.sign({ id: korisnik.id, uloga: korisnik.uloga }, JWT_SECRET, {
    expiresIn: TRAJANJE_TOKENA,
  });
}

// Proverava token iz zaglavlja "Authorization: Bearer <token>".
// Korisnika uvek čita iz baze, pa deaktiviran nalog odmah gubi pristup.
// Prijavljeni korisnik je posle ovoga dostupan kao req.korisnik.
export function prijavljen(req, res, next) {
  const [tip, token] = (req.headers.authorization || "").split(" ");
  if (tip !== "Bearer" || !token) {
    return res.status(401).json({ greska: "Morate biti prijavljeni" });
  }

  let podaci;
  try {
    podaci = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ greska: "Sesija je istekla, prijavite se ponovo" });
  }

  const korisnik = db
    .prepare("SELECT id, ime, prezime, korisnicko_ime, uloga, aktivan FROM korisnik WHERE id = ?")
    .get(podaci.id);

  if (!korisnik || !korisnik.aktivan) {
    return res.status(401).json({ greska: "Nalog ne postoji ili je deaktiviran" });
  }

  req.korisnik = korisnik;
  next();
}

// Dozvoljava pristup samo navedenim ulogama. Koristi se POSLE `prijavljen`.
export function uloga(...dozvoljene) {
  return (req, res, next) => {
    if (!dozvoljene.includes(req.korisnik.uloga)) {
      return res.status(403).json({ greska: "Nemate pravo pristupa" });
    }
    next();
  };
}
