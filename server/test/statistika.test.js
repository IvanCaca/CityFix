// Testovi za US-14 Pregled statistike problema.
// Po jedan test za svaki kriterijum prihvatanja i za svaku grešku.
// Pokretanje: npm test   (koristi posebnu, privremenu bazu – vaša lokalna baza se ne dira)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const privremeniFolder = fs.mkdtempSync(path.join(os.tmpdir(), "cityfix-test-"));
process.env.DB_PATH = path.join(privremeniFolder, "test.db");
process.env.UPLOAD_DIR = path.join(privremeniFolder, "uploads");

const { app } = await import("../src/app.js");
const { db } = await import("../src/db/index.js");
await import("../src/db/seed.js");

let server;
let url;

let admin;
let sluzbenik;
let gradjanin;
let gradjaninId;
let sluzbenikId;
let K; // id kategorija po kratkom imenu
let S; // id službi po kratkom imenu

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  admin = await prijaviSe("admin", "admin123");
  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  gradjanin = await prijaviSe("gradjanin", "gradjanin123");
  gradjaninId = idKorisnika("gradjanin");
  sluzbenikId = idKorisnika("sluzbenik");

  // Kategorija koja počinje sa Č – po srpskoj abecedi ide posle C, a pre D (ne na kraj liste)
  db.prepare("INSERT INTO kategorija (naziv) VALUES ('Čistoća trotoara')").run();

  const kategorija = (naziv) => db.prepare("SELECT id FROM kategorija WHERE naziv = ?").get(naziv).id;
  K = {
    putevi: kategorija("Oštećeni putevi i trotoari"),
    rasveta: kategorija("Neispravna ulična rasveta"),
    deponije: kategorija("Divlje deponije"),
  };
  const sluzba = (naziv) => db.prepare("SELECT id FROM sluzba WHERE naziv = ?").get(naziv).id;
  S = {
    putevi: sluzba("JKP „Putevi”"),
    rasveta: sluzba("JKP „Javna rasveta”"),
    cistoca: sluzba("JKP „Čistoća i zelenilo”"),
  };
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(privremeniFolder, { recursive: true, force: true });
});

async function posalji(metoda, ruta, telo, token) {
  const odgovor = await fetch(url + ruta, {
    method: metoda,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: telo ? JSON.stringify(telo) : undefined,
  });
  return { status: odgovor.status, telo: await odgovor.json() };
}

async function prijaviSe(korisnickoIme, lozinka) {
  const r = await posalji("POST", "/auth/prijava", { korisnickoIme, lozinka });
  return r.telo.token;
}

const idKorisnika = (korisnickoIme) =>
  db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme).id;

const statistika = (upit = "", token = admin) => posalji("GET", `/admin/statistika${upit}`, null, token);

