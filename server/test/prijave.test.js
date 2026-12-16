// Testovi za US-02 i US-04 – po jedan test za svaki kriterijum prihvatanja.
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

// Tokeni za uloge iz početnih podataka
let gradjanin;
let sluzbenik;
let admin;
let kategorijaId;

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  gradjanin = await prijaviSe("gradjanin", "gradjanin123");
  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  admin = await prijaviSe("admin", "admin123");
  kategorijaId = db.prepare("SELECT id FROM kategorija WHERE aktivna = 1 ORDER BY id LIMIT 1").get().id;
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

// Registruje novog građanina i vraća njegov token
async function noviGradjanin(korisnickoIme) {
  await posalji("POST", "/auth/registracija", {
    ime: "Test",
    prezime: "Građanin",
    korisnickoIme,
    email: `${korisnickoIme}@primer.rs`,
    lozinka: "lozinka123",
  });
  return prijaviSe(korisnickoIme, "lozinka123");
}

function ispravnaPrijava(izmene = {}) {
  return {
    naslov: "Rupa na kolovozu",
    opis: "Velika rupa ispred zgrade, opasna za automobile.",
    kategorijaId,
    adresa: "Bulevar oslobođenja 10, Novi Sad",
    ...izmene,
  };
}

// ---------------------------- US-02 ----------------------------

test("US-02: građanin podnosi prijavu sa adresom i ona dobija status NA_CEKANJU", async () => {
  const r = await posalji("POST", "/prijave", ispravnaPrijava(), gradjanin);
  assert.equal(r.status, 201);
  assert.ok(r.telo.id);
  assert.equal(r.telo.status, "NA_CEKANJU");

  const sacuvana = db.prepare("SELECT * FROM prijava WHERE id = ?").get(r.telo.id);
  assert.equal(sacuvana.status, "NA_CEKANJU");
  assert.equal(sacuvana.adresa, "Bulevar oslobođenja 10, Novi Sad");
  assert.equal(sacuvana.kategorija_id, kategorijaId);
  const ja = await posalji("GET", "/auth/ja", null, gradjanin);
  assert.equal(sacuvana.podnosilac_id, ja.telo.id);
});

test("US-02: pri podnošenju se upisuje prvi red u istoriju statusa", async () => {
  const r = await posalji("POST", "/prijave", ispravnaPrijava(), gradjanin);
  const istorija = db.prepare("SELECT * FROM istorija_statusa WHERE prijava_id = ?").all(r.telo.id);
  assert.equal(istorija.length, 1);
  assert.equal(istorija[0].stari_status, null);
  assert.equal(istorija[0].novi_status, "NA_CEKANJU");

  const podnosilac = db.prepare("SELECT podnosilac_id FROM prijava WHERE id = ?").get(r.telo.id);
  assert.equal(istorija[0].promenio_id, podnosilac.podnosilac_id);
});

test("US-02: građanin može da podnese prijavu samo sa tačkom na mapi (bez adrese)", async () => {
  const r = await posalji(
    "POST", "/prijave", ispravnaPrijava({ adresa: undefined, lat: 45.2671, lng: 19.8335 }), gradjanin
  );
  assert.equal(r.status, 201);
  assert.equal(r.telo.status, "NA_CEKANJU");

  const sacuvana = db.prepare("SELECT adresa, lat, lng FROM prijava WHERE id = ?").get(r.telo.id);
  assert.equal(sacuvana.adresa, null);
  assert.equal(sacuvana.lat, 45.2671);
  assert.equal(sacuvana.lng, 19.8335);
});

test("US-02: prijava bez naslova, opisa, kategorije i lokacije se odbija sa porukom za svako polje", async () => {
  const pre = db.prepare("SELECT COUNT(*) AS n FROM prijava").get().n;

  const r = await posalji("POST", "/prijave", {}, gradjanin);
  assert.equal(r.status, 400);
  assert.ok(r.telo.greska);
  for (const polje of ["naslov", "opis", "kategorijaId", "lokacija"]) {
    assert.ok(r.telo.polja[polje], `nedostaje poruka za polje ${polje}`);
  }

  const posle = db.prepare("SELECT COUNT(*) AS n FROM prijava").get().n;
  assert.equal(posle, pre, "odbijena prijava ne sme biti sačuvana");
});

test("US-02: naslov, opis i adresa koji sadrže samo razmake se ne prihvataju", async () => {
  const r = await posalji("POST", "/prijave", ispravnaPrijava({ naslov: "   ", opis: "  ", adresa: "  " }), gradjanin);
  assert.equal(r.status, 400);
  assert.ok(r.telo.polja.naslov);
  assert.ok(r.telo.polja.opis);
  assert.ok(r.telo.polja.lokacija);
});

test("US-02: proverava se dužina naslova, opisa i adrese", async () => {
  const r = await posalji(
    "POST",
    "/prijave",
    ispravnaPrijava({ naslov: "ab", opis: "x".repeat(2001), adresa: "a".repeat(201) }),
    gradjanin
  );
  assert.equal(r.status, 400);
  assert.ok(r.telo.polja.naslov);
  assert.ok(r.telo.polja.opis);
  assert.ok(r.telo.polja.adresa);

  const granicno = await posalji(
    "POST", "/prijave", ispravnaPrijava({ naslov: "x".repeat(100), opis: "y".repeat(2000) }), gradjanin
  );
  assert.equal(granicno.status, 201);
});

