// US-02 Prijavljivanje problema, US-04 Praćenje statusa prijave,
// US-08 Pregled pristiglih prijava, US-09 Promena statusa prijave,
// US-12 Dodeljivanje prijava nadležnim službama, US-03 Dodavanje fotografije
// i US-13 Označavanje dupliranih prijava
import { Router } from "express";
import { db, transakcija } from "../db/index.js";
import { prijavljen, uloga } from "../middleware/auth.js";
import {
  PORUKA_PREVELIK_FAJL,
  NeispravnaFotografija,
  prijemFotografije,
  obradiFotografiju,
  sacuvajFotografiju,
  obrisiFotografiju,
  UPLOAD_DIR,
} from "../fotografije.js";
import { obavestiOPromeniStatusa, obavestiODodeliSluzbe } from "../obavestenja.js";
import { previseZahteva, cekanjeZaNovuPrijavu } from "../ogranicenja.js";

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
// Odgovor: 201 { id, status }  ili  400 { greska, polja }  ili  429 { greska } + Retry-After
// ---------------------------------------------------------------------------
router.post("/", prijavljen, uloga("GRADJANIN"), (req, res) => {
  // EN-07: najviše MAX_PRIJAVA_PO_SATU novih prijava na sat po nalogu (broji se iz baze)
  const cekanje = cekanjeZaNovuPrijavu(req.korisnik.id);
  if (cekanje > 0) {
    return previseZahteva(res, cekanje, "Poslali ste previše prijava.");
  }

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
  SELECT p.id, p.naslov, p.opis, p.adresa, p.lat, p.lng, p.status, p.razlog_odbijanja,
         p.kreirana, p.izmenjena,
         p.podnosilac_id, u.ime AS podnosilac_ime, u.prezime AS podnosilac_prezime,
         k.id AS kategorija_id, k.naziv AS kategorija_naziv,
         s.id AS sluzba_id, s.naziv AS sluzba_naziv, p.dodeljena AS sluzba_dodeljena,
         f.id AS fotografija_id, f.sirina AS fotografija_sirina, f.visina AS fotografija_visina,
         f.javna AS fotografija_javna,
         (SELECT COUNT(*) FROM oznaka_duplikata o WHERE o.prijava_id = p.id) AS broj_oznaka_duplikata
  FROM prijava p
  JOIN korisnik u ON u.id = p.podnosilac_id
  JOIN kategorija k ON k.id = p.kategorija_id
  LEFT JOIN sluzba s ON s.id = p.sluzba_id
  LEFT JOIN fotografija f ON f.prijava_id = p.id
`;

// Za pretragu se koristi SQL funkcija mala_slova (definisana u db/index.js),
// jer ugrađeni LOWER i LIKE ne rade sa č, ć, š, ž, đ.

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

// Podaci koje vidi samo službenik i admin: ko je podneo prijavu i kojoj je službi dodeljena
function podnosilac(p) {
  return { id: p.podnosilac_id, ime: p.podnosilac_ime, prezime: p.podnosilac_prezime };
}

function sluzba(p) {
  return p.sluzba_id ? { id: p.sluzba_id, naziv: p.sluzba_naziv } : null;
}

// US-03: fotografija uz prijavu – u detaljima ceo opis, u listama samo da li je ima.
// Sama slika se dobija sa adrese iz `url` (uz token), nikad direktno sa diska.
const urlFotografije = (prijavaId) => `/api/prijave/${prijavaId}/fotografija`;

function fotografija(p) {
  return p.fotografija_id
    ? {
        url: urlFotografije(p.id),
        sirina: p.fotografija_sirina,
        visina: p.fotografija_visina,
        javna: Boolean(p.fotografija_javna),
      }
    : null;
}

const imaFotografiju = (p) => Boolean(p.fotografija_id);

function nepoznatStatus(status) {
  return status !== undefined && status !== "" && !STATUSI.includes(status);
}

const PORUKA_NEPOZNAT_STATUS = `Nepoznat status. Dozvoljeni: ${STATUSI.join(", ")}`;
const PORUKA_NEISPRAVAN_ID = "Neispravan broj prijave";
const PORUKA_NE_POSTOJI = "Prijava ne postoji";

// US-03: statusi posle kojih je fotografija javna (službenik je pregledao i prihvatio prijavu)
const STATUSI_SA_JAVNOM_FOTOGRAFIJOM = ["PRIHVACENA", "U_OBRADI", "RESENA"];

// US-09: dužina razloga odbijanja
const MIN_DUZINA_RAZLOGA = 5;
const MAX_DUZINA_RAZLOGA = 500;

function ispravanId(id) {
  return /^\d+$/.test(id);
}

function ucitajPrijavu(id) {
  return db.prepare(`${UPIT_PRIJAVE} WHERE p.id = ?`).get(Number(id));
}

// Detalji prijave – isti oblik za GET /api/prijave/:id i za odgovor posle izmene (US-09, US-12).
// Službenik i admin (`zaSluzbenika`) vide još i podnosioca, ko je menjao status i oznake duplikata.
// `gledalacId` – ko gleda prijavu; potreban samo za građanina (US-13).
function detaljiPrijave(p, zaSluzbenika, gledalacId = null) {
  // Kriterijum: vide se sve promene statusa, od najstarije
  const istorija = db
    .prepare(
      `SELECT i.stari_status, i.novi_status, i.vreme,
              k.ime AS promenio_ime, k.prezime AS promenio_prezime, k.uloga AS promenio_uloga
       FROM istorija_statusa i
       JOIN korisnik k ON k.id = i.promenio_id
       WHERE i.prijava_id = ? ORDER BY i.vreme, i.id`
    )
    .all(p.id);

  const zajednicko = {
    ...javnaPrijava(p),
    // US-09: građanin vidi zašto je prijava odbijena (null ako nije odbijena)
    razlogOdbijanja: p.razlog_odbijanja,
    // US-12: kojoj je službi prijava dodeljena i kada (null dok nije dodeljena)
    sluzba: p.sluzba_id ? { id: p.sluzba_id, naziv: p.sluzba_naziv, dodeljena: p.sluzba_dodeljena } : null,
    // US-03: { url, sirina, visina, javna } ili null ako prijava nema fotografiju
    fotografija: fotografija(p),
  };

  if (!zaSluzbenika) {
    return {
      ...zajednicko,
      istorija: istorija.map((s) => ({ stariStatus: s.stari_status, noviStatus: s.novi_status, vreme: s.vreme })),
      // US-13: građanin vidi samo da li je on sam označio prijavu – ne i ko je još označio
      moguciDuplikatOznacioSam: Boolean(
        db.prepare("SELECT 1 FROM oznaka_duplikata WHERE prijava_id = ? AND korisnik_id = ?").get(p.id, gledalacId)
      ),
    };
  }

  // Kriterijum US-13: službenik koji proverava prijavu vidi oznake duplikata, od najstarije
  const oznake = db
    .prepare(
      `SELECT o.napomena, o.kreirana, k.ime, k.prezime, orig.id AS original_id, orig.naslov AS original_naslov
       FROM oznaka_duplikata o
       JOIN korisnik k ON k.id = o.korisnik_id
       LEFT JOIN prijava orig ON orig.id = o.original_id
       WHERE o.prijava_id = ? ORDER BY o.kreirana, o.id`
    )
    .all(p.id);

  // Kriterijum US-08: službenik vidi opis, kategoriju, lokaciju i podnosioca
  return {
    ...zajednicko,
    podnosilac: podnosilac(p),
    istorija: istorija.map((s) => ({
      stariStatus: s.stari_status,
      noviStatus: s.novi_status,
      vreme: s.vreme,
      promenio: { ime: s.promenio_ime, prezime: s.promenio_prezime, uloga: s.promenio_uloga },
    })),
    oznakeDuplikata: oznake.map((o) => ({
      korisnik: { ime: o.ime, prezime: o.prezime },
      original: o.original_id ? { id: o.original_id, naslov: o.original_naslov } : null,
      napomena: o.napomena,
      kreirana: o.kreirana,
    })),
  };
}

// ---------------------------------------------------------------------------
// US-08: GET /api/prijave?status=&kategorijaId=&pretraga= – ekran „Pristigle prijave”
// Odgovor: 200 [ { ...prijava, podnosilac, sluzba } ], najstarije prve
// ---------------------------------------------------------------------------
router.get("/", prijavljen, uloga("SLUZBENIK", "ADMIN"), (req, res) => {
  const status = req.query.status;
  const kategorijaId = req.query.kategorijaId;
  const pretraga = String(req.query.pretraga ?? "").trim();

  if (nepoznatStatus(status)) {
    return res.status(400).json({ greska: PORUKA_NEPOZNAT_STATUS });
  }
  if (poslato(kategorijaId) && !/^\d+$/.test(kategorijaId)) {
    return res.status(400).json({ greska: "Neispravan broj kategorije" });
  }

  // Uslovi se dodaju samo za filtere koji su poslati
  const uslovi = [];
  const parametri = [];

  if (status) {
    uslovi.push("p.status = ?");
    parametri.push(status);
  }
  if (poslato(kategorijaId)) {
    uslovi.push("p.kategorija_id = ?");
    parametri.push(Number(kategorijaId));
  }
  if (pretraga) {
    // Pretraga u naslovu i adresi bez obzira na velika i mala slova;
    // „42” ili „#42” traži i prijavu broj 42
    const trazeno = pretraga.toLocaleLowerCase("sr");
    const deloviPretrage = [
      "instr(mala_slova(p.naslov), ?) > 0",
      "instr(mala_slova(COALESCE(p.adresa, '')), ?) > 0",
    ];
    parametri.push(trazeno, trazeno);
    const broj = pretraga.match(/^#?(\d+)$/);
    if (broj) {
      deloviPretrage.push("p.id = ?");
      parametri.push(Number(broj[1]));
    }
    uslovi.push(`(${deloviPretrage.join(" OR ")})`);
  }

  const where = uslovi.length > 0 ? `WHERE ${uslovi.join(" AND ")}` : "";

  // Kriterijum: službenik vidi prijave koje čekaju proveru – redom kojim su stigle
  const prijave = db
    .prepare(`${UPIT_PRIJAVE} ${where} ORDER BY p.kreirana ASC, p.id ASC`)
    .all(...parametri);

  res.json(
    prijave.map((p) => ({
      ...javnaPrijava(p),
      podnosilac: podnosilac(p),
      sluzba: sluzba(p),
      imaFotografiju: imaFotografiju(p),
      // US-13: koliko je građana označilo prijavu kao mogući duplikat
      brojOznakaDuplikata: p.broj_oznaka_duplikata,
    }))
  );
});

// ---------------------------------------------------------------------------
// US-08: GET /api/prijave/brojaci – brojevi za kartice na vrhu ekrana
// Odgovor: 200 { naCekanju, prihvaceneDanas, uObradi, oznaceniDuplikati }
// ---------------------------------------------------------------------------
router.get("/brojaci", prijavljen, uloga("SLUZBENIK", "ADMIN"), (req, res) => {
  const poStatusu = db.prepare("SELECT COUNT(*) AS n FROM prijava WHERE status = ?");
  // Vremena u bazi su u UTC (datetime('now')), pa je i „danas” po UTC-u
  const prihvaceneDanas = db
    .prepare(
      `SELECT COUNT(*) AS n FROM istorija_statusa
       WHERE novi_status = 'PRIHVACENA' AND date(vreme) = date('now')`
    )
    .get().n;
  // US-13: prijave koje čekaju pregled, a bar jedan građanin ih je označio kao mogući duplikat
  const oznaceniDuplikati = db
    .prepare(
      `SELECT COUNT(*) AS n FROM prijava p
       WHERE p.status = 'NA_CEKANJU'
         AND EXISTS (SELECT 1 FROM oznaka_duplikata o WHERE o.prijava_id = p.id)`
    )
    .get().n;

  res.json({
    naCekanju: poStatusu.get("NA_CEKANJU").n,
    prihvaceneDanas,
    uObradi: poStatusu.get("U_OBRADI").n,
    oznaceniDuplikati,
  });
});

// ---------------------------------------------------------------------------
// US-04: GET /api/prijave/moje?status=NA_CEKANJU – prijave prijavljenog građanina
// Odgovor: 200 [ { id, naslov, opis, kategorija, adresa, lat, lng, status, kreirana, izmenjena } ]
// ---------------------------------------------------------------------------
router.get("/moje", prijavljen, uloga("GRADJANIN"), (req, res) => {
  const status = req.query.status;

  // Prazan status (?status=) znači „sve”, kao opcija „Sve” u filteru na ekranu
  if (nepoznatStatus(status)) {
    return res.status(400).json({ greska: PORUKA_NEPOZNAT_STATUS });
  }

  // Kriterijum: građanin vidi samo svoje prijave, najnovije prve
  const prijave = status
    ? db
        .prepare(`${UPIT_PRIJAVE} WHERE p.podnosilac_id = ? AND p.status = ? ORDER BY p.kreirana DESC, p.id DESC`)
        .all(req.korisnik.id, status)
    : db
        .prepare(`${UPIT_PRIJAVE} WHERE p.podnosilac_id = ? ORDER BY p.kreirana DESC, p.id DESC`)
        .all(req.korisnik.id);

  res.json(prijave.map((p) => ({ ...javnaPrijava(p), imaFotografiju: imaFotografiju(p) })));
});

// ---------------------------------------------------------------------------
// US-04, US-08: GET /api/prijave/:id – detalji prijave sa istorijom statusa
// Građanin: samo svoja prijava.  Službenik i admin: bilo koja prijava,
// uz podatke o podnosiocu i o tome ko je menjao status.
// Odgovor: 200 { ...prijava, razlogOdbijanja, sluzba, fotografija, istorija,
//                moguciDuplikatOznacioSam (građanin) / podnosilac, oznakeDuplikata (službenik, admin) }
//          ili 400/404 { greska }
// Kriterijum US-08: pregled ne menja ništa u bazi – ovde su samo SELECT upiti.
// ---------------------------------------------------------------------------
router.get("/:id", prijavljen, (req, res) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVAN_ID });
  }

  const p = ucitajPrijavu(req.params.id);
  const gradjanin = req.korisnik.uloga === "GRADJANIN";

  // Kriterijum US-04: građanin vidi samo svoju prijavu. Za tuđu vraćamo isti
  // odgovor kao za nepostojeću – ne otkrivamo da ona postoji.
  if (!p || (gradjanin && p.podnosilac_id !== req.korisnik.id)) {
    return res.status(404).json({ greska: PORUKA_NE_POSTOJI });
  }

  res.json(detaljiPrijave(p, !gradjanin, req.korisnik.id));
});

// ---------------------------------------------------------------------------
// US-09: PATCH /api/prijave/:id/status – službenik menja status prijave
// Telo: { status, razlog }   (razlog je obavezan samo za ODBIJENA)
// Odgovor: 200 { ...detalji kao GET /api/prijave/:id za službenika }
//          ili 400 { greska [, polja] } / 404 { greska }
// ---------------------------------------------------------------------------
router.patch("/:id/status", prijavljen, uloga("SLUZBENIK", "ADMIN"), (req, res) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVAN_ID });
  }

  const telo = req.body ?? {};
  const status = telo.status;
  const razlog = String(telo.razlog ?? "").trim();

  // Kriterijum: službenik bira jedan od dozvoljenih statusa
  const polja = {};
  if (!poslato(status)) polja.status = "Status je obavezan";
  else if (!STATUSI.includes(status)) polja.status = PORUKA_NEPOZNAT_STATUS;

  // Kriterijum: prilikom odbijanja službenik unosi razlog odbijanja
  if (status === "ODBIJENA") {
    if (!razlog) polja.razlog = "Razlog odbijanja je obavezan";
    else if (razlog.length < MIN_DUZINA_RAZLOGA || razlog.length > MAX_DUZINA_RAZLOGA)
      polja.razlog = `Razlog odbijanja mora imati ${MIN_DUZINA_RAZLOGA}–${MAX_DUZINA_RAZLOGA} znakova`;
  }

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }

  const prijava = db
    .prepare("SELECT id, naslov, status, podnosilac_id FROM prijava WHERE id = ?")
    .get(Number(req.params.id));
  if (!prijava) {
    return res.status(404).json({ greska: PORUKA_NE_POSTOJI });
  }
  if (prijava.status === status) {
    return res.status(400).json({ greska: "Prijava već ima taj status" });
  }

  // Kriterijum: sistem čuva novi status i vreme promene. Izmena prijave, red
  // u istoriji i obaveštenje podnosiocu (EN-05) upisuju se zajedno – sve ili ništa.
  // Razlog se čuva samo za odbijenu prijavu; za ostale statuse se briše.
  transakcija(() => {
    db.prepare(
      `UPDATE prijava SET status = ?, razlog_odbijanja = ?, izmenjena = datetime('now')
       WHERE id = ?`
    ).run(status, status === "ODBIJENA" ? razlog : null, prijava.id);

    db.prepare(
      `INSERT INTO istorija_statusa (prijava_id, stari_status, novi_status, promenio_id)
       VALUES (?, ?, ?, ?)`
    ).run(prijava.id, prijava.status, status, req.korisnik.id);

    // US-03: fotografija postaje javna tek kad službenik pregleda i prihvati prijavu.
    // Za odbijenu prijavu i prijavu vraćenu na čekanje fotografija nije javna.
    db.prepare("UPDATE fotografija SET javna = ? WHERE prijava_id = ?").run(
      STATUSI_SA_JAVNOM_FOTOGRAFIJOM.includes(status) ? 1 : 0,
      prijava.id
    );

    // US-06: podnosilac dobija obaveštenje sa starim i novim statusom
    obavestiOPromeniStatusa({
      prijava,
      stariStatus: prijava.status,
      noviStatus: status,
      razlog,
      promenioId: req.korisnik.id,
    });
  });

  res.json(detaljiPrijave(ucitajPrijavu(prijava.id), true));
});

// ---------------------------------------------------------------------------
// US-12: PATCH /api/prijave/:id/sluzba – službenik dodeljuje prijavu nadležnoj službi
// Telo: { sluzbaId }   (id iz GET /api/sluzbe; broj ili broj kao tekst)
// Odgovor: 200 { ...detalji kao GET /api/prijave/:id za službenika }
//          ili 400 { greska [, polja] } / 404 { greska }
// ---------------------------------------------------------------------------
router.patch("/:id/sluzba", prijavljen, uloga("SLUZBENIK", "ADMIN"), (req, res) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVAN_ID });
  }

  // Kriterijum: služba se bira sa ponuđene liste (GET /api/sluzbe)
  const s = req.body?.sluzbaId;
  const polja = {};
  let sluzbaId = null;
  let izabrana;
  if (!poslato(s)) {
    polja.sluzbaId = "Služba je obavezna";
  } else {
    // Prihvatamo broj (2) ili broj kao tekst ("2"), jer select na formi šalje tekst
    if (Number.isInteger(s) || (typeof s === "string" && /^\d+$/.test(s))) sluzbaId = Number(s);
    izabrana = sluzbaId !== null
      ? db.prepare("SELECT id, naziv FROM sluzba WHERE id = ?").get(sluzbaId)
      : undefined;
    if (!izabrana) polja.sluzbaId = "Izabrana služba ne postoji";
  }

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }

  const prijava = db
    .prepare("SELECT id, naslov, status, sluzba_id, podnosilac_id FROM prijava WHERE id = ?")
    .get(Number(req.params.id));
  if (!prijava) {
    return res.status(404).json({ greska: PORUKA_NE_POSTOJI });
  }
  if (prijava.status === "ODBIJENA") {
    return res.status(400).json({ greska: "Odbijenoj prijavi ne može se dodeliti služba" });
  }

  // Kriterijum: sistem pamti kojoj je službi prijava dodeljena.
  // Promena dodele drugoj službi je dozvoljena. Ponovni izbor iste službe ne menja
  // ništa, da bi vreme dodele ostalo ono prvo – i tada se ne pravi ni obaveštenje.
  // Dodela i obaveštenje podnosiocu (EN-05) upisuju se zajedno – oba ili nijedno.
  if (prijava.sluzba_id !== sluzbaId) {
    transakcija(() => {
      db.prepare(
        `UPDATE prijava SET sluzba_id = ?, dodeljena = datetime('now'), izmenjena = datetime('now')
         WHERE id = ?`
      ).run(sluzbaId, prijava.id);

      // US-06: podnosilac saznaje kojoj je službi prijava dodeljena
      obavestiODodeliSluzbe({ prijava, sluzba: izabrana, promenioId: req.korisnik.id });
    });
  }

  res.json(detaljiPrijave(ucitajPrijavu(prijava.id), true));
});

// ===========================================================================
// US-03: fotografija uz prijavu
// Prijava se pravi kao JSON (POST /api/prijave), a fotografija se šalje posle,
// posebnim zahtevom (multipart/form-data, polje „fotografija”).
// Prijem, proveru formata, obradu i čuvanje na disku radi fotografije.js (EN-04).
// ===========================================================================

const PORUKA_SAMO_NA_CEKANJU = "Fotografija se može dodati ili obrisati samo dok prijava čeka pregled";
const PORUKA_VEC_IMA_FOTOGRAFIJU = "Prijava već ima fotografiju. Obrišite je da biste dodali novu.";
const PORUKA_NEMA_FOTOGRAFIJE = "Prijava nema fotografiju";

function ucitajPrijavuSaFotografijom(id) {
  return db
    .prepare(
      `SELECT p.id, p.status, p.podnosilac_id, f.ime_fajla
       FROM prijava p
       LEFT JOIN fotografija f ON f.prijava_id = p.id
       WHERE p.id = ?`
    )
    .get(Number(id));
}

// Učitava prijavu prijavljenog građanina u req.prijava.
// Tuđa i nepostojeća prijava daju isti odgovor (404), kao kod detalja prijave.
function svojaPrijava(req, res, next) {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVAN_ID });
  }
  const prijava = ucitajPrijavuSaFotografijom(req.params.id);
  if (!prijava || prijava.podnosilac_id !== req.korisnik.id) {
    return res.status(404).json({ greska: PORUKA_NE_POSTOJI });
  }
  req.prijava = prijava;
  next();
}

// Zašto se prijavi ne može dodati fotografija – { status, greska } ili null ako može
function preprekaZaNovuFotografiju(prijava) {
  if (!prijava) return { status: 404, greska: PORUKA_NE_POSTOJI };
  if (prijava.status !== "NA_CEKANJU") return { status: 409, greska: PORUKA_SAMO_NA_CEKANJU };
  if (prijava.ime_fajla) return { status: 409, greska: PORUKA_VEC_IMA_FOTOGRAFIJU };
  return null;
}

// Prima fajl (multer) i greške pri prijemu pretvara u 400 { greska, polja: { fotografija } }
function primiFotografiju(req, res, next) {
  prijemFotografije(req, res, (err) => {
    if (!err) return next();
    let poruka;
    if (err.code === "LIMIT_FILE_SIZE") poruka = PORUKA_PREVELIK_FAJL;
    else if (err.code === "LIMIT_FILE_COUNT") poruka = "Može se poslati samo jedna fotografija";
    else if (err.code === "LIMIT_UNEXPECTED_FILE") poruka = "Fotografija se šalje u polju „fotografija”";
    else poruka = "Zahtev sa fotografijom nije ispravan"; // npr. prekinut ili pokvaren multipart
    res.status(400).json({ greska: poruka, polja: { fotografija: poruka } });
  });
}

// ---------------------------------------------------------------------------
// US-03: POST /api/prijave/:id/fotografija – građanin dodaje fotografiju uz svoju prijavu
// Telo: multipart/form-data sa poljem „fotografija” (JPG ili PNG, najviše 5 MB)
// Odgovor: 201 { url, sirina, visina, javna: false }
//          ili 400 { greska, polja } / 404 { greska } / 409 { greska }
// ---------------------------------------------------------------------------
router.post(
  "/:id/fotografija",
  prijavljen,
  uloga("GRADJANIN"),
  svojaPrijava,
  // Prijava se proverava PRE prijema fajla, da se ne bi primalo 5 MB uzalud
  (req, res, next) => {
    const prepreka = preprekaZaNovuFotografiju(req.prijava);
    if (prepreka) return res.status(prepreka.status).json({ greska: prepreka.greska });
    next();
  },
  primiFotografiju,
  async (req, res) => {
    // Kriterijum: fotografija nije obavezna, ali ovaj zahtev bez fajla nema smisla
    if (!req.file) {
      return res
        .status(400)
        .json({ greska: "Proverite unete podatke", polja: { fotografija: "Fotografija je obavezna" } });
    }

    // Kriterijum: prihvataju se samo JPG i PNG – za ostalo se prikazuje greška
    let obradjena;
    try {
      obradjena = await obradiFotografiju(req.file.buffer);
    } catch (e) {
      if (!(e instanceof NeispravnaFotografija)) throw e;
      return res.status(400).json({ greska: e.message, polja: { fotografija: e.message } });
    }

    const prijavaId = req.prijava.id;
    const imeFajla = await sacuvajFotografiju(obradjena.podaci);

    // Dok se slika obrađivala, prijava se mogla promeniti (drugi zahtev je već dodao
    // fotografiju ili ju je službenik pregledao), pa se pre upisa proverava ponovo.
    // Ako upis u bazu ne uspe, fajl se briše – na disku ne sme ostati fajl bez reda u bazi.
    let prepreka;
    try {
      prepreka = preprekaZaNovuFotografiju(ucitajPrijavuSaFotografijom(prijavaId));
      if (!prepreka) {
        db.prepare(
          `INSERT INTO fotografija (prijava_id, ime_fajla, sirina, visina, velicina, javna)
           VALUES (?, ?, ?, ?, ?, 0)`
        ).run(prijavaId, imeFajla, obradjena.sirina, obradjena.visina, obradjena.velicina);
      }
    } catch (e) {
      await obrisiFotografiju(imeFajla);
      throw e;
    }
    if (prepreka) {
      await obrisiFotografiju(imeFajla);
      return res.status(prepreka.status).json({ greska: prepreka.greska });
    }

    // Kriterijum: fotografija je vezana za prijavu, ali nije javna dok je službenik ne pregleda
    res.status(201).json({
      url: urlFotografije(prijavaId),
      sirina: obradjena.sirina,
      visina: obradjena.visina,
      javna: false,
    });
  }
);

// ---------------------------------------------------------------------------
// US-03: GET /api/prijave/:id/fotografija – sama slika (image/jpeg)
// Pristup kao za detalje prijave: građanin samo za svoju, službenik i admin za svaku.
// Odgovor: 200 slika  ili  400/404 { greska }
// ---------------------------------------------------------------------------
router.get("/:id/fotografija", prijavljen, (req, res, next) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVAN_ID });
  }
  const prijava = ucitajPrijavuSaFotografijom(req.params.id);
  if (!prijava || (req.korisnik.uloga === "GRADJANIN" && prijava.podnosilac_id !== req.korisnik.id)) {
    return res.status(404).json({ greska: PORUKA_NE_POSTOJI });
  }
  if (!prijava.ime_fajla) {
    return res.status(404).json({ greska: PORUKA_NEMA_FOTOGRAFIJE });
  }

  // Slika nije javna – pregledač je sme čuvati samo za ovog korisnika i mora proveriti da li se promenila
  res.set("Cache-Control", "private, no-cache");
  res.set("X-Content-Type-Options", "nosniff");
  // Content-Type image/jpeg se postavlja po ekstenziji .jpg; fajl se traži samo u UPLOAD_DIR
  res.sendFile(prijava.ime_fajla, { root: UPLOAD_DIR }, (err) => {
    if (!err || res.headersSent) return;
    if (err.code === "ENOENT") return res.status(404).json({ greska: PORUKA_NEMA_FOTOGRAFIJE });
    next(err);
  });
});

// ---------------------------------------------------------------------------
// US-03: DELETE /api/prijave/:id/fotografija – građanin briše fotografiju sa svoje prijave
// Odgovor: 204 (bez tela)  ili  400/404/409 { greska }
// ---------------------------------------------------------------------------
router.delete("/:id/fotografija", prijavljen, uloga("GRADJANIN"), svojaPrijava, async (req, res) => {
  if (!req.prijava.ime_fajla) {
    return res.status(404).json({ greska: PORUKA_NEMA_FOTOGRAFIJE });
  }
  if (req.prijava.status !== "NA_CEKANJU") {
    return res.status(409).json({ greska: PORUKA_SAMO_NA_CEKANJU });
  }

  // Prvo red u bazi (od njega zavisi šta korisnik vidi), pa fajl sa diska
  db.prepare("DELETE FROM fotografija WHERE prijava_id = ?").run(req.prijava.id);
  try {
    await obrisiFotografiju(req.prijava.ime_fajla);
  } catch (e) {
    // Fotografija je za korisnika već obrisana; zaostali fajl ne sme da obori zahtev
    console.error(`Fajl ${req.prijava.ime_fajla} nije obrisan:`, e);
  }
  res.status(204).end();
});

// ===========================================================================
// US-13: označavanje dupliranih prijava
// Građanin samo ukazuje službeniku na mogući duplikat. Oznaka ne menja status
// prijave, ništa ne briše i ne odlučuje da li je prijava zaista duplikat.
// ===========================================================================

const MAX_DUZINA_NAPOMENE = 300;
const PORUKA_ORIGINAL_NE_POSTOJI = "Izabrana prijava ne postoji";

// Prijavu građanin vidi ako je njegova ili ako je javna (službenik ju je pregledao i prihvatio) –
// isto pravilo kao za javnu fotografiju (US-03). Ostale za njega „ne postoje”.
function vidljivaGradjaninu(prijava, korisnikId) {
  return (
    Boolean(prijava) &&
    (prijava.podnosilac_id === korisnikId || STATUSI_SA_JAVNOM_FOTOGRAFIJOM.includes(prijava.status))
  );
}

const ucitajZaOznaku = (id) =>
  db.prepare("SELECT id, status, podnosilac_id FROM prijava WHERE id = ?").get(Number(id));

// ---------------------------------------------------------------------------
// US-13: POST /api/prijave/:id/duplikat – građanin označava prijavu kao mogući duplikat
// Telo: { originalId?, napomena? }   (oba nisu obavezna)
// Odgovor: 201 { id, prijavaId, originalId, napomena, kreirana }
//          ili 400 { greska [, polja] } / 404 { greska } / 409 { greska }
// ---------------------------------------------------------------------------
router.post("/:id/duplikat", prijavljen, uloga("GRADJANIN"), (req, res) => {
  if (!ispravanId(req.params.id)) {
    return res.status(400).json({ greska: PORUKA_NEISPRAVAN_ID });
  }

  // Svoja prijava ili tuđa javna. Za tuđu nejavnu isti odgovor kao za nepostojeću.
  const prijava = ucitajZaOznaku(req.params.id);
  if (!vidljivaGradjaninu(prijava, req.korisnik.id)) {
    return res.status(404).json({ greska: PORUKA_NE_POSTOJI });
  }

  const telo = req.body ?? {};
  const polja = {};

  // originalId – prijava koju ova možda duplira: postojeća, druga, i takva da je građanin vidi
  let originalId = null;
  if (poslato(telo.originalId)) {
    const o = telo.originalId;
    if (Number.isInteger(o) || (typeof o === "string" && /^\d+$/.test(o))) originalId = Number(o);
    if (originalId === null) polja.originalId = PORUKA_ORIGINAL_NE_POSTOJI;
    else if (originalId === prijava.id) polja.originalId = "Prijava ne može biti duplikat same sebe";
    else if (!vidljivaGradjaninu(ucitajZaOznaku(originalId), req.korisnik.id))
      polja.originalId = PORUKA_ORIGINAL_NE_POSTOJI;
  }

  const napomena = String(telo.napomena ?? "").trim();
  if (napomena.length > MAX_DUZINA_NAPOMENE)
    polja.napomena = `Napomena može imati najviše ${MAX_DUZINA_NAPOMENE} znakova`;

  if (Object.keys(polja).length > 0) {
    return res.status(400).json({ greska: "Proverite unete podatke", polja });
  }

  // Kriterijum: isti korisnik istu prijavu označava samo jednom
  const vecOznacio = db
    .prepare("SELECT 1 FROM oznaka_duplikata WHERE prijava_id = ? AND korisnik_id = ?")
    .get(prijava.id, req.korisnik.id);
  if (vecOznacio) {
    return res.status(409).json({ greska: "Već ste označili ovu prijavu kao mogući duplikat" });
  }

  // Kriterijum: sistem čuva oznaku – samo jedan upis, prijava se ne menja
  const rezultat = db
    .prepare("INSERT INTO oznaka_duplikata (prijava_id, korisnik_id, original_id, napomena) VALUES (?, ?, ?, ?)")
    .run(prijava.id, req.korisnik.id, originalId, napomena || null);

  const oznaka = db
    .prepare("SELECT id, prijava_id, original_id, napomena, kreirana FROM oznaka_duplikata WHERE id = ?")
    .get(Number(rezultat.lastInsertRowid));

  res.status(201).json({
    id: oznaka.id,
    prijavaId: oznaka.prijava_id,
    originalId: oznaka.original_id,
    napomena: oznaka.napomena,
    kreirana: oznaka.kreirana,
  });
});

export default router;
