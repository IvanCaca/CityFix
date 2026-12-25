// Testovi za EN-05 Mehanizam obaveštenja i US-06 Obaveštenja o promenama.
// Po jedan test za svaki zadatak, kriterijum prihvatanja i za svaku grešku.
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
let vesna;
let nikola;
let kategorijaId;
let sluzbe;

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  admin = await prijaviSe("admin", "admin123");
  vesna = await noviGradjanin("vesna", "Vesna", "Vesić");
  nikola = await noviGradjanin("nikola", "Nikola", "Nikolić");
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

async function novaPrijava(naslov = "Rupa na kolovozu", token = vesna) {
  const r = await posalji(
    "POST",
    "/prijave",
    { naslov, opis: `Opis: ${naslov}`, kategorijaId, adresa: "Bulevar oslobođenja 10" },
    token
  );
  assert.equal(r.status, 201);
  return r.telo.id;
}

const promeniStatus = (id, telo, token = sluzbenik) => posalji("PATCH", `/prijave/${id}/status`, telo, token);
const dodeliSluzbu = (id, telo, token = sluzbenik) => posalji("PATCH", `/prijave/${id}/sluzba`, telo, token);

const idKorisnika = (korisnickoIme) =>
  db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme).id;

// Obaveštenja o jednoj prijavi, onako kako su upisana u bazi, od najstarijeg
function obavestenjaZaPrijavu(prijavaId) {
  return db
    .prepare(
      `SELECT korisnik_id, tip, stari_status, novi_status, poruka, procitano
       FROM obavestenje WHERE prijava_id = ? ORDER BY id`
    )
    .all(prijavaId)
    .map((o) => ({ ...o }));
}

const brojObavestenja = (korisnikId) =>
  db.prepare("SELECT COUNT(*) AS n FROM obavestenje WHERE korisnik_id = ?").get(korisnikId).n;

// ---------------------------- EN-05 ----------------------------

test("EN-05: svaka promena statusa pravi tačno jedno obaveštenje za podnosioca, sa tačnim statusima i porukom", async () => {
  const id = await novaPrijava("Rupa na kolovozu");
  const vesnaId = idKorisnika("vesna");

  assert.deepEqual(obavestenjaZaPrijavu(id), [], "nova prijava nema obaveštenja");

  await promeniStatus(id, { status: "PRIHVACENA" });
  await promeniStatus(id, { status: "U_OBRADI" }, admin);
  await promeniStatus(id, { status: "RESENA" });
  await promeniStatus(id, { status: "NA_CEKANJU" });
  await promeniStatus(id, { status: "ODBIJENA", razlog: "  Problem nije u nadležnosti grada.  " });

  const ocekivano = (stari, novi, poruka) => ({
    korisnik_id: vesnaId,
    tip: "PROMENA_STATUSA",
    stari_status: stari,
    novi_status: novi,
    poruka,
    procitano: 0,
  });
  assert.deepEqual(obavestenjaZaPrijavu(id), [
    ocekivano("NA_CEKANJU", "PRIHVACENA", "Vaša prijava „Rupa na kolovozu” je prihvaćena."),
    ocekivano("PRIHVACENA", "U_OBRADI", "Vaša prijava „Rupa na kolovozu” je u obradi."),
    ocekivano("U_OBRADI", "RESENA", "Vaša prijava „Rupa na kolovozu” je rešena."),
    ocekivano("RESENA", "NA_CEKANJU", "Vaša prijava „Rupa na kolovozu” je vraćena na čekanje."),
    ocekivano(
      "NA_CEKANJU",
      "ODBIJENA",
      "Vaša prijava „Rupa na kolovozu” je odbijena. Razlog: Problem nije u nadležnosti grada."
    ),
  ]);
});

test("EN-05: dodela službe pravi obaveštenje, a ponovna dodela iste službe ne pravi", async () => {
  const id = await novaPrijava("Ugašena svetiljka");
  const [prva, druga] = sluzbe;

  await dodeliSluzbu(id, { sluzbaId: prva.id });
  await dodeliSluzbu(id, { sluzbaId: prva.id }); // ista služba – ništa se ne menja
  await dodeliSluzbu(id, { sluzbaId: String(prva.id) }); // i kao tekst je ista služba
  await dodeliSluzbu(id, { sluzbaId: druga.id }, admin); // druga služba – nova dodela

  assert.deepEqual(obavestenjaZaPrijavu(id), [
    {
      korisnik_id: idKorisnika("vesna"),
      tip: "DODELA_SLUZBE",
      stari_status: null,
      novi_status: null,
      poruka: `Vaša prijava „Ugašena svetiljka” je dodeljena službi ${prva.naziv}.`,
      procitano: 0,
    },
    {
      korisnik_id: idKorisnika("vesna"),
      tip: "DODELA_SLUZBE",
      stari_status: null,
      novi_status: null,
      poruka: `Vaša prijava „Ugašena svetiljka” je dodeljena službi ${druga.naziv}.`,
      procitano: 0,
    },
  ]);
  assert.equal(prva.naziv, "JKP „Putevi”");
  assert.equal(obavestenjaZaPrijavu(id)[0].poruka, "Vaša prijava „Ugašena svetiljka” je dodeljena službi JKP „Putevi”.");
});

