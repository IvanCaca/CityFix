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
