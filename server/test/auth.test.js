// Automatski testovi za US-01 i US-16 – svaki test odgovara jednom kriterijumu prihvatanja.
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

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;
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

const noviKorisnik = {
  ime: "Pera",
  prezime: "Perić",
  korisnickoIme: "pera",
  email: "pera@primer.rs",
  lozinka: "lozinka123",
};

// ---------------------------- US-01 ----------------------------

test("US-01: korisnik može da se registruje i nalog se čuva", async () => {
  const r = await posalji("POST", "/auth/registracija", noviKorisnik);
  assert.equal(r.status, 201);
  assert.ok(r.telo.id);

  const sacuvan = db.prepare("SELECT * FROM korisnik WHERE korisnicko_ime = 'pera'").get();
  assert.equal(sacuvan.uloga, "GRADJANIN");
  assert.notEqual(sacuvan.lozinka_hash, "lozinka123", "lozinka ne sme biti sačuvana kao običan tekst");
});

test("US-01: sistem proverava obavezna polja", async () => {
  const r = await posalji("POST", "/auth/registracija", {});
  assert.equal(r.status, 400);
  for (const polje of ["ime", "prezime", "korisnickoIme", "email", "lozinka"]) {
    assert.ok(r.telo.polja[polje], `nedostaje poruka za polje ${polje}`);
  }
});

test("US-01: sistem proverava format e-mail adrese", async () => {
  const r = await posalji("POST", "/auth/registracija", { ...noviKorisnik, korisnickoIme: "x1", email: "nije-email" });
  assert.equal(r.status, 400);
  assert.ok(r.telo.polja.email);
});

test("US-01: zauzeto korisničko ime nije dozvoljeno", async () => {
  const r = await posalji("POST", "/auth/registracija", { ...noviKorisnik, email: "drugi@primer.rs" });
  assert.equal(r.status, 409);
  assert.ok(r.telo.polja.korisnickoIme);
});

test("US-01: zauzet e-mail nije dozvoljen", async () => {
  const r = await posalji("POST", "/auth/registracija", { ...noviKorisnik, korisnickoIme: "pera2", email: "PERA@primer.rs" });
  assert.equal(r.status, 409);
  assert.ok(r.telo.polja.email);
});

test("US-01: registracijom se ne može dobiti uloga administratora", async () => {
  const r = await posalji("POST", "/auth/registracija", {
    ...noviKorisnik, korisnickoIme: "haker", email: "haker@primer.rs", uloga: "ADMIN",
  });
  assert.equal(r.status, 201);
  const k = db.prepare("SELECT uloga FROM korisnik WHERE korisnicko_ime = 'haker'").get();
  assert.equal(k.uloga, "GRADJANIN");
});

// ---------------------------- US-16 ----------------------------

test("US-16: korisnik se prijavljuje korisničkim imenom i lozinkom i dobija svoju ulogu", async () => {
  const r = await posalji("POST", "/auth/prijava", { korisnickoIme: "pera", lozinka: "lozinka123" });
  assert.equal(r.status, 200);
  assert.ok(r.telo.token);
  assert.equal(r.telo.korisnik.uloga, "GRADJANIN");
  assert.equal(r.telo.korisnik.lozinka_hash, undefined, "lozinka se ne sme slati frontendu");

  const ja = await posalji("GET", "/auth/ja", null, r.telo.token);
  assert.equal(ja.status, 200);
  assert.equal(ja.telo.korisnickoIme, "pera");
});

test("US-16: svaka uloga dobija svoju ulogu posle prijave", async () => {
  for (const [ime, lozinka, ocekivana] of [
    ["admin", "admin123", "ADMIN"],
    ["sluzbenik", "sluzbenik123", "SLUZBENIK"],
    ["gradjanin", "gradjanin123", "GRADJANIN"],
  ]) {
    const r = await posalji("POST", "/auth/prijava", { korisnickoIme: ime, lozinka });
    assert.equal(r.telo.korisnik.uloga, ocekivana);
  }
});

test("US-16: pogrešna lozinka se odbija uz poruku", async () => {
  const r = await posalji("POST", "/auth/prijava", { korisnickoIme: "pera", lozinka: "pogresna" });
  assert.equal(r.status, 401);
  assert.ok(r.telo.greska);
});

test("US-16: nepostojeći korisnik se odbija uz istu poruku", async () => {
  const r = await posalji("POST", "/auth/prijava", { korisnickoIme: "nepostoji", lozinka: "bilo-sta1" });
  assert.equal(r.status, 401);
  assert.equal(r.telo.greska, "Pogrešno korisničko ime ili lozinka");
});

test("US-16: neaktivan nalog ne može da se prijavi i gubi pristup", async () => {
  const prijava = await posalji("POST", "/auth/prijava", { korisnickoIme: "pera", lozinka: "lozinka123" });
  db.prepare("UPDATE korisnik SET aktivan = 0 WHERE korisnicko_ime = 'pera'").run();

  const r = await posalji("POST", "/auth/prijava", { korisnickoIme: "pera", lozinka: "lozinka123" });
  assert.equal(r.status, 403);

  const stariToken = await posalji("GET", "/auth/ja", null, prijava.telo.token);
  assert.equal(stariToken.status, 401);

  db.prepare("UPDATE korisnik SET aktivan = 1 WHERE korisnicko_ime = 'pera'").run();
});

test("US-16: zaštićene rute traže prijavu i odgovarajuću ulogu", async () => {
  const bezTokena = await posalji("GET", "/sluzbe");
  assert.equal(bezTokena.status, 401);

  const gradjanin = await posalji("POST", "/auth/prijava", { korisnickoIme: "gradjanin", lozinka: "gradjanin123" });
  const zabranjeno = await posalji("GET", "/sluzbe", null, gradjanin.telo.token);
  assert.equal(zabranjeno.status, 403);

  const sluzbenik = await posalji("POST", "/auth/prijava", { korisnickoIme: "sluzbenik", lozinka: "sluzbenik123" });
  const dozvoljeno = await posalji("GET", "/sluzbe", null, sluzbenik.telo.token);
  assert.equal(dozvoljeno.status, 200);
  assert.ok(dozvoljeno.telo.length > 0);
});

test("US-16: lažan token se odbija", async () => {
  const r = await posalji("GET", "/auth/ja", null, "nije.pravi.token");
  assert.equal(r.status, 401);
});
