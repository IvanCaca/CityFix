// Testovi za US-13 Označavanje dupliranih prijava.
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

let sluzbenik;
let admin;
let ana; // podnosi prijave
let pera; // drugi građanin
let kategorijaId;

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  admin = await prijaviSe("admin", "admin123");
  ana = await noviGradjanin("ana", "Ana", "Anić");
  pera = await noviGradjanin("pera", "Pera", "Perić");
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

const idKorisnika = (korisnickoIme) =>
  db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme).id;

// Nova prijava (NA_CEKANJU); sa `status` je službenik odmah prebacuje u taj status
async function novaPrijava(naslov = "Rupa na kolovozu", token = ana, status = null) {
  const r = await posalji(
    "POST",
    "/prijave",
    { naslov, opis: `Opis: ${naslov}`, kategorijaId, adresa: "Bulevar oslobođenja 10" },
    token
  );
  assert.equal(r.status, 201);
  if (status) {
    const promena = await promeniStatus(r.telo.id, { status, razlog: "Nije u nadležnosti grada" });
    assert.equal(promena.status, 200);
  }
  return r.telo.id;
}

const promeniStatus = (id, telo, token = sluzbenik) => posalji("PATCH", `/prijave/${id}/status`, telo, token);
const oznaci = (id, telo, token) => posalji("POST", `/prijave/${id}/duplikat`, telo, token);
const detalji = (id, token) => posalji("GET", `/prijave/${id}`, null, token);
const brojOznaka = (prijavaId) =>
  db.prepare("SELECT COUNT(*) AS n FROM oznaka_duplikata WHERE prijava_id = ?").get(prijavaId).n;

// ---------------------------- Označavanje ----------------------------

