// Testovi za US-09 Promena statusa prijave i US-12 Dodeljivanje prijava nadležnim službama.
// Po jedan test za svaki kriterijum prihvatanja i za svaku grešku.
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
let vesna;
let kategorijaId;
let sluzbe;

const STATUSI = ["NA_CEKANJU", "PRIHVACENA", "U_OBRADI", "RESENA", "ODBIJENA"];
const STARO_VREME = "2020-01-01 10:00:00";

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  admin = await prijaviSe("admin", "admin123");
  gradjanin = await prijaviSe("gradjanin", "gradjanin123");
  vesna = await noviGradjanin("vesna", "Vesna", "Vesić");
  kategorijaId = db.prepare("SELECT id FROM kategorija WHERE aktivna = 1 ORDER BY id LIMIT 1").get().id;
  sluzbe = db.prepare("SELECT id, naziv FROM sluzba ORDER BY id").all();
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

// Nova prijava građanina Vesne (NA_CEKANJU); vreme izmene se pomera u prošlost,
// da bi se videlo da ga promena osvežava
async function novaPrijava(naslov = "Rupa na kolovozu") {
  const r = await posalji(
    "POST",
    "/prijave",
    { naslov, opis: `Opis: ${naslov}`, kategorijaId, adresa: "Bulevar oslobođenja 10" },
    vesna
  );
  assert.equal(r.status, 201);
  db.prepare("UPDATE prijava SET izmenjena = ? WHERE id = ?").run(STARO_VREME, r.telo.id);
  return r.telo.id;
}

const promeniStatus = (id, telo, token = sluzbenik) => posalji("PATCH", `/prijave/${id}/status`, telo, token);
const dodeliSluzbu = (id, telo, token = sluzbenik) => posalji("PATCH", `/prijave/${id}/sluzba`, telo, token);

const idKorisnika = (korisnickoIme) =>
  db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme).id;

// Sve što o prijavi piše u bazi – za proveru da greška ništa ne menja
function stanje(id) {
  return {
    prijava: { ...db.prepare("SELECT * FROM prijava WHERE id = ?").get(id) },
    istorija: db.prepare("SELECT * FROM istorija_statusa WHERE prijava_id = ? ORDER BY id").all(id).map((r) => ({ ...r })),
  };
}

function istorija(id) {
  return db
    .prepare("SELECT stari_status, novi_status, promenio_id FROM istorija_statusa WHERE prijava_id = ? ORDER BY id")
    .all(id)
    .map((r) => [r.stari_status, r.novi_status, r.promenio_id]);
}

const sada = () => db.prepare("SELECT datetime('now') AS t").get().t;

// ---------------------------- US-09 ----------------------------

test("US-09: službenik menja status prijave i sistem čuva novi status i vreme promene", async () => {
  const id = await novaPrijava();

  const r = await promeniStatus(id, { status: "PRIHVACENA" });
  assert.equal(r.status, 200);
  assert.equal(r.telo.id, id);
  assert.equal(r.telo.status, "PRIHVACENA");
  assert.equal(r.telo.razlogOdbijanja, null);

  const sacuvana = db.prepare("SELECT status, razlog_odbijanja, izmenjena FROM prijava WHERE id = ?").get(id);
  assert.equal(sacuvana.status, "PRIHVACENA");
  assert.equal(sacuvana.razlog_odbijanja, null);
  assert.notEqual(sacuvana.izmenjena, STARO_VREME, "vreme izmene mora biti osveženo");
  assert.ok(sacuvana.izmenjena.slice(0, 10) === sada().slice(0, 10));
});

test("US-09: odgovor ima isti oblik kao službenički detalji prijave", async () => {
  const id = await novaPrijava();

  const r = await promeniStatus(id, { status: "U_OBRADI" });
  const detalji = await posalji("GET", `/prijave/${id}`, null, sluzbenik);
  assert.deepEqual(r.telo, detalji.telo);
  assert.deepEqual(r.telo.podnosilac, { id: idKorisnika("vesna"), ime: "Vesna", prezime: "Vesić" });
  assert.deepEqual(r.telo.istorija.at(-1).promenio, { ime: "Marko", prezime: "Službenik", uloga: "SLUZBENIK" });
});