test("US-02: nepostojeća kategorija se odbija", async () => {
  const r = await posalji("POST", "/prijave", ispravnaPrijava({ kategorijaId: 99999 }), gradjanin);
  assert.equal(r.status, 400);
  assert.ok(r.telo.polja.kategorijaId);
});

test("US-02: neaktivna kategorija se odbija", async () => {
  const neaktivna = db
    .prepare("INSERT INTO kategorija (naziv, aktivna) VALUES ('Ukinuta kategorija', 0)")
    .run().lastInsertRowid;
  const r = await posalji("POST", "/prijave", ispravnaPrijava({ kategorijaId: Number(neaktivna) }), gradjanin);
  assert.equal(r.status, 400);
  assert.ok(r.telo.polja.kategorijaId);
});

test("US-02: tačka na mapi mora imati ispravne lat i lng", async () => {
  const samoLat = await posalji("POST", "/prijave", ispravnaPrijava({ adresa: "", lat: 45.2 }), gradjanin);
  assert.equal(samoLat.status, 400);
  assert.ok(samoLat.telo.polja.lokacija);

  const vanOpsega = await posalji("POST", "/prijave", ispravnaPrijava({ adresa: "", lat: 91, lng: -181 }), gradjanin);
  assert.equal(vanOpsega.status, 400);
  assert.ok(vanOpsega.telo.polja.lat);
  assert.ok(vanOpsega.telo.polja.lng);

  const tekst = await posalji("POST", "/prijave", ispravnaPrijava({ adresa: "", lat: "45.2", lng: "19.8" }), gradjanin);
  assert.equal(tekst.status, 400);
  assert.ok(tekst.telo.polja.lat);
});

test("US-02: neprijavljen korisnik ne može da podnese prijavu (401)", async () => {
  const r = await posalji("POST", "/prijave", ispravnaPrijava());
  assert.equal(r.status, 401);
  assert.ok(r.telo.greska);
});

test("US-02: službenik i administrator ne mogu da podnesu prijavu (403)", async () => {
  for (const token of [sluzbenik, admin]) {
    const r = await posalji("POST", "/prijave", ispravnaPrijava(), token);
    assert.equal(r.status, 403);
    assert.ok(r.telo.greska);
  }
});

// ---------------------------- US-04 ----------------------------

// Dva nova građanina sa svojim prijavama – da bi se proverilo da niko ne vidi tuđe
let mila;
let laza;
const milinePrijave = [];
let lazinaPrijava;

test("US-04: „Moje prijave” vraća samo prijave prijavljenog građanina", async () => {
  mila = await noviGradjanin("mila");
  laza = await noviGradjanin("laza");

  for (const naslov of ["Prva prijava", "Druga prijava", "Treća prijava"]) {
    const r = await posalji("POST", "/prijave", ispravnaPrijava({ naslov }), mila);
    milinePrijave.push(r.telo.id);
  }
  lazinaPrijava = (await posalji("POST", "/prijave", ispravnaPrijava({ naslov: "Lazina prijava" }), laza)).telo.id;

  const r = await posalji("GET", "/prijave/moje", null, mila);
  assert.equal(r.status, 200);
  assert.equal(r.telo.length, 3);
  assert.deepEqual(r.telo.map((p) => p.id).sort(), [...milinePrijave].sort());

  const lazine = await posalji("GET", "/prijave/moje", null, laza);
  assert.deepEqual(lazine.telo.map((p) => p.id), [lazinaPrijava]);
});

test("US-04: svaka prijava u listi ima naslov, kategoriju, lokaciju, status i datume", async () => {
  const r = await posalji("GET", "/prijave/moje", null, laza);
  const p = r.telo[0];
  assert.equal(p.naslov, "Lazina prijava");
  assert.ok(p.opis);
  assert.equal(p.kategorija.id, kategorijaId);
  assert.ok(p.kategorija.naziv);
  assert.equal(p.adresa, "Bulevar oslobođenja 10, Novi Sad");
  assert.ok("lat" in p && "lng" in p);
  assert.equal(p.status, "NA_CEKANJU");
  assert.ok(p.kreirana);
  assert.ok(p.izmenjena);
});

test("US-04: „Moje prijave” prikazuje najnovije prve", async () => {
  // Prijave napravljene u istoj sekundi imaju isto vreme, pa im ovde postavljamo različito
  const [prva, druga, treca] = milinePrijave;
  const postaviVreme = db.prepare("UPDATE prijava SET kreirana = ? WHERE id = ?");
  postaviVreme.run("2026-01-01 10:00:00", prva);
  postaviVreme.run("2026-01-03 10:00:00", druga);
  postaviVreme.run("2026-01-02 10:00:00", treca);

  const r = await posalji("GET", "/prijave/moje", null, mila);
  assert.deepEqual(r.telo.map((p) => p.id), [druga, treca, prva]);
});

