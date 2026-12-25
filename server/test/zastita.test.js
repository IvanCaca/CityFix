// Automatski testovi za EN-07 Zaštita od spama.
// Pokretanje: npm test   (koristi posebnu, privremenu bazu – vaša lokalna baza se ne dira)
//
// `npm test` za ostale testove podiže granice (test/ogranicenja.env), pa ovde
// pre učitavanja aplikacije vraćamo prave, podrazumevane granice.
import { test, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const privremeniFolder = fs.mkdtempSync(path.join(os.tmpdir(), "cityfix-test-"));
process.env.DB_PATH = path.join(privremeniFolder, "test.db");
process.env.MAX_PRIJAVA_PO_SATU = "10";
process.env.MAX_NEUSPESNIH_PRIJAVA = "5";
process.env.ZAKLJUCAVANJE_MINUTA = "15";
process.env.MAX_REGISTRACIJA_PO_SATU = "5";

const { app } = await import("../src/app.js");
const { db } = await import("../src/db/index.js");
const { vreme, obrisiBrojace, klizniProzor } = await import("../src/ogranicenja.js");
await import("../src/db/seed.js");

let server;
let url;
let kategorijaId;

const pravoVreme = vreme.sada;
const MINUT = 60 * 1000;

// Pomera sat za brojače u memoriji – bez stvarnog čekanja
function pomeriSat(minuta) {
  const pomak = minuta * MINUT;
  vreme.sada = () => Date.now() + pomak;
}

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;
  kategorijaId = db.prepare("SELECT id FROM kategorija WHERE aktivna = 1 ORDER BY id LIMIT 1").get().id;
});

