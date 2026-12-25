// Testovi za US-08 Pregled pristiglih prijava – po jedan test za svaki kriterijum prihvatanja.
// Pokretanje: npm test   (koristi posebnu, privremenu bazu – vaša lokalna baza se ne dira)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const privremeniFolder = fs.mkdtempSync(path.join(os.tmpdir(), "cityfix-test-"));
process.env.DB_PATH = path.join(privremeniFolder, "test.db");

const { app } = await import("../src/app.js");
const { db } = await import("../src/db/index.js");
await import("../src/db/seed.js");

let server;
let url;

let sluzbenik;
let admin;
let gradjanin;
let jova;
let maja;
let k1;
let k2;

// Prijave dva građanina, po redu kojim su stigle (A najstarija)
const P = {};

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  admin = await prijaviSe("admin", "admin123");
  gradjanin = await prijaviSe("gradjanin", "gradjanin123");
  jova = await noviGradjanin("jova", "Jova", "Jovanović");
  maja = await noviGradjanin("maja", "Maja", "Majić");
  [k1, k2] = db.prepare("SELECT id FROM kategorija WHERE aktivna = 1 ORDER BY id LIMIT 2").all().map((k) => k.id);

  P.A = await novaPrijava(jova, { naslov: "Rupa na kolovozu", adresa: "Bulevar oslobođenja 10", kategorijaId: k1 });
  P.B = await novaPrijava(maja, { naslov: "Ne radi ulična rasveta", adresa: "Čika Ljubina 5", kategorijaId: k2 });
  P.C = await novaPrijava(jova, { naslov: "Divlja deponija", lat: 45.25, lng: 19.84, kategorijaId: k2 });
  P.D = await novaPrijava(maja, { naslov: "Polomljena klupa", adresa: "Šumadijska 3", kategorijaId: k1 });

  // Prijave napravljene u istoj sekundi imaju isto vreme, pa im ovde postavljamo različito
  const postaviVreme = db.prepare("UPDATE prijava SET kreirana = ?, izmenjena = ? WHERE id = ?");
  ["A", "B", "C", "D"].forEach((oznaka, i) => {
    const vreme = `2026-01-0${i + 1} 08:00:00`;
    postaviVreme.run(vreme, vreme, P[oznaka]);
  });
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

async function noviGradjanin(korisnickoIme, ime, prezime) {
  await posalji("POST", "/auth/registracija", {
    ime,
    prezime,
    korisnickoIme,
    email: `${korisnickoIme}@primer.rs`,
    lozinka: "lozinka123",
  });
  return prijaviSe(korisnickoIme, "lozinka123");
}

async function novaPrijava(token, podaci) {
  const r = await posalji("POST", "/prijave", { opis: `Opis: ${podaci.naslov}`, ...podaci }, token);
  assert.equal(r.status, 201);
  return r.telo.id;
}

// Lista pristiglih prijava sa datim query parametrima; vraća samo id-jeve
async function idjevi(upit = "") {
  const r = await posalji("GET", `/prijave${upit}`, null, sluzbenik);
  assert.equal(r.status, 200, `GET /prijave${upit}`);
  return r.telo.map((p) => p.id);
}

const idKorisnika = (korisnickoIme) =>
  db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme).id;

// ---------------------------- Lista ----------------------------

test("US-08: službenik vidi listu prijava svih građana", async () => {
  const r = await posalji("GET", "/prijave", null, sluzbenik);
  assert.equal(r.status, 200);
  assert.deepEqual(r.telo.map((p) => p.id).sort(), [P.A, P.B, P.C, P.D].sort());

  const podnosioci = new Set(r.telo.map((p) => p.podnosilac.id));
  assert.deepEqual([...podnosioci].sort(), [idKorisnika("jova"), idKorisnika("maja")].sort());
});

test("US-08: svaka prijava u listi ima podatke za tabelu (kategorija, lokacija, status, podnosilac, služba)", async () => {
  const r = await posalji("GET", "/prijave", null, sluzbenik);
  const a = r.telo.find((p) => p.id === P.A);
  assert.equal(a.naslov, "Rupa na kolovozu");
  assert.equal(a.opis, "Opis: Rupa na kolovozu");
  assert.equal(a.kategorija.id, k1);
  assert.ok(a.kategorija.naziv);
  assert.equal(a.adresa, "Bulevar oslobođenja 10");
  assert.equal(a.status, "NA_CEKANJU");
  assert.ok(a.kreirana && a.izmenjena);
  assert.deepEqual(a.podnosilac, { id: idKorisnika("jova"), ime: "Jova", prezime: "Jovanović" });
  assert.equal(a.sluzba, null);
});