test("US-09: službenik i admin mogu da postave svaki od dozvoljenih statusa", async () => {
  const id = await novaPrijava();
  // Krećemo od NA_CEKANJU, pa je ono poslednje (isti status se ne može postaviti ponovo)
  const redosled = ["PRIHVACENA", "U_OBRADI", "RESENA", "ODBIJENA", "NA_CEKANJU"];
  for (const [i, status] of redosled.entries()) {
    const token = i % 2 === 0 ? sluzbenik : admin;
    const r = await promeniStatus(id, { status, razlog: "Prijava je duplikat postojeće" }, token);
    assert.equal(r.status, 200, status);
    assert.equal(r.telo.status, status);
  }
  assert.deepEqual([...redosled].sort(), [...STATUSI].sort());
});

test("US-09: nepoznat ili izostavljen status se odbija (400, polja.status) i ništa se ne upisuje", async () => {
  const id = await novaPrijava();
  const pre = stanje(id);

  for (const telo of [{}, { status: "" }, { status: "ZATVORENA" }, { status: "prihvacena" }, { status: 1 }]) {
    const r = await promeniStatus(id, telo);
    assert.equal(r.status, 400, JSON.stringify(telo));
    assert.ok(r.telo.greska);
    assert.ok(r.telo.polja.status, JSON.stringify(telo));
  }
  assert.deepEqual(stanje(id), pre);
});

test("US-09: isti status kao trenutni se odbija (400) i ništa se ne upisuje", async () => {
  const id = await novaPrijava();
  const pre = stanje(id);

  const r = await promeniStatus(id, { status: "NA_CEKANJU" });
  assert.equal(r.status, 400);
  assert.equal(r.telo.greska, "Prijava već ima taj status");
  assert.deepEqual(stanje(id), pre);
});

test("US-09: prilikom odbijanja razlog je obavezan i mora imati 5–500 znakova", async () => {
  const id = await novaPrijava();
  const pre = stanje(id);

  for (const razlog of [undefined, null, "", "     ", "abcd", "  abcd  ", "x".repeat(501)]) {
    const r = await promeniStatus(id, { status: "ODBIJENA", razlog });
    assert.equal(r.status, 400, `razlog: ${JSON.stringify(razlog)}`);
    assert.ok(r.telo.greska);
    assert.ok(r.telo.polja.razlog, `razlog: ${JSON.stringify(razlog)}`);
  }
  assert.deepEqual(stanje(id), pre, "neuspelo odbijanje ne sme ništa da upiše");

  const najkraci = await promeniStatus(id, { status: "ODBIJENA", razlog: "  abcde  " });
  assert.equal(najkraci.status, 200);
  assert.equal(najkraci.telo.razlogOdbijanja, "abcde", "razlog se čuva bez razmaka na krajevima");

  const id2 = await novaPrijava();
  const najduzi = await promeniStatus(id2, { status: "ODBIJENA", razlog: "x".repeat(500) });
  assert.equal(najduzi.status, 200);
});

test("US-09: razlog se čuva samo za odbijenu prijavu, za ostale statuse se ignoriše i briše", async () => {
  const id = await novaPrijava();

  const prihvacena = await promeniStatus(id, { status: "PRIHVACENA", razlog: "Ovo se ne čuva" });
  assert.equal(prihvacena.status, 200);
  assert.equal(prihvacena.telo.razlogOdbijanja, null);

  const odbijena = await promeniStatus(id, { status: "ODBIJENA", razlog: "Problem nije u nadležnosti grada" });
  assert.equal(odbijena.telo.razlogOdbijanja, "Problem nije u nadležnosti grada");
  assert.equal(
    db.prepare("SELECT razlog_odbijanja FROM prijava WHERE id = ?").get(id).razlog_odbijanja,
    "Problem nije u nadležnosti grada"
  );

  // Vraćanje odbijene prijave u obradu briše stari razlog
  const ponovo = await promeniStatus(id, { status: "U_OBRADI" });
  assert.equal(ponovo.status, 200);
  assert.equal(ponovo.telo.razlogOdbijanja, null);
  assert.equal(db.prepare("SELECT razlog_odbijanja FROM prijava WHERE id = ?").get(id).razlog_odbijanja, null);
});

