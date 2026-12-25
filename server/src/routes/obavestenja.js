// US-06 Obaveštenja o promenama: prijavljeni korisnik čita svoja obaveštenja.
// Obaveštenja pravi obavestenja.js (EN-05) pri promeni statusa i dodeli službe.
// Sve rute traže prijavljenog korisnika (bilo koja uloga) i rade SAMO sa njegovim obaveštenjima.
import { Router } from "express";
import { db } from "../db/index.js";
import { prijavljen } from "../middleware/auth.js";

const router = Router();

const MAX_BROJ_U_LISTI = 50;
const PORUKA_NEISPRAVAN_ID = "Neispravan broj obaveštenja";
const PORUKA_NE_POSTOJI = "Obaveštenje ne postoji";

router.use(prijavljen);

const UPIT_OBAVESTENJA = `
  SELECT o.id, o.tip, o.poruka, o.stari_status, o.novi_status, o.procitano, o.kreirano,
         p.id AS prijava_id, p.naslov AS prijava_naslov
  FROM obavestenje o
  JOIN prijava p ON p.id = o.prijava_id
`;

// Obaveštenje u obliku koji šaljemo frontendu
function javnoObavestenje(o) {
  return {
    id: o.id,
    tip: o.tip,
    poruka: o.poruka,
    stariStatus: o.stari_status,
    noviStatus: o.novi_status,
    procitano: Boolean(o.procitano),
    kreirano: o.kreirano,
    prijava: { id: o.prijava_id, naslov: o.prijava_naslov },
  };
}

// ---------------------------------------------------------------------------
// US-06: GET /api/obavestenja?neprocitana=1 – moja obaveštenja, najnovija prva (najviše 50)
// Odgovor: 200 [ { id, tip, poruka, stariStatus, noviStatus, procitano, kreirano, prijava: { id, naslov } } ]
//          ili 400 { greska }
// ---------------------------------------------------------------------------
router.get("/", (req, res) => {
  const neprocitana = req.query.neprocitana;

  // 1 = samo nepročitana; 0, prazno ili izostavljeno = sva
  if (neprocitana !== undefined && !["", "0", "1"].includes(neprocitana)) {
    return res.status(400).json({ greska: "Filter neprocitana može biti 1 ili 0" });
  }

  // Kriterijum: korisnik vidi samo svoja obaveštenja
  const samoNeprocitana = neprocitana === "1" ? "AND o.procitano = 0" : "";
  const obavestenja = db
    .prepare(
      `${UPIT_OBAVESTENJA}
       WHERE o.korisnik_id = ? ${samoNeprocitana}
       ORDER BY o.kreirano DESC, o.id DESC
       LIMIT ?`
    )
    .all(req.korisnik.id, MAX_BROJ_U_LISTI);

  res.json(obavestenja.map(javnoObavestenje));
});

// ---------------------------------------------------------------------------
// US-06: GET /api/obavestenja/broj – broj nepročitanih, za brojač u meniju
// Odgovor: 200 { neprocitana }
// ---------------------------------------------------------------------------
router.get("/broj", (req, res) => {
  const { n } = db
    .prepare("SELECT COUNT(*) AS n FROM obavestenje WHERE korisnik_id = ? AND procitano = 0")
    .get(req.korisnik.id);
  res.json({ neprocitana: n });
});

// ---------------------------------------------------------------------------
// US-06: PATCH /api/obavestenja/procitana – označava sva moja obaveštenja kao pročitana
// Odgovor: 200 { oznaceno }  – koliko ih je do sada bilo nepročitano
// Mora biti registrovana PRE /:id/procitano.
// ---------------------------------------------------------------------------
router.patch("/procitana", (req, res) => {
  const rezultat = db
    .prepare("UPDATE obavestenje SET procitano = 1 WHERE korisnik_id = ? AND procitano = 0")
    .run(req.korisnik.id);
  res.json({ oznaceno: Number(rezultat.changes) });
});

// ---------------------------------------------------------------------------
// US-06: PATCH /api/obavestenja/:id/procitano – označava jedno obaveštenje kao pročitano
// Odgovor: 200 { ...obaveštenje kao u listi }  ili  400/404 { greska }
// Ponovno označavanje već pročitanog nije greška.
// ---------------------------------------------------------------------------
router.patch("/:id/procitano", (req, res) => {
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVAN_ID });
  }

  // Tuđe i nepostojeće obaveštenje daju isti odgovor – ne otkrivamo da tuđe postoji
  const rezultat = db
    .prepare("UPDATE obavestenje SET procitano = 1 WHERE id = ? AND korisnik_id = ?")
    .run(Number(req.params.id), req.korisnik.id);
  if (Number(rezultat.changes) === 0) {
    return res.status(404).json({ greska: PORUKA_NE_POSTOJI });
  }

  const o = db.prepare(`${UPIT_OBAVESTENJA} WHERE o.id = ?`).get(Number(req.params.id));
  res.json(javnoObavestenje(o));
});

export default router;