test("US-04: „Moje prijave” se mogu filtrirati po statusu", async () => {
  const [prva, druga] = milinePrijave;
  db.prepare("UPDATE prijava SET status = 'U_OBRADI' WHERE id IN (?, ?)").run(prva, druga);

  const uObradi = await posalji("GET", "/prijave/moje?status=U_OBRADI", null, mila);
  assert.equal(uObradi.status, 200);
  assert.deepEqual(uObradi.telo.map((p) => p.id), [druga, prva]);

  const naCekanju = await posalji("GET", "/prijave/moje?status=NA_CEKANJU", null, mila);
  assert.deepEqual(naCekanju.telo.map((p) => p.id), [milinePrijave[2]]);

  const reseno = await posalji("GET", "/prijave/moje?status=RESENA", null, mila);
  assert.deepEqual(reseno.telo, []);

  const sve = await posalji("GET", "/prijave/moje?status=", null, mila);
  assert.equal(sve.telo.length, 3);
});

test("US-04: nepoznat status u filteru se odbija (400)", async () => {
  const r = await posalji("GET", "/prijave/moje?status=NEPOSTOJECI", null, mila);
  assert.equal(r.status, 400);
  assert.ok(r.telo.greska);
});

test("US-04: „Moje prijave” traže prijavu građanina (401 / 403)", async () => {
  const bezTokena = await posalji("GET", "/prijave/moje");
  assert.equal(bezTokena.status, 401);

  const r = await posalji("GET", "/prijave/moje", null, sluzbenik);
  assert.equal(r.status, 403);
});

test("US-04: građanin otvara svoju prijavu i vidi trenutni status i istoriju promena", async () => {
  const id = milinePrijave[0];
  const ja = db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = 'mila'").get();
  // Simuliramo promenu statusa koju će raditi službenik (US-09)
  db.prepare(
    "INSERT INTO istorija_statusa (prijava_id, stari_status, novi_status, promenio_id, vreme) VALUES (?, 'NA_CEKANJU', 'U_OBRADI', ?, '2999-01-01 10:00:00')"
  ).run(id, ja.id);

  const r = await posalji("GET", `/prijave/${id}`, null, mila);
  assert.equal(r.status, 200);
  assert.equal(r.telo.id, id);
  assert.equal(r.telo.naslov, "Prva prijava");
  assert.equal(r.telo.status, "U_OBRADI");
  assert.equal(r.telo.kategorija.id, kategorijaId);
  assert.equal(r.telo.sluzba, null);
  assert.equal(r.telo.istorija.length, 2);
  assert.deepEqual(
    r.telo.istorija.map((s) => [s.stariStatus, s.noviStatus]),
    [[null, "NA_CEKANJU"], ["NA_CEKANJU", "U_OBRADI"]]
  );
  assert.ok(r.telo.istorija[0].vreme);
});

test("US-04: u detaljima se vidi nadležna služba kada je prijava dodeljena", async () => {
  const sluzba = db.prepare("SELECT id, naziv FROM sluzba ORDER BY id LIMIT 1").get();
  db.prepare("UPDATE prijava SET sluzba_id = ?, dodeljena = '2026-12-17 08:00:00' WHERE id = ?")
    .run(sluzba.id, lazinaPrijava);

  const r = await posalji("GET", `/prijave/${lazinaPrijava}`, null, laza);
  assert.equal(r.status, 200);
  assert.deepEqual(r.telo.sluzba, { id: sluzba.id, naziv: sluzba.naziv, dodeljena: "2026-12-17 08:00:00" });
});

test("US-04: građanin ne može da otvori tuđu prijavu (404)", async () => {
  const r = await posalji("GET", `/prijave/${lazinaPrijava}`, null, mila);
  assert.equal(r.status, 404);

  const nepostojeca = await posalji("GET", "/prijave/999999", null, mila);
  assert.equal(r.telo.greska, nepostojeca.telo.greska, "tuđa i nepostojeća prijava moraju izgledati isto");
});

test("US-04: neispravan broj prijave → 400, nepostojeća prijava → 404", async () => {
  for (const id of ["abc", "1.5", "-1"]) {
    const r = await posalji("GET", `/prijave/${id}`, null, mila);
    assert.equal(r.status, 400, `id ${id}`);
    assert.ok(r.telo.greska);
  }

  const r = await posalji("GET", "/prijave/999999", null, mila);
  assert.equal(r.status, 404);
  assert.ok(r.telo.greska);
});

// Službenički pristup detaljima (US-08) proverava se u sluzbenik.test.js
test("US-04: detalji prijave traže prijavu (401)", async () => {
  const bezTokena = await posalji("GET", `/prijave/${lazinaPrijava}`);
  assert.equal(bezTokena.status, 401);
});

test("US-04: građaninu se u detaljima ne prikazuju podaci samo za službenike", async () => {
  const r = await posalji("GET", `/prijave/${lazinaPrijava}`, null, laza);
  assert.equal(r.telo.podnosilac, undefined);
  assert.equal(r.telo.istorija[0].promenio, undefined);
});