test("US-09: istorija ima tačne redove (stari → novi status i ko je promenio)", async () => {
  const id = await novaPrijava();
  const vesnaId = idKorisnika("vesna");
  const sluzbenikId = idKorisnika("sluzbenik");
  const adminId = idKorisnika("admin");

  await promeniStatus(id, { status: "PRIHVACENA" });
  await promeniStatus(id, { status: "PRIHVACENA" }); // greška – isti status
  await promeniStatus(id, { status: "ODBIJENA" }); // greška – nema razloga
  await promeniStatus(id, { status: "U_OBRADI" }, admin);
  await promeniStatus(id, { status: "U_OBRADI" }, gradjanin); // greška – 403
  await promeniStatus(id, { status: "RESENA" });

  assert.deepEqual(istorija(id), [
    [null, "NA_CEKANJU", vesnaId],
    ["NA_CEKANJU", "PRIHVACENA", sluzbenikId],
    ["PRIHVACENA", "U_OBRADI", adminId],
    ["U_OBRADI", "RESENA", sluzbenikId],
  ]);

  const detalji = await posalji("GET", `/prijave/${id}`, null, sluzbenik);
  assert.deepEqual(
    detalji.telo.istorija.map((s) => [s.stariStatus, s.noviStatus, s.promenio.uloga]),
    [
      [null, "NA_CEKANJU", "GRADJANIN"],
      ["NA_CEKANJU", "PRIHVACENA", "SLUZBENIK"],
      ["PRIHVACENA", "U_OBRADI", "ADMIN"],
      ["U_OBRADI", "RESENA", "SLUZBENIK"],
    ]
  );
});

test("US-09: građanin vidi ažurirani status u „Moje prijave” i u detaljima", async () => {
  const id = await novaPrijava("Prijava koju prati građanin");

  await promeniStatus(id, { status: "U_OBRADI" });

  const moje = await posalji("GET", "/prijave/moje", null, vesna);
  assert.equal(moje.telo.find((p) => p.id === id).status, "U_OBRADI");

  const detalji = await posalji("GET", `/prijave/${id}`, null, vesna);
  assert.equal(detalji.status, 200);
  assert.equal(detalji.telo.status, "U_OBRADI");
  assert.equal(detalji.telo.razlogOdbijanja, null);
  assert.deepEqual(detalji.telo.istorija.at(-1), {
    stariStatus: "NA_CEKANJU",
    noviStatus: "U_OBRADI",
    vreme: detalji.telo.istorija.at(-1).vreme,
  });
  assert.equal(detalji.telo.istorija.at(-1).promenio, undefined, "građanin ne vidi ko je menjao status");
});

test("US-09: građanin vidi da je prijava odbijena i razlog odbijanja", async () => {
  const id = await novaPrijava("Prijava koja će biti odbijena");

  await promeniStatus(id, { status: "ODBIJENA", razlog: "Prijava je duplikat prijave #1" });

  const moje = await posalji("GET", "/prijave/moje?status=ODBIJENA", null, vesna);
  assert.ok(moje.telo.some((p) => p.id === id));

  const detalji = await posalji("GET", `/prijave/${id}`, null, vesna);
  assert.equal(detalji.telo.status, "ODBIJENA");
  assert.equal(detalji.telo.razlogOdbijanja, "Prijava je duplikat prijave #1");
});

test("US-09: brojač „prihvaćene danas” raste posle prihvatanja prijave", async () => {
  const id = await novaPrijava();
  const pre = (await posalji("GET", "/prijave/brojaci", null, sluzbenik)).telo;

  await promeniStatus(id, { status: "PRIHVACENA" });

  const posle = (await posalji("GET", "/prijave/brojaci", null, sluzbenik)).telo;
  assert.equal(posle.prihvaceneDanas, pre.prihvaceneDanas + 1);
  assert.equal(posle.naCekanju, pre.naCekanju - 1);
});