test("US-08: administrator takođe vidi listu pristiglih prijava", async () => {
  const r = await posalji("GET", "/prijave", null, admin);
  assert.equal(r.status, 200);
  assert.equal(r.telo.length, 4);
});

test("US-08: građanin ne može da vidi pristigle prijave (403), neprijavljen korisnik dobija 401", async () => {
  for (const ruta of ["/prijave", "/prijave/brojaci"]) {
    const zabranjeno = await posalji("GET", ruta, null, gradjanin);
    assert.equal(zabranjeno.status, 403, ruta);
    assert.ok(zabranjeno.telo.greska);

    const bezTokena = await posalji("GET", ruta);
    assert.equal(bezTokena.status, 401, ruta);
  }
});

test("US-08: prijave su poređane od najstarije – redom kojim su stigle", async () => {
  assert.deepEqual(await idjevi(), [P.A, P.B, P.C, P.D]);
});

// ---------------------------- Filteri i pretraga ----------------------------

test("US-08: filter po statusu prikazuje nove prijave koje čekaju proveru", async () => {
  db.prepare("UPDATE prijava SET status = 'U_OBRADI' WHERE id = ?").run(P.C);

  assert.deepEqual(await idjevi("?status=NA_CEKANJU"), [P.A, P.B, P.D]);
  assert.deepEqual(await idjevi("?status=U_OBRADI"), [P.C]);
  assert.deepEqual(await idjevi("?status=RESENA"), []);
  assert.deepEqual(await idjevi("?status="), [P.A, P.B, P.C, P.D], "prazan status = svi");
});

test("US-08: nepoznat status u filteru se odbija (400)", async () => {
  const r = await posalji("GET", "/prijave?status=NEPOSTOJECI", null, sluzbenik);
  assert.equal(r.status, 400);
  assert.ok(r.telo.greska);
});

test("US-08: filter po kategoriji (i u kombinaciji sa statusom)", async () => {
  assert.deepEqual(await idjevi(`?kategorijaId=${k1}`), [P.A, P.D]);
  assert.deepEqual(await idjevi(`?kategorijaId=${k2}&status=U_OBRADI`), [P.C]);
  assert.deepEqual(await idjevi("?kategorijaId=99999"), [], "nepostojeća kategorija daje praznu listu");

  for (const los of ["abc", "1.5", "-1"]) {
    const r = await posalji("GET", `/prijave?kategorijaId=${los}`, null, sluzbenik);
    assert.equal(r.status, 400, `kategorijaId=${los}`);
    assert.ok(r.telo.greska);
  }
});

test("US-08: pretraga po naslovu ne zavisi od velikih i malih slova", async () => {
  assert.deepEqual(await idjevi("?pretraga=rupa"), [P.A]);
  assert.deepEqual(await idjevi("?pretraga=RASVETA"), [P.B]);
  assert.deepEqual(await idjevi(`?pretraga=${encodeURIComponent("  Klupa ")}`), [P.D]);
  assert.deepEqual(await idjevi("?pretraga=nema-toga"), []);
});

test("US-08: pretraga po adresi, i sa slovima č, ć, š, ž, đ", async () => {
  assert.deepEqual(await idjevi(`?pretraga=${encodeURIComponent("čika ljubina")}`), [P.B]);
  assert.deepEqual(await idjevi(`?pretraga=${encodeURIComponent("ŠUMADIJSKA")}`), [P.D]);
  assert.deepEqual(await idjevi(`?pretraga=${encodeURIComponent("oslobođenja")}`), [P.A]);
});