test("US-13: građanin označava svoju prijavu kao mogući duplikat druge prijave (201)", async () => {
  const original = await novaPrijava("Rupa ispred škole");
  const duplikat = await novaPrijava("Rupa kod škole");

  const r = await oznaci(duplikat, { originalId: original, napomena: "  Ista rupa, prijavila sam dvaput.  " }, ana);
  assert.equal(r.status, 201);
  assert.deepEqual(r.telo, {
    id: r.telo.id,
    prijavaId: duplikat,
    originalId: original,
    napomena: "Ista rupa, prijavila sam dvaput.",
    kreirana: r.telo.kreirana,
  });
  assert.ok(Number.isInteger(r.telo.id));
  assert.match(r.telo.kreirana, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  // Kriterijum: sistem čuva oznaku – ko je označio, koju prijavu i kao duplikat koje
  const sacuvana = { ...db.prepare("SELECT * FROM oznaka_duplikata WHERE id = ?").get(r.telo.id) };
  assert.deepEqual(sacuvana, {
    id: r.telo.id,
    prijava_id: duplikat,
    korisnik_id: idKorisnika("ana"),
    original_id: original,
    napomena: "Ista rupa, prijavila sam dvaput.",
    kreirana: r.telo.kreirana,
  });
});

test("US-13: originalId i napomena nisu obavezni; prazna napomena se čuva kao null, originalId može kao tekst", async () => {
  const bezTela = await oznaci(await novaPrijava("Bez tela"), null, ana);
  assert.equal(bezTela.status, 201);
  assert.equal(bezTela.telo.originalId, null);
  assert.equal(bezTela.telo.napomena, null);

  const prazno = await oznaci(await novaPrijava("Prazna polja"), { originalId: "", napomena: "   " }, ana);
  assert.equal(prazno.status, 201);
  assert.equal(prazno.telo.originalId, null);
  assert.equal(prazno.telo.napomena, null);

  const original = await novaPrijava("Original");
  const kaoTekst = await oznaci(await novaPrijava("Kopija"), { originalId: String(original) }, ana);
  assert.equal(kaoTekst.status, 201);
  assert.equal(kaoTekst.telo.originalId, original);

  // Napomena od tačno 300 znakova (posle brisanja razmaka) je dozvoljena
  const dugacka = await oznaci(await novaPrijava("Duga napomena"), { napomena: ` ${"a".repeat(300)} ` }, ana);
  assert.equal(dugacka.status, 201);
  assert.equal(dugacka.telo.napomena.length, 300);
});

test("US-13: građanin može da označi tuđu javnu prijavu (PRIHVACENA, U_OBRADI, RESENA)", async () => {
  for (const status of ["PRIHVACENA", "U_OBRADI", "RESENA"]) {
    const id = await novaPrijava(`Anina prijava – ${status}`, ana, status);
    const r = await oznaci(id, { napomena: "Video sam istu prijavu na mapi" }, pera);
    assert.equal(r.status, 201, status);
    assert.equal(r.telo.prijavaId, id);
  }
});

test("US-13: tuđa nejavna (NA_CEKANJU, ODBIJENA) ili nepostojeća prijava → 404 sa istom porukom, ništa se ne upisuje", async () => {
  const naCekanju = await novaPrijava("Anina prijava na čekanju");
  const odbijena = await novaPrijava("Anina odbijena prijava", ana, "ODBIJENA");

  const nepostojeca = await oznaci(999999, {}, pera);
  assert.equal(nepostojeca.status, 404);
  assert.equal(nepostojeca.telo.greska, "Prijava ne postoji");

  for (const id of [naCekanju, odbijena]) {
    const r = await oznaci(id, { napomena: "Pokušaj" }, pera);
    assert.equal(r.status, 404);
    assert.deepEqual(r.telo, nepostojeca.telo, "ne otkrivamo da tuđa nejavna prijava postoji");
    assert.equal(brojOznaka(id), 0);
  }

  // Svoju odbijenu prijavu vlasnica ipak može da označi
  assert.equal((await oznaci(odbijena, {}, ana)).status, 201);
});

test("US-13: isti korisnik istu prijavu označava samo jednom (409), a drugi korisnik može", async () => {
  const id = await novaPrijava("Prihvaćena prijava", ana, "PRIHVACENA");

  assert.equal((await oznaci(id, { napomena: "Prvi put" }, ana)).status, 201);

  const drugiPut = await oznaci(id, { napomena: "Drugi put, drugačija napomena" }, ana);
  assert.equal(drugiPut.status, 409);
  assert.ok(drugiPut.telo.greska);
  assert.equal(brojOznaka(id), 1);
  assert.equal(
    db.prepare("SELECT napomena FROM oznaka_duplikata WHERE prijava_id = ?").get(id).napomena,
    "Prvi put",
    "prva oznaka ostaje nepromenjena"
  );

  assert.equal((await oznaci(id, {}, pera)).status, 201);
  assert.equal(brojOznaka(id), 2);
});

test("US-13: oznaka ne menja status prijave, istoriju ni vreme izmene, ne briše prijavu i ne pravi obaveštenje", async () => {
  const original = await novaPrijava("Original za proveru");
  const ids = [await novaPrijava("Na čekanju"), await novaPrijava("Prihvaćena", ana, "PRIHVACENA")];

  const stanje = (id) => ({
    prijava: { ...db.prepare("SELECT * FROM prijava WHERE id = ?").get(id) },
    istorija: db.prepare("SELECT COUNT(*) AS n FROM istorija_statusa WHERE prijava_id = ?").get(id).n,
    obavestenja: db.prepare("SELECT COUNT(*) AS n FROM obavestenje WHERE prijava_id = ?").get(id).n,
  });

  for (const id of ids) {
    const pre = stanje(id);
    const preOriginal = stanje(original);
    assert.equal((await oznaci(id, { originalId: original }, ana)).status, 201);
    // Pera ne vidi Anin original na čekanju, pa označava bez njega; Aninu prijavu na čekanju ne vidi ni nju (404)
    assert.equal((await oznaci(id, {}, pera)).status, id === ids[0] ? 404 : 201);
    assert.deepEqual(stanje(id), pre);
    assert.deepEqual(stanje(original), preOriginal, "ni original se ne menja");
  }

  // Prijava se i dalje vidi svuda kao pre
  const moje = (await posalji("GET", "/prijave/moje", null, ana)).telo.map((p) => p.id);
  for (const id of ids) assert.ok(moje.includes(id));
  assert.equal((await detalji(ids[0], ana)).telo.status, "NA_CEKANJU");
  assert.equal((await detalji(ids[1], sluzbenik)).telo.status, "PRIHVACENA");
});

test("US-13: neispravan originalId ili predugačka napomena → 400 sa porukom za polje", async () => {
  const id = await novaPrijava("Prijava za proveru podataka");
  const tudjaNaCekanju = await novaPrijava("Perina prijava na čekanju", pera);

  const neispravni = [
    [{ originalId: 999999 }, "originalId"], // ne postoji
    [{ originalId: id }, "originalId"], // ista prijava
    [{ originalId: String(id) }, "originalId"],
    [{ originalId: tudjaNaCekanju }, "originalId"], // tuđa nejavna – za Anu „ne postoji”
    [{ originalId: "abc" }, "originalId"],
    [{ originalId: 1.5 }, "originalId"],
    [{ originalId: -1 }, "originalId"],
    [{ originalId: true }, "originalId"],
    [{ napomena: "a".repeat(301) }, "napomena"],
  ];
  for (const [telo, polje] of neispravni) {
    const r = await oznaci(id, telo, ana);
    assert.equal(r.status, 400, JSON.stringify(telo));
    assert.equal(r.telo.greska, "Proverite unete podatke");
    assert.ok(r.telo.polja[polje], `${JSON.stringify(telo)} → polja.${polje}`);
  }

  // Nepostojeća i tuđa nejavna prijava kao original daju istu poruku
  const nepostoji = await oznaci(id, { originalId: 999999 }, ana);
  const tudja = await oznaci(id, { originalId: tudjaNaCekanju }, ana);
  assert.deepEqual(tudja.telo, nepostoji.telo);

  const oba = await oznaci(id, { originalId: id, napomena: "b".repeat(301) }, ana);
  assert.deepEqual(Object.keys(oba.telo.polja).sort(), ["napomena", "originalId"]);

  assert.equal(brojOznaka(id), 0, "nijedna neuspešna oznaka nije upisana");

  for (const neispravan of ["abc", "1.5", "-1"]) {
    const r = await oznaci(neispravan, {}, ana);
    assert.equal(r.status, 400, neispravan);
    assert.equal(r.telo.greska, "Neispravan broj prijave");
  }
});

test("US-13: označavanje je samo za građanina – službenik i admin 403, bez prijave 401", async () => {
  const id = await novaPrijava("Prijava za proveru pristupa", ana, "PRIHVACENA");

  for (const token of [sluzbenik, admin]) {
    const r = await oznaci(id, {}, token);
    assert.equal(r.status, 403);
    assert.equal(r.telo.greska, "Nemate pravo pristupa");
  }

  const bez = await oznaci(id, {});
  assert.equal(bez.status, 401);
  assert.ok(bez.telo.greska);
  assert.equal((await oznaci(id, {}, "nije-pravi-token")).status, 401);

  assert.equal(brojOznaka(id), 0);
});

// ---------------------------- Prikaz službeniku ----------------------------

test("US-13: službenik i admin u listi prijava vide brojOznakaDuplikata", async () => {
  const oznacena = await novaPrijava("Dvaput označena", ana, "PRIHVACENA");
  const neoznacena = await novaPrijava("Neoznačena");
  await oznaci(oznacena, {}, ana);
  await oznaci(oznacena, {}, pera);

  for (const token of [sluzbenik, admin]) {
    const r = await posalji("GET", "/prijave", null, token);
    assert.equal(r.status, 200);
    assert.ok(r.telo.every((p) => Number.isInteger(p.brojOznakaDuplikata)), "svaki element ima broj");
    assert.equal(r.telo.find((p) => p.id === oznacena).brojOznakaDuplikata, 2);
    assert.equal(r.telo.find((p) => p.id === neoznacena).brojOznakaDuplikata, 0);
  }

  // Građanin u svojoj listi ne dobija to polje
  const moje = await posalji("GET", "/prijave/moje", null, ana);
  assert.ok(moje.telo.every((p) => p.brojOznakaDuplikata === undefined));
});

test("US-13: brojač oznaceniDuplikati broji prijave na čekanju sa bar jednom oznakom", async () => {
  const brojac = async (token = sluzbenik) =>
    (await posalji("GET", "/prijave/brojaci", null, token)).telo.oznaceniDuplikati;
  const pre = await brojac();
  assert.equal(typeof pre, "number");

  // Prijavu na čekanju može da označi samo vlasnica (za druge nije javna)
  const naCekanju = await novaPrijava("Na čekanju, označena");
  await oznaci(naCekanju, {}, ana);
  const istaKaoJavna = await novaPrijava("Prihvaćena, označena", ana, "PRIHVACENA");
  await oznaci(istaKaoJavna, {}, pera); // nije na čekanju – ne broji se
  assert.equal(await brojac(), pre + 1);

  // Kad službenik pregleda prijavu, više ne čeka – brojač se smanjuje
  await promeniStatus(naCekanju, { status: "PRIHVACENA" });
  await oznaci(naCekanju, {}, pera);
  assert.equal(await brojac(), pre);

  // Vraćena na čekanje – ponovo se broji, i to jednom iako sada ima dve oznake
  await promeniStatus(naCekanju, { status: "NA_CEKANJU" });
  assert.equal(await brojac(), pre + 1);
  assert.equal(await brojac(admin), pre + 1);
});

test("US-13: službenik i admin u detaljima vide sve oznake – ko je označio, original, napomenu i vreme", async () => {
  const original = await novaPrijava("Ugašena svetiljka u parku", pera, "PRIHVACENA");
  const id = await novaPrijava("Ne radi svetlo u parku", ana, "PRIHVACENA");

  await oznaci(id, { originalId: original, napomena: "Isti stub kao u Perinoj prijavi" }, ana);
  await oznaci(id, {}, pera);

  for (const token of [sluzbenik, admin]) {
    const r = await detalji(id, token);
    assert.equal(r.status, 200);
    const [prva, druga] = r.telo.oznakeDuplikata;
    assert.deepEqual(r.telo.oznakeDuplikata, [
      {
        korisnik: { ime: "Ana", prezime: "Anić" },
        original: { id: original, naslov: "Ugašena svetiljka u parku" },
        napomena: "Isti stub kao u Perinoj prijavi",
        kreirana: prva.kreirana,
      },
      { korisnik: { ime: "Pera", prezime: "Perić" }, original: null, napomena: null, kreirana: druga.kreirana },
    ]);
    assert.equal(r.telo.moguciDuplikatOznacioSam, undefined);
  }

  // Neoznačena prijava ima praznu listu
  assert.deepEqual((await detalji(original, sluzbenik)).telo.oznakeDuplikata, []);

  // I odgovor posle promene statusa (isti oblik kao službenički detalji) sadrži oznake
  const promena = await promeniStatus(id, { status: "U_OBRADI" });
  assert.equal(promena.telo.oznakeDuplikata.length, 2);
  // Kriterijum: oznaka ne odlučuje ništa – službenik i dalje sam menja status
  assert.equal(promena.telo.status, "U_OBRADI");
});

test("US-13: građanin u detaljima vidi samo da li je sam označio prijavu, bez tuđih imena", async () => {
  const id = await novaPrijava("Anina prijava koju označava Pera", ana, "PRIHVACENA");
  await oznaci(id, { napomena: "Tajna napomena Pere" }, pera);

  const preOznake = await detalji(id, ana);
  assert.equal(preOznake.status, 200);
  assert.equal(preOznake.telo.moguciDuplikatOznacioSam, false, "Pera je označio, Ana nije");
  assert.equal(preOznake.telo.oznakeDuplikata, undefined);
  const tekst = JSON.stringify(preOznake.telo);
  assert.ok(!tekst.includes("Perić") && !tekst.includes("Tajna napomena"), "nema tuđih imena ni napomena");

  await oznaci(id, {}, ana);
  const posle = await detalji(id, ana);
  assert.equal(posle.telo.moguciDuplikatOznacioSam, true);
  assert.equal(posle.telo.oznakeDuplikata, undefined);
  assert.ok(!JSON.stringify(posle.telo).includes("Perić"));

  // Pera i dalje ne može da otvori Aninu prijavu (US-04) – oznaka mu ne daje pristup
  assert.equal((await detalji(id, pera)).status, 404);
});

test("US-13: brisanje prijave briše i njene oznake (ON DELETE CASCADE)", async () => {
  const id = await novaPrijava("Prijava koja se briše", ana, "PRIHVACENA");
  await oznaci(id, {}, ana);
  await oznaci(id, {}, pera);
  assert.equal(brojOznaka(id), 2);

  db.prepare("DELETE FROM prijava WHERE id = ?").run(id);
  assert.equal(brojOznaka(id), 0);
});