test("EN-05: neuspela promena statusa ili dodele ne pravi obaveštenje", async () => {
  const id = await novaPrijava();

  const neuspesni = [
    await promeniStatus(id, { status: "ODBIJENA" }), // nema razloga
    await promeniStatus(id, { status: "ODBIJENA", razlog: "abc" }), // prekratak razlog
    await promeniStatus(id, { status: "NA_CEKANJU" }), // isti status
    await promeniStatus(id, { status: "ZATVORENA" }), // nepoznat status
    await promeniStatus(id, { status: "PRIHVACENA" }, vesna), // građanin – 403
    await dodeliSluzbu(id, { sluzbaId: 99999 }), // služba ne postoji
    await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id }, vesna), // građanin – 403
  ];
  for (const r of neuspesni) assert.ok(r.status >= 400, JSON.stringify(r.telo));

  // Odbijenoj prijavi se ne može dodeliti služba
  await promeniStatus(id, { status: "ODBIJENA", razlog: "Prijava je duplikat" });
  const dodela = await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
  assert.equal(dodela.status, 400);

  assert.deepEqual(
    obavestenjaZaPrijavu(id).map((o) => o.novi_status),
    ["ODBIJENA"],
    "postoji samo obaveštenje o jedinoj uspešnoj promeni"
  );
});

test("EN-05: obaveštenje i promena se upisuju u istoj transakciji – ako upis obaveštenja ne uspe, ne menja se ni prijava", async () => {
  const id = await novaPrijava();
  const prijavaPre = { ...db.prepare("SELECT * FROM prijava WHERE id = ?").get(id) };
  const brojIstorije = () => db.prepare("SELECT COUNT(*) AS n FROM istorija_statusa WHERE prijava_id = ?").get(id).n;
  const istorijaPre = brojIstorije();

  // Veštački kvar: baza odbija svako novo obaveštenje
  db.exec(`CREATE TRIGGER kvar_obavestenja BEFORE INSERT ON obavestenje
           BEGIN SELECT RAISE(ABORT, 'test: upis obaveštenja nije uspeo'); END`);
  const greska = console.error;
  console.error = () => {}; // server ispisuje grešku 500 – u testu je očekivana
  try {
    const status = await promeniStatus(id, { status: "PRIHVACENA" });
    assert.equal(status.status, 500);
    const dodela = await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
    assert.equal(dodela.status, 500);
  } finally {
    console.error = greska;
    db.exec("DROP TRIGGER kvar_obavestenja");
  }

  assert.deepEqual({ ...db.prepare("SELECT * FROM prijava WHERE id = ?").get(id) }, prijavaPre);
  assert.equal(brojIstorije(), istorijaPre);
  assert.deepEqual(obavestenjaZaPrijavu(id), []);
});

test("EN-05: službenik i admin koji menjaju status ili dodeljuju službu ne dobijaju obaveštenje", async () => {
  const id = await novaPrijava();
  const sluzbenikId = idKorisnika("sluzbenik");
  const adminId = idKorisnika("admin");
  const sluzbenikPre = brojObavestenja(sluzbenikId);
  const adminPre = brojObavestenja(adminId);

  await promeniStatus(id, { status: "PRIHVACENA" });
  await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id }, admin);
  await promeniStatus(id, { status: "U_OBRADI" }, admin);

  assert.equal(brojObavestenja(sluzbenikId), sluzbenikPre);
  assert.equal(brojObavestenja(adminId), adminPre);
  assert.ok(obavestenjaZaPrijavu(id).every((o) => o.korisnik_id === idKorisnika("vesna")));
});

test("EN-05: korisnik ne dobija obaveštenje o promeni koju je sam napravio (građanin kasnije postao službenik)", async () => {
  const token = await noviGradjanin("jovan", "Jovan", "Jovanović");
  const jovanId = idKorisnika("jovan");
  const id = await novaPrijava("Prijava budućeg službenika", token);

  // Admin menja ulogu – nalog sada može da menja status sopstvene prijave
  const r = await posalji("PATCH", `/admin/korisnici/${jovanId}`, { uloga: "SLUZBENIK" }, admin);
  assert.equal(r.status, 200);

  assert.equal((await promeniStatus(id, { status: "PRIHVACENA" }, token)).status, 200);
  assert.equal((await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id }, token)).status, 200);
  assert.deepEqual(obavestenjaZaPrijavu(id), []);

  // Kad status promeni neko drugi, obaveštenje stiže
  await promeniStatus(id, { status: "U_OBRADI" });
  assert.equal(obavestenjaZaPrijavu(id).length, 1);
  assert.equal(obavestenjaZaPrijavu(id)[0].korisnik_id, jovanId);
});