test("US-08: pretraga po broju prijave (#broj ili samo broj)", async () => {
  assert.deepEqual(await idjevi(`?pretraga=${encodeURIComponent(`#${P.C}`)}`), [P.C]);
  assert.ok((await idjevi(`?pretraga=${P.C}`)).includes(P.C));
});

// ---------------------------- Brojači ----------------------------

test("US-08: brojači za kartice vraćaju tačne brojeve", async () => {
  const postaviStatus = db.prepare("UPDATE prijava SET status = ? WHERE id = ?");
  postaviStatus.run("NA_CEKANJU", P.A);
  postaviStatus.run("PRIHVACENA", P.B);
  postaviStatus.run("U_OBRADI", P.C);
  postaviStatus.run("U_OBRADI", P.D);

  const upisiIstoriju = db.prepare(
    "INSERT INTO istorija_statusa (prijava_id, stari_status, novi_status, promenio_id, vreme) VALUES (?, ?, ?, ?, ?)"
  );
  const sluzbenikId = idKorisnika("sluzbenik");
  // Danas prihvaćena – broji se
  upisiIstoriju.run(P.B, "NA_CEKANJU", "PRIHVACENA", sluzbenikId, db.prepare("SELECT datetime('now') AS t").get().t);
  // Prihvaćena ranije – ne broji se
  upisiIstoriju.run(P.C, "NA_CEKANJU", "PRIHVACENA", sluzbenikId, "2020-01-01 10:00:00");
  // Danas, ali drugi status – ne broji se
  upisiIstoriju.run(P.C, "PRIHVACENA", "U_OBRADI", sluzbenikId, db.prepare("SELECT datetime('now') AS t").get().t);

  const r = await posalji("GET", "/prijave/brojaci", null, sluzbenik);
  assert.equal(r.status, 200);
  // oznaceniDuplikati (US-13) – u ovom testu nema oznaka duplikata
  assert.deepEqual(r.telo, { naCekanju: 1, prihvaceneDanas: 1, uObradi: 2, oznaceniDuplikati: 0 });

  const zaAdmina = await posalji("GET", "/prijave/brojaci", null, admin);
  assert.equal(zaAdmina.status, 200);
});

// ---------------------------- Detalji ----------------------------

test("US-08: službenik otvara prijavu i vidi opis, kategoriju, lokaciju, podnosioca i istoriju", async () => {
  const r = await posalji("GET", `/prijave/${P.B}`, null, sluzbenik);
  assert.equal(r.status, 200);
  const p = r.telo;
  assert.equal(p.id, P.B);
  assert.equal(p.opis, "Opis: Ne radi ulična rasveta");
  assert.equal(p.kategorija.id, k2);
  assert.ok(p.kategorija.naziv);
  assert.equal(p.adresa, "Čika Ljubina 5");
  assert.equal(p.status, "PRIHVACENA");
  assert.equal(p.sluzba, null);
  assert.deepEqual(p.podnosilac, { id: idKorisnika("maja"), ime: "Maja", prezime: "Majić" });

  assert.equal(p.istorija.length, 2);
  assert.deepEqual(p.istorija[0].promenio, { ime: "Maja", prezime: "Majić", uloga: "GRADJANIN" });
  assert.equal(p.istorija[0].noviStatus, "NA_CEKANJU");
  assert.equal(p.istorija[1].noviStatus, "PRIHVACENA");
  assert.equal(p.istorija[1].promenio.uloga, "SLUZBENIK");
  assert.ok(p.istorija[1].vreme);
});

test("US-08: službenik vidi lokaciju prijave zadate tačkom na mapi", async () => {
  const r = await posalji("GET", `/prijave/${P.C}`, null, admin);
  assert.equal(r.status, 200);
  assert.equal(r.telo.adresa, null);
  assert.equal(r.telo.lat, 45.25);
  assert.equal(r.telo.lng, 19.84);
});

test("US-08: pregled prijave ne menja status, vreme izmene ni istoriju", async () => {
  const procitaj = () => ({
    prijava: { ...db.prepare("SELECT * FROM prijava WHERE id = ?").get(P.A) },
    istorija: db.prepare("SELECT COUNT(*) AS n FROM istorija_statusa WHERE prijava_id = ?").get(P.A).n,
  });
  const pre = procitaj();

  for (const token of [sluzbenik, admin]) {
    assert.equal((await posalji("GET", `/prijave/${P.A}`, null, token)).status, 200);
  }
  await posalji("GET", "/prijave", null, sluzbenik);

  const posle = procitaj();
  assert.equal(posle.prijava.status, "NA_CEKANJU");
  assert.deepEqual(posle, pre);
});

test("US-08: službenik – neispravan broj prijave → 400, nepostojeća → 404", async () => {
  const neispravan = await posalji("GET", "/prijave/abc", null, sluzbenik);
  assert.equal(neispravan.status, 400);

  const nepostojeca = await posalji("GET", "/prijave/999999", null, sluzbenik);
  assert.equal(nepostojeca.status, 404);
  assert.ok(nepostojeca.telo.greska);
});

test("US-08: građanin i dalje ne može da otvori tuđu prijavu (404), a svoju vidi kao ranije", async () => {
  const tudja = await posalji("GET", `/prijave/${P.A}`, null, maja);
  assert.equal(tudja.status, 404);

  const svoja = await posalji("GET", `/prijave/${P.A}`, null, jova);
  assert.equal(svoja.status, 200);
  assert.equal(svoja.telo.podnosilac, undefined);
  assert.deepEqual(Object.keys(svoja.telo.istorija[0]).sort(), ["noviStatus", "stariStatus", "vreme"]);
});