test("US-09: neispravan broj prijave → 400, nepostojeća prijava → 404", async () => {
  for (const id of ["abc", "1.5", "-1"]) {
    const r = await promeniStatus(id, { status: "PRIHVACENA" });
    assert.equal(r.status, 400, `id ${id}`);
    assert.ok(r.telo.greska);
  }

  const r = await promeniStatus(999999, { status: "PRIHVACENA" });
  assert.equal(r.status, 404);
  assert.ok(r.telo.greska);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM istorija_statusa WHERE prijava_id = 999999").get().n, 0);
});

test("US-09: građanin ne može da menja status (403), neprijavljen korisnik dobija 401", async () => {
  const id = await novaPrijava();
  const pre = stanje(id);

  // Ni građanin čija je prijava
  for (const token of [vesna, gradjanin]) {
    const r = await promeniStatus(id, { status: "PRIHVACENA" }, token);
    assert.equal(r.status, 403);
    assert.ok(r.telo.greska);
  }

  const bezTokena = await posalji("PATCH", `/prijave/${id}/status`, { status: "PRIHVACENA" });
  assert.equal(bezTokena.status, 401);

  assert.deepEqual(stanje(id), pre);
});

// ---------------------------- US-12 ----------------------------

test("US-12: službenik dodeljuje prijavu službi i sistem pamti dodelu", async () => {
  const id = await novaPrijava();
  db.prepare("UPDATE prijava SET status = 'PRIHVACENA' WHERE id = ?").run(id);
  const [s] = sluzbe;

  const r = await dodeliSluzbu(id, { sluzbaId: s.id });
  assert.equal(r.status, 200);
  assert.equal(r.telo.sluzba.id, s.id);
  assert.equal(r.telo.sluzba.naziv, s.naziv);
  assert.ok(r.telo.sluzba.dodeljena);

  const sacuvana = db.prepare("SELECT sluzba_id, dodeljena, izmenjena, status FROM prijava WHERE id = ?").get(id);
  assert.equal(sacuvana.sluzba_id, s.id);
  assert.equal(sacuvana.dodeljena, r.telo.sluzba.dodeljena);
  assert.equal(sacuvana.dodeljena.slice(0, 10), sada().slice(0, 10));
  assert.notEqual(sacuvana.izmenjena, STARO_VREME, "vreme izmene mora biti osveženo");
  assert.equal(sacuvana.status, "PRIHVACENA", "dodela ne menja status");
});

test("US-12: odgovor ima isti oblik kao službenički detalji prijave", async () => {
  const id = await novaPrijava();

  const r = await dodeliSluzbu(id, { sluzbaId: sluzbe[1].id }, admin);
  assert.equal(r.status, 200);
  const detalji = await posalji("GET", `/prijave/${id}`, null, sluzbenik);
  assert.deepEqual(r.telo, detalji.telo);
  assert.ok(r.telo.podnosilac);
  assert.ok(r.telo.istorija[0].promenio);
});

test("US-12: sluzbaId može biti broj ili broj kao tekst", async () => {
  const id = await novaPrijava();
  const r = await dodeliSluzbu(id, { sluzbaId: String(sluzbe[2].id) });
  assert.equal(r.status, 200);
  assert.equal(r.telo.sluzba.id, sluzbe[2].id);
});

test("US-12: prijava se može ponovo dodeliti drugoj službi", async () => {
  const id = await novaPrijava();
  await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
  db.prepare("UPDATE prijava SET dodeljena = ? WHERE id = ?").run(STARO_VREME, id);

  const r = await dodeliSluzbu(id, { sluzbaId: sluzbe[1].id });
  assert.equal(r.status, 200);
  assert.equal(r.telo.sluzba.id, sluzbe[1].id);
  assert.notEqual(r.telo.sluzba.dodeljena, STARO_VREME, "vreme dodele se osvežava pri promeni službe");
  assert.equal(db.prepare("SELECT sluzba_id FROM prijava WHERE id = ?").get(id).sluzba_id, sluzbe[1].id);
});