// Upisuje prijavu sa tačno zadatim vremenima, kao da je prošla kroz sistem.
// istorija: [[noviStatus, vreme], …] – promene posle podnošenja, redom
function upisiPrijavu({ kategorijaId, sluzbaId = null, status, kreirana, istorija = [] }) {
  const id = Number(
    db
      .prepare(
        `INSERT INTO prijava (naslov, opis, adresa, status, razlog_odbijanja, podnosilac_id, kategorija_id,
                              sluzba_id, kreirana, izmenjena)
         VALUES ('Prijava za statistiku', 'Opis', 'Adresa 1', ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(status, status === "ODBIJENA" ? "Nije u nadležnosti" : null, gradjaninId, kategorijaId, sluzbaId, kreirana, kreirana)
      .lastInsertRowid
  );
  const upisi = db.prepare(
    "INSERT INTO istorija_statusa (prijava_id, stari_status, novi_status, promenio_id, vreme) VALUES (?, ?, ?, ?, ?)"
  );
  upisi.run(id, null, "NA_CEKANJU", gradjaninId, kreirana);
  let stari = "NA_CEKANJU";
  for (const [novi, vreme] of istorija) {
    upisi.run(id, stari, novi, sluzbenikId, vreme);
    stari = novi;
  }
  return id;
}

// Vreme ili mesec u odnosu na danas, po UTC-u, izračunato u SQLite-u (nezavisno od koda servera)
const vremeUMesecu = (pomeraj, dan) =>
  db.prepare(`SELECT datetime('now', 'start of month', ?, ?) AS t`).get(`${pomeraj} months`, `+${dan} days`).t;
const mesec = (pomeraj) =>
  db.prepare(`SELECT strftime('%Y-%m', 'now', 'start of month', ?) AS m`).get(`${pomeraj} months`).m;

// ---------------------------------------------------------------------------
// Redosled je bitan: ovaj test traži tačne brojeve za tekući mesec, pa mora
// da se izvrši pre testova koji danas prave prijave preko API-ja.
// ---------------------------------------------------------------------------
test("US-14: poMesecima ima poslednjih 6 meseci zaključno sa tekućim, i mesece sa 0", async () => {
  // Podneta pre 5 meseci, rešena pre 4
  upisiPrijavu({
    kategorijaId: K.putevi,
    status: "RESENA",
    kreirana: vremeUMesecu(-5, 3),
    istorija: [["RESENA", vremeUMesecu(-4, 2)]],
  });
  // Podneta pre 6 meseci (van prikaza), rešena pre 5 – broji se samo kao rešena
  upisiPrijavu({
    kategorijaId: K.putevi,
    status: "RESENA",
    kreirana: vremeUMesecu(-6, 10),
    istorija: [["RESENA", vremeUMesecu(-5, 1)]],
  });
  // Dve podnete pre 2 meseca, jedna rešena istog meseca
  upisiPrijavu({ kategorijaId: K.rasveta, status: "NA_CEKANJU", kreirana: vremeUMesecu(-2, 5) });
  upisiPrijavu({
    kategorijaId: K.rasveta,
    status: "RESENA",
    kreirana: vremeUMesecu(-2, 6),
    istorija: [["U_OBRADI", vremeUMesecu(-2, 7)], ["RESENA", vremeUMesecu(-2, 8)]],
  });

  const r = await statistika();
  assert.equal(r.status, 200);
  assert.deepEqual(r.telo.poMesecima, [
    { mesec: mesec(-5), prijavljeno: 1, reseno: 1 },
    { mesec: mesec(-4), prijavljeno: 0, reseno: 1 },
    { mesec: mesec(-3), prijavljeno: 0, reseno: 0 },
    { mesec: mesec(-2), prijavljeno: 2, reseno: 1 },
    { mesec: mesec(-1), prijavljeno: 0, reseno: 0 },
    { mesec: mesec(0), prijavljeno: 0, reseno: 0 },
  ]);
  assert.match(r.telo.poMesecima[5].mesec, /^\d{4}-\d{2}$/);
});

// Poznati podaci iz 2020. – daleko van poslednjih 6 meseci, pa ne smetaju ostalim testovima
function upisiPodatkeZa2020() {
  // Granice perioda: prvi i poslednji trenutak godine su unutra
  upisiPrijavu({
    kategorijaId: K.rasveta,
    sluzbaId: S.rasveta,
    status: "RESENA",
    kreirana: "2020-01-01 00:00:00",
    istorija: [["RESENA", "2020-01-01 12:00:00"]], // 0,5 dana
  });
  upisiPrijavu({ kategorijaId: K.putevi, status: "NA_CEKANJU", kreirana: "2020-03-01 08:00:00" });
  upisiPrijavu({
    kategorijaId: K.putevi,
    sluzbaId: S.putevi,
    status: "PRIHVACENA",
    kreirana: "2020-03-05 10:00:00",
    istorija: [["PRIHVACENA", "2020-03-06 10:00:00"]],
  });
  upisiPrijavu({
    kategorijaId: K.rasveta,
    sluzbaId: S.rasveta,
    status: "U_OBRADI",
    kreirana: "2020-03-10 12:00:00",
    istorija: [["U_OBRADI", "2020-03-11 12:00:00"]],
  });
  upisiPrijavu({
    kategorijaId: K.putevi,
    sluzbaId: S.putevi,
    status: "RESENA",
    kreirana: "2020-04-01 00:00:00",
    istorija: [["PRIHVACENA", "2020-04-02 00:00:00"], ["RESENA", "2020-04-03 12:00:00"]], // 2,5 dana
  });
  // Rešena, ponovo otvorena i opet rešena – računa se PRVO rešavanje (1 dan, ne 10)
  upisiPrijavu({
    kategorijaId: K.deponije,
    sluzbaId: S.cistoca,
    status: "RESENA",
    kreirana: "2020-04-10 00:00:00",
    istorija: [
      ["RESENA", "2020-04-11 00:00:00"],
      ["NA_CEKANJU", "2020-04-12 00:00:00"],
      ["RESENA", "2020-04-20 00:00:00"],
    ],
  });
  upisiPrijavu({
    kategorijaId: K.rasveta,
    status: "ODBIJENA",
    kreirana: "2020-05-01 00:00:00",
    istorija: [["ODBIJENA", "2020-05-02 00:00:00"]],
  });
  upisiPrijavu({ kategorijaId: K.deponije, status: "NA_CEKANJU", kreirana: "2020-12-31 23:59:59" });

  // Van 2020: dan pre i dan posle
  upisiPrijavu({
    kategorijaId: K.putevi,
    sluzbaId: S.putevi,
    status: "RESENA",
    kreirana: "2019-12-31 23:59:59",
    istorija: [["RESENA", "2020-01-05 00:00:00"]],
  });
  upisiPrijavu({ kategorijaId: K.putevi, status: "PRIHVACENA", kreirana: "2021-01-01 00:00:00" });
}

test("US-14: administrator vidi tačne brojeve prijavljenih, obrađenih i rešenih problema za period", async () => {
  upisiPodatkeZa2020();

  const r = await statistika("?od=2020-01-01&do=2020-12-31");
  assert.equal(r.status, 200);
  const s = r.telo;

  assert.deepEqual(Object.keys(s), [
    "ukupno",
    "poStatusu",
    "poKategoriji",
    "poSluzbi",
    "prosecnoVremeResavanjaDana",
    "poMesecima",
  ]);
  assert.deepEqual(s.ukupno, { prijavljeno: 8, obradjeno: 6, reseno: 3, odbijeno: 1 });
  assert.deepEqual(s.poStatusu, { NA_CEKANJU: 2, PRIHVACENA: 1, U_OBRADI: 1, RESENA: 3, ODBIJENA: 1 });

  // (0,5 + 2,5 + 1) / 3 = 1,333… → 1,3
  assert.equal(s.prosecnoVremeResavanjaDana, 1.3);
});

test("US-14: po kategorijama – sve kategorije, i one sa 0, po srpskoj abecedi", async () => {
  const r = await statistika("?od=2020-01-01&do=2020-12-31");
  const sveKategorije = db.prepare("SELECT id, naziv FROM kategorija").all();
  const id = (naziv) => sveKategorije.find((k) => k.naziv === naziv).id;

  assert.deepEqual(r.telo.poKategoriji, [
    { id: id("Čistoća trotoara"), naziv: "Čistoća trotoara", ukupno: 0, reseno: 0 },
    { id: K.deponije, naziv: "Divlje deponije", ukupno: 2, reseno: 1 },
    { id: K.rasveta, naziv: "Neispravna ulična rasveta", ukupno: 3, reseno: 1 },
    { id: id("Neuređene javne površine"), naziv: "Neuređene javne površine", ukupno: 0, reseno: 0 },
    { id: id("Oštećena urbana oprema"), naziv: "Oštećena urbana oprema", ukupno: 0, reseno: 0 },
    { id: K.putevi, naziv: "Oštećeni putevi i trotoari", ukupno: 3, reseno: 1 },
  ]);
  assert.equal(r.telo.poKategoriji.length, sveKategorije.length);
});

test("US-14: po službama – sve službe, i one sa 0", async () => {
  const r = await statistika("?od=2020-01-01&do=2020-12-31");
  const urbana = db.prepare("SELECT id FROM sluzba WHERE naziv = ?").get("JKP „Urbana oprema”").id;

  assert.deepEqual(r.telo.poSluzbi, [
    { id: S.cistoca, naziv: "JKP „Čistoća i zelenilo”", dodeljeno: 1, reseno: 1 },
    { id: S.rasveta, naziv: "JKP „Javna rasveta”", dodeljeno: 2, reseno: 1 },
    { id: S.putevi, naziv: "JKP „Putevi”", dodeljeno: 2, reseno: 1 },
    { id: urbana, naziv: "JKP „Urbana oprema”", dodeljeno: 0, reseno: 0 },
  ]);
});

test("US-14: filter po datumu podnošenja – oba datuma su uključena, može i samo jedan", async () => {
  const prijavljeno = async (upit) => (await statistika(upit)).telo.ukupno.prijavljeno;

  assert.equal(await prijavljeno("?od=2020-03-05&do=2020-03-05"), 1, "jedan dan");
  assert.equal(await prijavljeno("?od=2020-03-01&do=2020-03-31"), 3, "mart 2020");
  assert.equal(await prijavljeno("?od=2020-12-31&do=2021-01-01"), 2, "granica godina");
  assert.equal(await prijavljeno("?do=2020-12-31"), 9, "samo do: i prijava iz 2019");
  assert.equal(await prijavljeno("?od=2021-01-01&do=2021-12-31"), 1);

  // Samo od: sve od tog dana (i prijave iz poslednjih 6 meseci)
  const ukupnoBezFiltera = await prijavljeno("");
  assert.equal(await prijavljeno("?od=2019-01-01"), ukupnoBezFiltera);
  assert.equal(await prijavljeno("?od=2020-01-01"), ukupnoBezFiltera - 1);

  // Prazan filter (?od=&do=) znači „bez filtera”, kao kod ostalih lista
  assert.equal(await prijavljeno("?od=&do="), ukupnoBezFiltera);
});

test("US-14: period bez prijava – nule, sve kategorije i službe, prosečno vreme null, meseci sa 0", async () => {
  const r = await statistika("?od=2010-01-01&do=2010-12-31");
  assert.equal(r.status, 200);
  const s = r.telo;

  assert.deepEqual(s.ukupno, { prijavljeno: 0, obradjeno: 0, reseno: 0, odbijeno: 0 });
  assert.deepEqual(s.poStatusu, { NA_CEKANJU: 0, PRIHVACENA: 0, U_OBRADI: 0, RESENA: 0, ODBIJENA: 0 });
  assert.equal(s.prosecnoVremeResavanjaDana, null);
  assert.equal(s.poKategoriji.length, db.prepare("SELECT COUNT(*) AS n FROM kategorija").get().n);
  assert.ok(s.poKategoriji.every((k) => k.ukupno === 0 && k.reseno === 0));
  assert.equal(s.poSluzbi.length, db.prepare("SELECT COUNT(*) AS n FROM sluzba").get().n);
  assert.ok(s.poSluzbi.every((k) => k.dodeljeno === 0 && k.reseno === 0));

  // Filter važi i za mesece: svih 6 meseci postoji, sa 0
  assert.equal(s.poMesecima.length, 6);
  assert.deepEqual(s.poMesecima.map((m) => m.mesec), [-5, -4, -3, -2, -1, 0].map(mesec));
  assert.ok(s.poMesecima.every((m) => m.prijavljeno === 0 && m.reseno === 0));
});

test("US-14: statistika se zasniva na podacima u sistemu – prati prijave i promene napravljene preko API-ja", async () => {
  const pre = (await statistika()).telo;

  const nova = await posalji(
    "POST",
    "/prijave",
    { naslov: "Rupa za statistiku", opis: "Opis", kategorijaId: K.deponije, adresa: "Adresa 2" },
    gradjanin
  );
  assert.equal(nova.status, 201);
  const id = nova.telo.id;

  const posleNove = (await statistika()).telo;
  assert.equal(posleNove.ukupno.prijavljeno, pre.ukupno.prijavljeno + 1);
  assert.equal(posleNove.ukupno.obradjeno, pre.ukupno.obradjeno, "nova prijava još nije obrađena");
  assert.equal(posleNove.poStatusu.NA_CEKANJU, pre.poStatusu.NA_CEKANJU + 1);

  await posalji("PATCH", `/prijave/${id}/sluzba`, { sluzbaId: S.cistoca }, sluzbenik);
  await posalji("PATCH", `/prijave/${id}/status`, { status: "U_OBRADI" }, sluzbenik);
  await posalji("PATCH", `/prijave/${id}/status`, { status: "RESENA" }, sluzbenik);

  const posle = (await statistika()).telo;
  assert.deepEqual(posle.ukupno, {
    prijavljeno: pre.ukupno.prijavljeno + 1,
    obradjeno: pre.ukupno.obradjeno + 1,
    reseno: pre.ukupno.reseno + 1,
    odbijeno: pre.ukupno.odbijeno,
  });
  assert.equal(posle.poStatusu.NA_CEKANJU, pre.poStatusu.NA_CEKANJU);
  assert.equal(posle.poStatusu.RESENA, pre.poStatusu.RESENA + 1);

  const kategorija = (s) => s.poKategoriji.find((k) => k.id === K.deponije);
  assert.deepEqual(kategorija(posle), { ...kategorija(pre), ukupno: kategorija(pre).ukupno + 1, reseno: kategorija(pre).reseno + 1 });
  const sluzba = (s) => s.poSluzbi.find((k) => k.id === S.cistoca);
  assert.deepEqual(sluzba(posle), { ...sluzba(pre), dodeljeno: sluzba(pre).dodeljeno + 1, reseno: sluzba(pre).reseno + 1 });

  const tekuci = (s) => s.poMesecima[5];
  assert.equal(tekuci(posle).mesec, mesec(0));
  assert.equal(tekuci(posle).prijavljeno, tekuci(pre).prijavljeno + 1);
  assert.equal(tekuci(posle).reseno, tekuci(pre).reseno + 1);

  // Rešena za nekoliko milisekundi – prosečno vreme je i dalje broj na jednu decimalu
  assert.equal(typeof posle.prosecnoVremeResavanjaDana, "number");
  assert.equal(posle.prosecnoVremeResavanjaDana, Math.round(posle.prosecnoVremeResavanjaDana * 10) / 10);
});

test("US-14: pregled statistike ne menja ništa u bazi", async () => {
  const stanje = () =>
    ["prijava", "istorija_statusa", "obavestenje"].map(
      (t) => ({ ...db.prepare(`SELECT COUNT(*) AS n, MAX(id) AS poslednji FROM ${t}`).get() })
    );
  const pre = stanje();
  await statistika();
  await statistika("?od=2020-01-01&do=2020-12-31");
  assert.deepEqual(stanje(), pre);
});

test("US-14: neispravan datum ili „od” posle „do” → 400 sa porukom za polje", async () => {
  const neispravni = [
    ["?od=2020-13-01", "od"],
    ["?od=2020-02-30", "od"],
    ["?od=2021-02-29", "od"], // 2021. nije prestupna
    ["?od=20200101", "od"],
    ["?od=2020-1-1", "od"],
    ["?od=juce", "od"],
    ["?od=2020-01-01T00:00", "od"],
    ["?od=2020-01-01&od=2020-02-01", "od"], // poslat dva puta
    ["?do=2020-00-10", "do"],
    ["?do=abc", "do"],
    ["?od=2020-06-02&do=2020-06-01", "do"], // od posle do
  ];
  for (const [upit, polje] of neispravni) {
    const r = await statistika(upit);
    assert.equal(r.status, 400, upit);
    assert.equal(r.telo.greska, "Neispravan period", upit);
    assert.ok(r.telo.polja[polje], `${upit} → polja.${polje}`);
  }

  const oba = await statistika("?od=x&do=y");
  assert.deepEqual(Object.keys(oba.telo.polja).sort(), ["do", "od"]);

  // 29. februar prestupne godine je ispravan
  assert.equal((await statistika("?od=2020-02-29&do=2020-02-29")).status, 200);
});

test("US-14: običan građanin i službenik nemaju pristup statistici (403)", async () => {
  for (const token of [gradjanin, sluzbenik]) {
    const r = await statistika("", token);
    assert.equal(r.status, 403);
    assert.equal(r.telo.greska, "Nemate pravo pristupa");
    assert.equal(r.telo.ukupno, undefined);
  }
});

test("US-14: statistika traži prijavljenog korisnika (401)", async () => {
  const bez = await statistika("", null);
  assert.equal(bez.status, 401);
  assert.ok(bez.telo.greska);

  const losToken = await statistika("", "nije-pravi-token");
  assert.equal(losToken.status, 401);
});