// Svaki test počinje sa praznim brojačima i pravim vremenom
beforeEach(() => obrisiBrojace());
afterEach(() => {
  vreme.sada = pravoVreme;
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
  return { status: odgovor.status, telo: await odgovor.json(), retryAfter: odgovor.headers.get("retry-after") };
}

const prijava = (korisnickoIme, lozinka) => posalji("POST", "/auth/prijava", { korisnickoIme, lozinka });

const podaciNaloga = (korisnickoIme) => ({
  ime: "Test",
  prezime: "Građanin",
  korisnickoIme,
  email: `${korisnickoIme}@primer.rs`,
  lozinka: "lozinka123",
});

// Registruje novog građanina i vraća njegov token i id.
// Brojač registracija se posle briše, da pripremni nalozi ne troše granicu testa.
async function noviGradjanin(korisnickoIme) {
  const r = await posalji("POST", "/auth/registracija", podaciNaloga(korisnickoIme));
  assert.equal(r.status, 201);
  const p = await prijava(korisnickoIme, "lozinka123");
  obrisiBrojace();
  return { token: p.telo.token, id: r.telo.id };
}

const novaPrijava = (token, i = 1) =>
  posalji("POST", "/prijave", { naslov: `Rupa ${i}`, opis: "Rupa na putu", kategorijaId, adresa: "Glavna 1" }, token);

// Retry-After je ceo broj sekundi, najviše `max`
function proveriRetryAfter(r, max) {
  assert.match(r.retryAfter ?? "", /^\d+$/, "nedostaje zaglavlje Retry-After");
  const sekundi = Number(r.retryAfter);
  assert.ok(sekundi > 0 && sekundi <= max, `Retry-After ${sekundi} nije u (0, ${max}]`);
  return sekundi;
}

// ---------------------------- Nove prijave ----------------------------

test("EN-07: 11. prijava u sat vremena → 429 sa Retry-After, a drugi građanin i dalje može da šalje", async () => {
  const prvi = await noviGradjanin("spamer");
  const drugi = await noviGradjanin("komsija");

  for (let i = 1; i <= 10; i++) {
    const r = await novaPrijava(prvi.token, i);
    assert.equal(r.status, 201, `prijava ${i} treba da prođe`);
  }

  const jedanaesta = await novaPrijava(prvi.token, 11);
  assert.equal(jedanaesta.status, 429);
  assert.match(jedanaesta.telo.greska, /^Poslali ste previše prijava\. Pokušajte ponovo za \d+ minuta?\.$/);
  proveriRetryAfter(jedanaesta, 3600);

  const brojUBazi = db.prepare("SELECT COUNT(*) AS n FROM prijava WHERE podnosilac_id = ?").get(prvi.id).n;
  assert.equal(brojUBazi, 10, "odbijena prijava se ne upisuje");

  // Ograničenje je po nalogu – drugi građanin nije pogođen
  const odDrugog = await novaPrijava(drugi.token);
  assert.equal(odDrugog.status, 201);
});

test("EN-07: prijave se broje iz baze (važi i posle restarta), a starije od sat vremena se ne računaju", async () => {
  const g = await noviGradjanin("posle_restarta");

  // 10 prijava upisanih direktno u bazu – kao da su poslate pre restarta servera,
  // pa u memoriji nema nikakvog brojača
  const upis = db.prepare(
    `INSERT INTO prijava (naslov, opis, adresa, podnosilac_id, kategorija_id, kreirana)
     VALUES ('Stara', 'Opis', 'Adresa 1', ?, ?, datetime('now', ?))`
  );
  for (let i = 0; i < 10; i++) upis.run(g.id, kategorijaId, `-${50 - i} minutes`);

  const r = await novaPrijava(g.token);
  assert.equal(r.status, 429);
  // Najstarija od 10 je poslata pre 50 minuta – mesto se oslobađa za oko 10 minuta
  const sekundi = proveriRetryAfter(r, 10 * 60);
  assert.ok(sekundi > 9 * 60, `Retry-After ${sekundi} treba da bude oko 600`);
  assert.match(r.telo.greska, /za 10 minuta\.$/);

  // Kad prijave „ostare” (više od 60 minuta), građanin opet može da šalje
  db.prepare("UPDATE prijava SET kreirana = datetime('now', '-61 minutes') WHERE podnosilac_id = ?").run(g.id);
  assert.equal((await novaPrijava(g.token)).status, 201);
});

// ---------------------------- Prijava na sistem ----------------------------

test("EN-07: posle 5 pogrešnih lozinki 6. pokušaj dobija 429 i sa tačnom lozinkom; drugo ime nije pogođeno", async () => {
  for (let i = 1; i <= 5; i++) {
    const r = await prijava("gradjanin", "pogresna-lozinka");
    assert.equal(r.status, 401, `pokušaj ${i} treba da bude 401`);
  }

  const sesti = await prijava("gradjanin", "gradjanin123");
  assert.equal(sesti.status, 429);
  assert.equal(sesti.telo.token, undefined, "zaključano ime ne dobija token");
  assert.match(sesti.telo.greska, /^Previše neuspešnih pokušaja prijave\. Pokušajte ponovo za 15 minuta\.$/);
  const sekundi = proveriRetryAfter(sesti, 15 * 60);
  assert.ok(sekundi > 14 * 60);

  // Isto ime drugim slovima je isti nalog za brojač
  assert.equal((await prijava("GRADJANIN", "gradjanin123")).status, 429);

  // Drugo korisničko ime nije pogođeno
  const drugo = await prijava("sluzbenik", "sluzbenik123");
  assert.equal(drugo.status, 200);
  assert.ok(drugo.telo.token);
});

test("EN-07: posle isteka zaključavanja (15 minuta) prijava opet radi", async () => {
  for (let i = 0; i < 5; i++) await prijava("admin", "pogresna-lozinka");
  assert.equal((await prijava("admin", "admin123")).status, 429);

  pomeriSat(14);
  assert.equal((await prijava("admin", "admin123")).status, 429, "posle 14 minuta je i dalje zaključano");

  pomeriSat(15);
  const r = await prijava("admin", "admin123");
  assert.equal(r.status, 200);
  assert.ok(r.telo.token);
});

test("EN-07: neuspešni pokušaji stariji od 15 minuta se ne računaju", async () => {
  for (let i = 0; i < 4; i++) await prijava("gradjanin", "pogresna-lozinka");
  pomeriSat(16);
  // Prethodna 4 su istekla – ovaj je tek prvi u prozoru, pa nema zaključavanja
  assert.equal((await prijava("gradjanin", "pogresna-lozinka")).status, 401);
  assert.equal((await prijava("gradjanin", "gradjanin123")).status, 200);
});

test("EN-07: uspešna prijava briše brojač neuspešnih pokušaja", async () => {
  for (let i = 0; i < 4; i++) await prijava("gradjanin", "pogresna-lozinka");
  assert.equal((await prijava("gradjanin", "gradjanin123")).status, 200);

  // Brojač je obrisan – još 4 pogrešne ne zaključavaju (4 + 4 bi inače bilo više od 5)
  for (let i = 0; i < 4; i++) {
    assert.equal((await prijava("gradjanin", "pogresna-lozinka")).status, 401);
  }
  assert.equal((await prijava("gradjanin", "gradjanin123")).status, 200);
});

test("EN-07: poruke su na srpskom i ne otkrivaju da li nalog postoji", async () => {
  // Pogrešna lozinka za postojeći nalog i bilo koja lozinka za nepostojeći – ista poruka
  const postoji = await prijava("gradjanin", "pogresna-lozinka");
  const nePostoji = await prijava("niko_ovako_ne_postoji", "pogresna-lozinka");
  assert.equal(postoji.status, 401);
  assert.deepEqual(nePostoji, postoji);

  // Nepostojeće ime se zaključava isto kao postojeće, istom porukom i istim zaglavljem
  for (let i = 0; i < 4; i++) {
    await prijava("gradjanin", "pogresna-lozinka");
    await prijava("niko_ovako_ne_postoji", "pogresna-lozinka");
  }
  const zakljucanPostoji = await prijava("gradjanin", "gradjanin123");
  const zakljucanNePostoji = await prijava("niko_ovako_ne_postoji", "bilo-sta");
  assert.equal(zakljucanPostoji.status, 429);
  assert.equal(zakljucanNePostoji.status, 429);
  assert.equal(zakljucanNePostoji.telo.greska, zakljucanPostoji.telo.greska);
  assert.deepEqual(Object.keys(zakljucanPostoji.telo), ["greska"], "odgovor ima samo poruku");
  assert.doesNotMatch(zakljucanPostoji.telo.greska, /nalog|postoji|lozink/i);
  assert.match(zakljucanPostoji.telo.greska, /Pokušajte ponovo za \d+ minuta?\./);
});

// ---------------------------- Registracija ----------------------------

test("EN-07: 6. registracija sa iste IP adrese u sat vremena → 429 sa Retry-After", async () => {
  for (let i = 1; i <= 5; i++) {
    const r = await posalji("POST", "/auth/registracija", podaciNaloga(`novi${i}`));
    assert.equal(r.status, 201, `registracija ${i} treba da prođe`);
  }

  const sesta = await posalji("POST", "/auth/registracija", podaciNaloga("novi6"));
  assert.equal(sesta.status, 429);
  assert.match(sesta.telo.greska, /^Sa ove adrese je napravljeno previše novih naloga\. Pokušajte ponovo za \d+ minuta?\.$/);
  proveriRetryAfter(sesta, 3600);
  assert.equal(db.prepare("SELECT 1 FROM korisnik WHERE korisnicko_ime = 'novi6'").get(), undefined);

  // Posle sat vremena opet može
  pomeriSat(61);
  assert.equal((await posalji("POST", "/auth/registracija", podaciNaloga("novi6"))).status, 201);
});

test("EN-07: neuspela registracija (neispravni ili zauzeti podaci) se ne broji", async () => {
  for (let i = 0; i < 6; i++) {
    assert.equal((await posalji("POST", "/auth/registracija", {})).status, 400);
    assert.equal((await posalji("POST", "/auth/registracija", podaciNaloga("gradjanin"))).status, 409);
  }
  assert.equal((await posalji("POST", "/auth/registracija", podaciNaloga("ipak_moze"))).status, 201);
});

// ---------------------------- Klizni prozor ----------------------------

test("EN-07: klizni prozor briše stare unose, pa Map ne raste bez kraja", () => {
  const prozor = klizniProzor(10 * MINUT);
  for (let i = 0; i < 100; i++) prozor.dodaj(`ip-${i}`);
  assert.equal(prozor.velicina(), 100);
  assert.equal(prozor.cekanje("ip-1", 1) > 0, true);

  // Posle isteka prozora (i minuta za čišćenje) jedan novi unos počisti sve stare
  pomeriSat(12);
  prozor.dodaj("novi");
  assert.equal(prozor.velicina(), 1);
  assert.equal(prozor.cekanje("ip-1", 1), 0);
});
