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

// ---------------------------- US-06 ----------------------------

// Svaki test dobija novog građanina, da brojevi ne zavise od drugih testova
let brojacGradjana = 0;
async function sveziGradjanin() {
  brojacGradjana += 1;
  const korisnickoIme = `gradjanin${brojacGradjana}`;
  const token = await noviGradjanin(korisnickoIme, "Petar", `Petrović ${brojacGradjana}`);
  return { token, id: idKorisnika(korisnickoIme) };
}

const listaObavestenja = (token, upit = "") => posalji("GET", `/obavestenja${upit}`, null, token);
const brojNeprocitanih = async (token) => (await posalji("GET", "/obavestenja/broj", null, token)).telo.neprocitana;
const oznaciProcitano = (id, token) => posalji("PATCH", `/obavestenja/${id}/procitano`, null, token);
const oznaciSva = (token) => posalji("PATCH", "/obavestenja/procitana", null, token);

test("US-06: kada se status promeni, podnosilac u listi vidi obaveštenje sa prijavom i novim statusom", async () => {
  const g = await sveziGradjanin();
  const id = await novaPrijava("Oboreno stablo", g.token);

  await promeniStatus(id, { status: "PRIHVACENA" });

  const r = await listaObavestenja(g.token);
  assert.equal(r.status, 200);
  assert.equal(r.telo.length, 1);
  const [o] = r.telo;
  assert.deepEqual(o, {
    id: o.id,
    tip: "PROMENA_STATUSA",
    poruka: "Vaša prijava „Oboreno stablo” je prihvaćena.",
    stariStatus: "NA_CEKANJU",
    noviStatus: "PRIHVACENA",
    procitano: false,
    kreirano: o.kreirano,
    prijava: { id, naslov: "Oboreno stablo" },
  });
  assert.ok(Number.isInteger(o.id));
  assert.match(o.kreirano, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

test("US-06: u listi se vide i odbijanje sa razlogom i dodela službe", async () => {
  const g = await sveziGradjanin();
  const id = await novaPrijava("Divlja deponija", g.token);

  await dodeliSluzbu(id, { sluzbaId: sluzbe[2].id });
  await promeniStatus(id, { status: "ODBIJENA", razlog: "Zemljište je u privatnom vlasništvu." });

  const r = await listaObavestenja(g.token);
  assert.deepEqual(
    r.telo.map((o) => [o.tip, o.stariStatus, o.noviStatus, o.poruka]),
    [
      [
        "PROMENA_STATUSA",
        "NA_CEKANJU",
        "ODBIJENA",
        "Vaša prijava „Divlja deponija” je odbijena. Razlog: Zemljište je u privatnom vlasništvu.",
      ],
      ["DODELA_SLUZBE", null, null, `Vaša prijava „Divlja deponija” je dodeljena službi ${sluzbe[2].naziv}.`],
    ]
  );
});

test("US-06: lista je poređana od najnovijeg i ima najviše 50 obaveštenja", async () => {
  const g = await sveziGradjanin();
  const id = await novaPrijava("Mnogo promena", g.token);
  const dodaj = db.prepare(
    `INSERT INTO obavestenje (korisnik_id, prijava_id, tip, stari_status, novi_status, poruka, kreirano)
     VALUES (?, ?, 'PROMENA_STATUSA', 'NA_CEKANJU', 'PRIHVACENA', ?, datetime('2026-01-01 10:00:00', ?))`
  );
  // 55 obaveštenja: po jedno svakog dana, upisana tako da redosled upisa NIJE redosled vremena,
  // plus jedno sa istim vremenom kao najnovije (tada prvo ide ono sa većim id)
  for (let i = 0; i < 54; i++) {
    const dan = (i * 7) % 54; // 0, 7, 14, … – svaki dan od 0 do 53 tačno jednom
    dodaj.run(g.id, id, `dan ${dan}`, `+${dan} days`);
  }
  dodaj.run(g.id, id, "isto vreme, upisano posle", "+53 days");

  const r = await listaObavestenja(g.token);
  assert.equal(r.status, 200);
  assert.equal(r.telo.length, 50);

  const vremena = r.telo.map((o) => o.kreirano);
  assert.deepEqual(vremena, [...vremena].sort().reverse(), "najnovija prva");
  assert.equal(r.telo[0].poruka, "isto vreme, upisano posle", "kod istog vremena prvo ide novije upisano");
  assert.equal(r.telo[0].kreirano, r.telo[1].kreirano);
  assert.ok(r.telo[0].id > r.telo[1].id);
});

test("US-06: korisnik vidi samo svoja obaveštenja", async () => {
  const ana = await sveziGradjanin();
  const pera = await sveziGradjanin();
  const anina = await novaPrijava("Anina prijava", ana.token);
  const perina = await novaPrijava("Perina prijava", pera.token);

  await promeniStatus(anina, { status: "PRIHVACENA" });
  await promeniStatus(perina, { status: "U_OBRADI" });
  await promeniStatus(perina, { status: "RESENA" });

  const zaAnu = await listaObavestenja(ana.token);
  assert.deepEqual(zaAnu.telo.map((o) => o.prijava.id), [anina]);
  const zaPeru = await listaObavestenja(pera.token);
  assert.deepEqual(zaPeru.telo.map((o) => o.prijava.id), [perina, perina]);
  assert.equal(await brojNeprocitanih(ana.token), 1);
  assert.equal(await brojNeprocitanih(pera.token), 2);

  // Službenik koji je menjao statuse nema ta obaveštenja
  const zaSluzbenika = await listaObavestenja(sluzbenik);
  assert.equal(zaSluzbenika.status, 200);
  assert.ok(zaSluzbenika.telo.every((o) => o.prijava.id !== anina && o.prijava.id !== perina));
});

test("US-06: filter ?neprocitana=1 vraća samo nepročitana, a nepoznata vrednost se odbija (400)", async () => {
  const g = await sveziGradjanin();
  const id = await novaPrijava("Prijava za filter", g.token);
  await promeniStatus(id, { status: "PRIHVACENA" });
  await promeniStatus(id, { status: "U_OBRADI" });
  await promeniStatus(id, { status: "RESENA" });

  const sva = (await listaObavestenja(g.token)).telo;
  await oznaciProcitano(sva[1].id, g.token);

  const neprocitana = await listaObavestenja(g.token, "?neprocitana=1");
  assert.equal(neprocitana.status, 200);
  assert.deepEqual(neprocitana.telo.map((o) => o.id), [sva[0].id, sva[2].id]);
  assert.ok(neprocitana.telo.every((o) => o.procitano === false));

  for (const upit of ["?neprocitana=0", "?neprocitana=", ""]) {
    const r = await listaObavestenja(g.token, upit);
    assert.equal(r.telo.length, 3, upit);
  }

  for (const upit of ["?neprocitana=da", "?neprocitana=2", "?neprocitana=true"]) {
    const r = await listaObavestenja(g.token, upit);
    assert.equal(r.status, 400, upit);
    assert.ok(r.telo.greska);
  }
});

test("US-06: brojač nepročitanih prati nova obaveštenja i čitanje", async () => {
  const g = await sveziGradjanin();
  assert.deepEqual((await posalji("GET", "/obavestenja/broj", null, g.token)).telo, { neprocitana: 0 });

  const id = await novaPrijava("Prijava za brojač", g.token);
  await promeniStatus(id, { status: "PRIHVACENA" });
  await dodeliSluzbu(id, { sluzbaId: sluzbe[0].id });
  assert.equal(await brojNeprocitanih(g.token), 2);

  const [najnovije] = (await listaObavestenja(g.token)).telo;
  await oznaciProcitano(najnovije.id, g.token);
  assert.equal(await brojNeprocitanih(g.token), 1);
});

test("US-06: označavanje jednog obaveštenja kao pročitanog vraća obaveštenje (200)", async () => {
  const g = await sveziGradjanin();
  const id = await novaPrijava("Prijava za čitanje", g.token);
  await promeniStatus(id, { status: "PRIHVACENA" });
  await promeniStatus(id, { status: "U_OBRADI" });
  const [novije, starije] = (await listaObavestenja(g.token)).telo;

  const r = await oznaciProcitano(starije.id, g.token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.telo, { ...starije, procitano: true });

  // Ostala obaveštenja se ne diraju
  const posle = (await listaObavestenja(g.token)).telo;
  assert.deepEqual(posle.map((o) => [o.id, o.procitano]), [[novije.id, false], [starije.id, true]]);

  // Ponovno označavanje nije greška
  const ponovo = await oznaciProcitano(starije.id, g.token);
  assert.equal(ponovo.status, 200);
  assert.equal(ponovo.telo.procitano, true);
});

test("US-06: tuđe ili nepostojeće obaveštenje → 404, neispravan broj → 400, i ništa se ne menja", async () => {
  const ana = await sveziGradjanin();
  const pera = await sveziGradjanin();
  const id = await novaPrijava("Anina tajna prijava", ana.token);
  await promeniStatus(id, { status: "PRIHVACENA" });
  const [anino] = (await listaObavestenja(ana.token)).telo;

  const tudje = await oznaciProcitano(anino.id, pera.token);
  assert.equal(tudje.status, 404);
  assert.equal(tudje.telo.greska, "Obaveštenje ne postoji");

  const nepostojece = await oznaciProcitano(999999, pera.token);
  assert.equal(nepostojece.status, 404);
  assert.deepEqual(nepostojece.telo, tudje.telo, "tuđe i nepostojeće daju isti odgovor");

  // Ni službenik ni admin ne mogu da označe tuđe obaveštenje
  for (const token of [sluzbenik, admin]) {
    assert.equal((await oznaciProcitano(anino.id, token)).status, 404);
  }

  for (const neispravan of ["abc", "1.5", "-1"]) {
    const r = await oznaciProcitano(neispravan, ana.token);
    assert.equal(r.status, 400, neispravan);
    assert.ok(r.telo.greska);
  }

  assert.equal(db.prepare("SELECT procitano FROM obavestenje WHERE id = ?").get(anino.id).procitano, 0);
  assert.equal(await brojNeprocitanih(ana.token), 1);
});

test("US-06: označavanje svih kao pročitanih menja samo moja obaveštenja i vraća koliko ih je označeno", async () => {
  const ana = await sveziGradjanin();
  const pera = await sveziGradjanin();
  const anina = await novaPrijava("Anina prijava", ana.token);
  const perina = await novaPrijava("Perina prijava", pera.token);
  await promeniStatus(anina, { status: "PRIHVACENA" });
  await promeniStatus(anina, { status: "U_OBRADI" });
  await dodeliSluzbu(anina, { sluzbaId: sluzbe[0].id });
  await promeniStatus(perina, { status: "PRIHVACENA" });

  // Jedno je već pročitano – ne broji se ponovo
  const [prvo] = (await listaObavestenja(ana.token)).telo;
  await oznaciProcitano(prvo.id, ana.token);

  const r = await oznaciSva(ana.token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.telo, { oznaceno: 2 });
  assert.equal(await brojNeprocitanih(ana.token), 0);
  assert.ok((await listaObavestenja(ana.token)).telo.every((o) => o.procitano === true));
  assert.deepEqual((await listaObavestenja(ana.token, "?neprocitana=1")).telo, []);

  // Perino obaveštenje je i dalje nepročitano
  assert.equal(await brojNeprocitanih(pera.token), 1);

  // Drugi put nema šta da se označi
  assert.deepEqual((await oznaciSva(ana.token)).telo, { oznaceno: 0 });
});

test("US-06: obaveštenja traže prijavljenog korisnika (401)", async () => {
  const zahtevi = [
    ["GET", "/obavestenja"],
    ["GET", "/obavestenja?neprocitana=1"],
    ["GET", "/obavestenja/broj"],
    ["PATCH", "/obavestenja/procitana"],
    ["PATCH", "/obavestenja/1/procitano"],
  ];
  for (const [metoda, ruta] of zahtevi) {
    const r = await posalji(metoda, ruta);
    assert.equal(r.status, 401, `${metoda} ${ruta}`);
    assert.ok(r.telo.greska);

    const losToken = await posalji(metoda, ruta, null, "nije-pravi-token");
    assert.equal(losToken.status, 401, `${metoda} ${ruta} sa neispravnim tokenom`);
  }
});

test("US-06: obaveštenja su dostupna svim ulogama", async () => {
  for (const token of [vesna, sluzbenik, admin]) {
    assert.equal((await listaObavestenja(token)).status, 200);
    assert.equal((await posalji("GET", "/obavestenja/broj", null, token)).status, 200);
    assert.equal((await oznaciSva(token)).status, 200);
  }
});