test("US-12: ponovni izbor iste službe ne menja vreme dodele", async () => {
  const id = await novaPrijava();
  await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
  db.prepare("UPDATE prijava SET dodeljena = ?, izmenjena = ? WHERE id = ?").run(STARO_VREME, STARO_VREME, id);

  const r = await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
  assert.equal(r.status, 200);
  assert.equal(r.telo.sluzba.dodeljena, STARO_VREME);
  assert.equal(r.telo.izmenjena, STARO_VREME);
});

test("US-12: služba je obavezna i mora postojati (400, polja.sluzbaId), a ništa se ne menja", async () => {
  const id = await novaPrijava();
  const pre = stanje(id);

  for (const telo of [{}, { sluzbaId: "" }, { sluzbaId: null }, { sluzbaId: 99999 }, { sluzbaId: "abc" },
    { sluzbaId: 1.5 }, { sluzbaId: -1 }, { sluzbaId: "1.5" }]) {
    const r = await dodeliSluzbu(id, telo);
    assert.equal(r.status, 400, JSON.stringify(telo));
    assert.ok(r.telo.greska);
    assert.ok(r.telo.polja.sluzbaId, JSON.stringify(telo));
  }
  assert.deepEqual(stanje(id), pre);
});

test("US-12: odbijenoj prijavi ne može se dodeliti služba (400)", async () => {
  const id = await novaPrijava();
  await promeniStatus(id, { status: "ODBIJENA", razlog: "Nije komunalni problem" });
  const pre = stanje(id);

  const r = await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
  assert.equal(r.status, 400);
  assert.ok(r.telo.greska);
  assert.deepEqual(stanje(id), pre);
});

test("US-12: dodela ne menja status i ne upisuje ništa u istoriju statusa", async () => {
  const id = await novaPrijava();
  const pre = stanje(id);

  await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });

  const posle = stanje(id);
  assert.equal(posle.prijava.status, pre.prijava.status);
  assert.deepEqual(posle.istorija, pre.istorija);
});

test("US-12: u detaljima prijave službenik i građanin vide trenutnu dodelu", async () => {
  const id = await novaPrijava();

  const pre = await posalji("GET", `/prijave/${id}`, null, sluzbenik);
  assert.equal(pre.telo.sluzba, null, "dok nije dodeljena, služba je null");

  const dodela = await dodeliSluzbu(id, { sluzbaId: sluzbe[3].id });
  const ocekivano = { id: sluzbe[3].id, naziv: sluzbe[3].naziv, dodeljena: dodela.telo.sluzba.dodeljena };

  const zaSluzbenika = await posalji("GET", `/prijave/${id}`, null, sluzbenik);
  assert.deepEqual(zaSluzbenika.telo.sluzba, ocekivano);

  const zaGradjanina = await posalji("GET", `/prijave/${id}`, null, vesna);
  assert.deepEqual(zaGradjanina.telo.sluzba, ocekivano);
});

test("US-12: neispravan broj prijave → 400, nepostojeća prijava → 404", async () => {
  for (const id of ["abc", "1.5", "-1"]) {
    const r = await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
    assert.equal(r.status, 400, `id ${id}`);
    assert.ok(r.telo.greska);
  }

  const r = await dodeliSluzbu(999999, { sluzbaId: sluzbe[0].id });
  assert.equal(r.status, 404);
  assert.ok(r.telo.greska);
});

test("US-12: građanin ne može da dodeli službu (403), neprijavljen korisnik dobija 401", async () => {
  const id = await novaPrijava();
  const pre = stanje(id);

  for (const token of [vesna, gradjanin]) {
    const r = await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id }, token);
    assert.equal(r.status, 403);
    assert.ok(r.telo.greska);
  }

  const bezTokena = await posalji("PATCH", `/prijave/${id}/sluzba`, { sluzbaId: sluzbe[0].id });
  assert.equal(bezTokena.status, 401);

  assert.deepEqual(stanje(id), pre);
});
