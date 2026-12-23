// Testovi za US-10 Upravljanje korisnicima i US-17 Upravljanje kategorijama problema.
// Po jedan test za svaki kriterijum prihvatanja i za svako pravilo iz zadatka.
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

let admin;
let sluzbenik;
let gradjanin;

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  admin = await prijaviSe("admin", "admin123");
  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  gradjanin = await prijaviSe("gradjanin", "gradjanin123");
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(privremeniFolder, { recursive: true, force: true });
});

// Odgovor 204 nema telo, pa se JSON čita samo kad ga ima
async function posalji(metoda, ruta, telo, token) {
  const odgovor = await fetch(url + ruta, {
    method: metoda,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: telo ? JSON.stringify(telo) : undefined,
  });
  const tekst = await odgovor.text();
  return { status: odgovor.status, telo: tekst ? JSON.parse(tekst) : null, tekst };
}

async function prijaviSe(korisnickoIme, lozinka) {
  const r = await posalji("POST", "/auth/prijava", { korisnickoIme, lozinka });
  return r.telo.token;
}

let brojac = 0;
// Telo za novi nalog sa jedinstvenim korisničkim imenom i e-mailom
function noviNalog(dodatno = {}) {
  brojac += 1;
  return {
    ime: "Test",
    prezime: "Korisnik",
    korisnickoIme: `korisnik${brojac}`,
    email: `korisnik${brojac}@primer.rs`,
    lozinka: "lozinka123",
    uloga: "GRADJANIN",
    ...dodatno,
  };
}

const napraviNalog = (dodatno, token = admin) => posalji("POST", "/admin/korisnici", noviNalog(dodatno), token);
const izmeniNalog = (id, telo, token = admin) => posalji("PATCH", `/admin/korisnici/${id}`, telo, token);

const idKorisnika = (korisnickoIme) =>
  db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = ?").get(korisnickoIme).id;

const korisnikIzBaze = (id) => ({ ...db.prepare("SELECT * FROM korisnik WHERE id = ?").get(id) });

const POLJA_KORISNIKA = ["id", "ime", "prezime", "korisnickoIme", "email", "uloga", "aktivan", "kreiran", "brojPrijava"];

// Nijedan odgovor ne sme da sadrži lozinku ni njen hash
function bezLozinke(r) {
  assert.doesNotMatch(r.tekst, /lozinka|\$2[aby]\$/i, "odgovor ne sme da sadrži lozinku ni lozinka_hash");
}

// ---------------------------- US-10 ----------------------------

test("US-10: neprijavljen korisnik dobija 401, a građanin i službenik 403 na svim rutama za naloge", async () => {
  const id = idKorisnika("gradjanin");
  const rute = [
    ["GET", "/admin/korisnici", null],
    ["POST", "/admin/korisnici", noviNalog()],
    ["PATCH", `/admin/korisnici/${id}`, { ime: "Hakovano" }],
  ];
  for (const [metoda, ruta, telo] of rute) {
    assert.equal((await posalji(metoda, ruta, telo)).status, 401, `${metoda} ${ruta} bez tokena`);
    assert.equal((await posalji(metoda, ruta, telo, gradjanin)).status, 403, `${metoda} ${ruta} kao građanin`);
    assert.equal((await posalji(metoda, ruta, telo, sluzbenik)).status, 403, `${metoda} ${ruta} kao službenik`);
  }
  assert.equal(korisnikIzBaze(id).ime, "Ana", "zabranjen zahtev ne sme ništa da promeni");
});

test("US-10: zaštita od zaključavanja – jedini aktivan administrator ne može sebe da deaktivira ni da sebi oduzme ulogu", async () => {
  const adminId = idKorisnika("admin");
  const brojAdmina = db.prepare("SELECT COUNT(*) AS n FROM korisnik WHERE uloga = 'ADMIN' AND aktivan = 1").get().n;
  assert.equal(brojAdmina, 1, "na početku testa postoji samo jedan aktivan administrator");
  const pre = korisnikIzBaze(adminId);

  for (const telo of [{ aktivan: false }, { uloga: "SLUZBENIK" }, { uloga: "GRADJANIN", aktivan: false }]) {
    const r = await izmeniNalog(adminId, telo);
    assert.equal(r.status, 400, JSON.stringify(telo));
    assert.equal(r.telo.greska, "U sistemu mora ostati bar jedan aktivan administrator");
  }
  assert.deepEqual(korisnikIzBaze(adminId), pre);
  assert.equal((await posalji("GET", "/admin/korisnici", null, admin)).status, 200, "administrator i dalje ima pristup");
});

test("US-10: administrator ne može sebe da deaktivira ni sebi da oduzme ulogu ADMIN ni kad postoji drugi administrator", async () => {
  const drugi = await napraviNalog({ uloga: "ADMIN", korisnickoIme: "admin2", email: "admin2@primer.rs" });
  assert.equal(drugi.status, 201);
  const admin2 = await prijaviSe("admin2", "lozinka123");
  const adminId = idKorisnika("admin");

  const deaktivacija = await izmeniNalog(adminId, { aktivan: false });
  assert.equal(deaktivacija.status, 400);
  assert.equal(deaktivacija.telo.greska, "Ne možete deaktivirati sopstveni nalog");

  const oduzimanje = await izmeniNalog(adminId, { uloga: "SLUZBENIK" });
  assert.equal(oduzimanje.status, 400);
  assert.equal(oduzimanje.telo.greska, "Ne možete sebi oduzeti ulogu administratora");

  // Sopstveno ime i sopstvena uloga ADMIN se mogu poslati bez problema
  const svojeIme = await izmeniNalog(adminId, { ime: "Admin", uloga: "ADMIN", aktivan: true });
  assert.equal(svojeIme.status, 200);

  // Drugi administrator sme da deaktivira prvog – i dalje ostaje jedan aktivan administrator
  const r = await izmeniNalog(drugi.telo.id, { aktivan: false }, admin);
  assert.equal(r.status, 200);
  assert.equal(r.telo.aktivan, false);
  assert.equal((await posalji("GET", "/admin/korisnici", null, admin2)).status, 401, "deaktiviran admin gubi pristup");

  // Sada je seed admin opet jedini – ne sme da se deaktivira
  const opet = await izmeniNalog(adminId, { aktivan: false });
  assert.equal(opet.status, 400);
  assert.equal(opet.telo.greska, "U sistemu mora ostati bar jedan aktivan administrator");
});

test("US-10: administrator vidi listu korisničkih naloga, bez lozinke", async () => {
  // Građanin ima jednu prijavu – vidi se u brojPrijava
  const kategorijaId = db.prepare("SELECT id FROM kategorija WHERE aktivna = 1 ORDER BY id LIMIT 1").get().id;
  const prijava = await posalji(
    "POST", "/prijave", { naslov: "Rupa", opis: "Opis", kategorijaId, adresa: "Glavna 1" }, gradjanin
  );
  assert.equal(prijava.status, 201);

  const r = await posalji("GET", "/admin/korisnici", null, admin);
  assert.equal(r.status, 200);
  bezLozinke(r);

  for (const k of r.telo) {
    assert.deepEqual(Object.keys(k).sort(), [...POLJA_KORISNIKA].sort());
    assert.equal(typeof k.aktivan, "boolean");
  }
  const ana = r.telo.find((k) => k.korisnickoIme === "gradjanin");
  assert.deepEqual({ ...ana, kreiran: undefined }, {
    id: idKorisnika("gradjanin"), ime: "Ana", prezime: "Građanin", korisnickoIme: "gradjanin",
    email: "gradjanin@cityfix.test", uloga: "GRADJANIN", aktivan: true, kreiran: undefined, brojPrijava: 1,
  });
  assert.match(ana.kreiran, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  for (const uloga of ["ADMIN", "SLUZBENIK", "GRADJANIN"]) {
    assert.ok(r.telo.some((k) => k.uloga === uloga), `lista sadrži i ulogu ${uloga}`);
  }
});

test("US-10: lista je poređana po prezimenu (srpska abeceda), pa po imenu", async () => {
  for (const [ime, prezime] of [
    ["Zoran", "Đorđević"], ["Ana", "Čolić"], ["Bojan", "Cvijić"], ["Ana", "Ćirić"],
    ["Bojan", "Dragić"], ["ana", "Cvijić"], ["Vesna", "cvijić"],
  ]) {
    assert.equal((await napraviNalog({ ime, prezime, uloga: "GRADJANIN" })).status, 201);
  }
  const r = await posalji("GET", "/admin/korisnici?pretraga=i%C4%87", null, admin); // „ić”
  const redosled = r.telo.map((k) => `${k.prezime} ${k.ime}`);
  assert.deepEqual(
    redosled.filter((x) => /^(Cvijić|cvijić|Čolić|Ćirić|Dragić|Đorđević) /.test(x)),
    ["Cvijić ana", "Cvijić Bojan", "cvijić Vesna", "Čolić Ana", "Ćirić Ana", "Dragić Bojan", "Đorđević Zoran"]
  );
});

test("US-10: filteri po ulozi i aktivnosti", async () => {
  const sluzbenici = await posalji("GET", "/admin/korisnici?uloga=SLUZBENIK", null, admin);
  assert.equal(sluzbenici.status, 200);
  assert.ok(sluzbenici.telo.length > 0);
  assert.ok(sluzbenici.telo.every((k) => k.uloga === "SLUZBENIK"));

  const neaktivni = await posalji("GET", "/admin/korisnici?aktivan=0", null, admin);
  assert.ok(neaktivni.telo.length > 0, "admin2 je deaktiviran u ranijem testu");
  assert.ok(neaktivni.telo.every((k) => k.aktivan === false));

  const aktivniAdmini = await posalji("GET", "/admin/korisnici?uloga=ADMIN&aktivan=1", null, admin);
  assert.deepEqual(aktivniAdmini.telo.map((k) => k.korisnickoIme), ["admin"]);

  const sve = await posalji("GET", "/admin/korisnici", null, admin);
  const prazniFilteri = await posalji("GET", "/admin/korisnici?uloga=&aktivan=&pretraga=", null, admin);
  assert.deepEqual(prazniFilteri.telo, sve.telo, "prazni filteri znače „sve”");
  assert.equal(sve.telo.length, db.prepare("SELECT COUNT(*) AS n FROM korisnik").get().n);
});

test("US-10: nepoznata uloga ili neispravan filter aktivan → 400", async () => {
  for (const upit of ["uloga=SUPERADMIN", "uloga=admin", "aktivan=2", "aktivan=true", "aktivan=da"]) {
    const r = await posalji("GET", `/admin/korisnici?${upit}`, null, admin);
    assert.equal(r.status, 400, upit);
    assert.ok(r.telo.greska, upit);
  }
});

test("US-10: pretraga po imenu, prezimenu, korisničkom imenu i e-mailu, bez obzira na velika slova i č, ć, š, ž, đ", async () => {
  const sadrzi = (r, korisnickoIme) => r.telo.some((k) => k.korisnickoIme === korisnickoIme);
  const trazi = (tekst) => posalji("GET", `/admin/korisnici?pretraga=${encodeURIComponent(tekst)}`, null, admin);

  assert.ok(sadrzi(await trazi("ana"), "gradjanin"), "po imenu");
  assert.ok(sadrzi(await trazi("GRAĐANIN"), "gradjanin"), "po prezimenu, velika slova i đ");
  assert.ok(sadrzi(await trazi("građanin"), "gradjanin"));
  assert.ok(sadrzi(await trazi("SLUZB"), "sluzbenik"), "po korisničkom imenu");
  assert.ok(sadrzi(await trazi("@CITYFIX.test"), "admin"), "po e-mailu");

  const colic = await trazi("ČOLIĆ");
  assert.deepEqual(colic.telo.map((k) => k.prezime), ["Čolić"]);

  const nista = await trazi("nepostojeci-korisnik");
  assert.deepEqual(nista.telo, []);
});

test("US-10: administrator pravi nalog službenika koji odmah može da se prijavi", async () => {
  const r = await posalji("POST", "/admin/korisnici", {
    ime: "  Milan ", prezime: "Milić", korisnickoIme: "milan", email: "  MILAN@Primer.rs ",
    lozinka: "sluzbenik1", uloga: "SLUZBENIK",
  }, admin);
  assert.equal(r.status, 201);
  bezLozinke(r);
  assert.deepEqual(Object.keys(r.telo).sort(), [...POLJA_KORISNIKA].sort());
  assert.equal(r.telo.ime, "Milan");
  assert.equal(r.telo.email, "milan@primer.rs");
  assert.equal(r.telo.uloga, "SLUZBENIK");
  assert.equal(r.telo.aktivan, true);
  assert.equal(r.telo.brojPrijava, 0);

  const lista = await posalji("GET", "/admin/korisnici?pretraga=milan", null, admin);
  assert.deepEqual(lista.telo, [r.telo], "odgovor ima isti oblik kao element liste");

  assert.notEqual(korisnikIzBaze(r.telo.id).lozinka_hash, "sluzbenik1", "lozinka se čuva kao hash");
  const prijava = await posalji("POST", "/auth/prijava", { korisnickoIme: "milan", lozinka: "sluzbenik1" });
  assert.equal(prijava.status, 200);
  assert.equal(prijava.telo.korisnik.uloga, "SLUZBENIK");
});

test("US-10: novi nalog prolazi istu validaciju kao registracija (iste poruke), a uloga je obavezna", async () => {
  const prazno = await posalji("POST", "/admin/korisnici", {}, admin);
  assert.equal(prazno.status, 400);
  assert.deepEqual(
    Object.keys(prazno.telo.polja).sort(),
    ["email", "ime", "korisnickoIme", "lozinka", "prezime", "uloga"]
  );
  assert.equal(prazno.telo.polja.uloga, "Uloga je obavezna");

  const losaTela = [
    { ime: "a".repeat(51), prezime: "b".repeat(51) },
    { korisnickoIme: "čeda" },
    { korisnickoIme: "pera peric" },
    { korisnickoIme: "ab" },
    { email: "nije-email" },
    { email: "e".repeat(245) + "@primer.rs" },
    { lozinka: "kratka" },
    { lozinka: " ".repeat(8) },
    { lozinka: "l".repeat(65) },
  ];
  for (const izmena of losaTela) {
    const telo = { ...noviNalog(), ...izmena };
    const kaoAdmin = await posalji("POST", "/admin/korisnici", telo, admin);
    const registracija = await posalji("POST", "/auth/registracija", telo);
    assert.equal(kaoAdmin.status, 400, JSON.stringify(izmena));
    assert.equal(registracija.status, 400, JSON.stringify(izmena));
    assert.deepEqual(kaoAdmin.telo, registracija.telo, `iste poruke: ${JSON.stringify(izmena)}`);
  }

  for (const uloga of ["SUPERADMIN", "admin", 1]) {
    const r = await posalji("POST", "/admin/korisnici", noviNalog({ uloga }), admin);
    assert.equal(r.status, 400, String(uloga));
    assert.ok(r.telo.polja.uloga);
  }

  // Najduže dozvoljene vrednosti prolaze
  const granice = await napraviNalog({
    ime: "a".repeat(50), prezime: "b".repeat(50), lozinka: "l".repeat(64), uloga: "ADMIN", aktivan: false,
  });
  assert.equal(granice.status, 201);
  assert.equal(granice.telo.aktivan, true, "nov nalog je uvek aktivan");
  // Vraćamo na jednog aktivnog admina zbog ostalih testova
  assert.equal((await izmeniNalog(granice.telo.id, { aktivan: false })).status, 200);
});

test("US-10: zauzeto korisničko ime ili e-mail pri pravljenju naloga → 409 sa polja", async () => {
  const ime = await napraviNalog({ korisnickoIme: "gradjanin" });
  assert.equal(ime.status, 409);
  assert.equal(ime.telo.polja.korisnickoIme, "Korisničko ime je zauzeto");

  const email = await napraviNalog({ email: "GRADJANIN@cityfix.test" });
  assert.equal(email.status, 409);
  assert.equal(email.telo.polja.email, "Nalog sa ovom e-mail adresom već postoji");
});

test("US-10: administrator menja podatke i ulogu naloga – menja se samo ono što je poslato", async () => {
  const novi = await napraviNalog({ ime: "Jovan", prezime: "Jović" });
  const id = novi.telo.id;
  const pre = korisnikIzBaze(id);
  const stariToken = await prijaviSe(pre.korisnicko_ime, "lozinka123");
  assert.equal((await posalji("GET", "/prijave", null, stariToken)).status, 403, "građanin ne vidi pristigle prijave");

  const r = await izmeniNalog(id, { prezime: "  Jovanović ", email: " JOVAN@primer.rs" });
  assert.equal(r.status, 200);
  bezLozinke(r);
  assert.equal(r.telo.ime, "Jovan", "ime nije poslato, pa se ne menja");
  assert.equal(r.telo.prezime, "Jovanović");
  assert.equal(r.telo.email, "jovan@primer.rs");
  assert.equal(r.telo.uloga, "GRADJANIN");

  const posle = korisnikIzBaze(id);
  assert.equal(posle.korisnicko_ime, pre.korisnicko_ime);
  assert.equal(posle.lozinka_hash, pre.lozinka_hash);
  assert.equal(posle.kreiran, pre.kreiran);

  const uloga = await izmeniNalog(id, { uloga: "SLUZBENIK" });
  assert.equal(uloga.status, 200);
  assert.equal(uloga.telo.uloga, "SLUZBENIK");
  assert.equal(uloga.telo.prezime, "Jovanović");

  const lista = await posalji("GET", `/admin/korisnici?pretraga=jovan%40primer.rs`, null, admin);
  assert.deepEqual(lista.telo, [uloga.telo], "odgovor ima isti oblik kao element liste");

  // Nova uloga važi odmah, i sa tokenom dobijenim pre promene
  assert.equal((await posalji("GET", "/prijave", null, stariToken)).status, 200);
});

test("US-10: izmena prolazi ista pravila kao registracija; korisničko ime i lozinka se ne menjaju (400)", async () => {
  const id = (await napraviNalog()).telo.id;
  const pre = korisnikIzBaze(id);

  const slucajevi = [
    [{ ime: "" }, "ime", "Ime je obavezno"],
    [{ ime: "   " }, "ime", "Ime je obavezno"],
    [{ prezime: null }, "prezime", "Prezime je obavezno"],
    [{ ime: "a".repeat(51) }, "ime", "Ime može imati najviše 50 znakova"],
    [{ email: "nije-email" }, "email", "E-mail adresa nije ispravna"],
    [{ uloga: "SUPERADMIN" }, "uloga", undefined],
    [{ aktivan: "da" }, "aktivan", undefined],
    [{ korisnickoIme: "novo.ime" }, "korisnickoIme", "Korisničko ime se ne može menjati"],
    [{ lozinka: "novalozinka1" }, "lozinka", "Lozinka se ne može menjati na ovom mestu"],
    [{ ime: "Dozvoljeno", lozinka: "novalozinka1" }, "lozinka", undefined],
  ];
  for (const [telo, polje, poruka] of slucajevi) {
    const r = await izmeniNalog(id, telo);
    assert.equal(r.status, 400, JSON.stringify(telo));
    assert.equal(r.telo.greska, "Proverite unete podatke");
    assert.ok(r.telo.polja[polje], JSON.stringify(telo));
    if (poruka) assert.equal(r.telo.polja[polje], poruka);
  }

  const prazno = await izmeniNalog(id, {});
  assert.equal(prazno.status, 400);
  assert.equal(prazno.telo.greska, "Nema podataka za izmenu");

  assert.deepEqual(korisnikIzBaze(id), pre, "neuspela izmena ne sme ništa da promeni");
});

test("US-10: e-mail mora ostati jedinstven (409), a sopstveni e-mail se sme ponovo poslati", async () => {
  const nalog = (await napraviNalog()).telo;

  const zauzet = await izmeniNalog(nalog.id, { email: "Sluzbenik@cityfix.test" });
  assert.equal(zauzet.status, 409);
  assert.equal(zauzet.telo.polja.email, "Nalog sa ovom e-mail adresom već postoji");
  assert.equal(korisnikIzBaze(nalog.id).email, nalog.email);

  const svoj = await izmeniNalog(nalog.id, { email: nalog.email.toUpperCase() });
  assert.equal(svoj.status, 200);
  assert.equal(svoj.telo.email, nalog.email);
});

test("US-10: neispravan broj korisnika → 400, nepostojeći korisnik → 404", async () => {
  for (const id of ["abc", "1.5", "-1"]) {
    const r = await izmeniNalog(id, { ime: "X" });
    assert.equal(r.status, 400, id);
    assert.equal(r.telo.greska, "Neispravan broj korisnika");
  }
  const r = await izmeniNalog(999999, { ime: "X" });
  assert.equal(r.status, 404);
  assert.equal(r.telo.greska, "Korisnik ne postoji");
});

test("US-10: deaktiviran nalog odmah gubi pristup i sa starim tokenom, a posle aktiviranja ga vraća", async () => {
  const nalog = (await napraviNalog({ korisnickoIme: "privremeni", email: "privremeni@primer.rs" })).telo;
  const stariToken = await prijaviSe("privremeni", "lozinka123");
  assert.equal((await posalji("GET", "/prijave/moje", null, stariToken)).status, 200);

  const r = await izmeniNalog(nalog.id, { aktivan: false });
  assert.equal(r.status, 200);
  assert.equal(r.telo.aktivan, false);
  assert.equal(korisnikIzBaze(nalog.id).aktivan, 0);

  assert.equal((await posalji("GET", "/auth/ja", null, stariToken)).status, 401);
  assert.equal((await posalji("GET", "/prijave/moje", null, stariToken)).status, 401);
  const prijava = await posalji("POST", "/auth/prijava", { korisnickoIme: "privremeni", lozinka: "lozinka123" });
  assert.equal(prijava.status, 403);

  const aktiviran = await izmeniNalog(nalog.id, { aktivan: 1 });
  assert.equal(aktiviran.status, 200);
  assert.equal(aktiviran.telo.aktivan, true);
  assert.equal((await posalji("GET", "/auth/ja", null, stariToken)).status, 200);
});

// ---------------------------- US-17 ----------------------------

const kategorijaIzBaze = (id) => db.prepare("SELECT * FROM kategorija WHERE id = ?").get(id);
const javneKategorije = async () => (await posalji("GET", "/kategorije")).telo;
const novaKategorija = (naziv) => posalji("POST", "/admin/kategorije", { naziv }, admin);
const izmeniKategoriju = (id, telo) => posalji("PATCH", `/admin/kategorije/${id}`, telo, admin);
const prijaviProblem = (kategorijaId) =>
  posalji("POST", "/prijave", { naslov: "Problem", opis: "Opis problema", kategorijaId, adresa: "Glavna 1" }, gradjanin);

test("US-17: neprijavljen korisnik dobija 401, a građanin i službenik 403 na svim rutama za kategorije", async () => {
  const id = db.prepare("SELECT id FROM kategorija ORDER BY id LIMIT 1").get().id;
  const pre = kategorijaIzBaze(id);
  const rute = [
    ["GET", "/admin/kategorije", null],
    ["POST", "/admin/kategorije", { naziv: "Zabranjena" }],
    ["PATCH", `/admin/kategorije/${id}`, { naziv: "Zabranjena" }],
    ["DELETE", `/admin/kategorije/${id}`, null],
  ];
  for (const [metoda, ruta, telo] of rute) {
    assert.equal((await posalji(metoda, ruta, telo)).status, 401, `${metoda} ${ruta} bez tokena`);
    assert.equal((await posalji(metoda, ruta, telo, gradjanin)).status, 403, `${metoda} ${ruta} kao građanin`);
    assert.equal((await posalji(metoda, ruta, telo, sluzbenik)).status, 403, `${metoda} ${ruta} kao službenik`);
  }
  assert.deepEqual(kategorijaIzBaze(id), pre);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM kategorija WHERE naziv = 'Zabranjena'").get().n, 0);
});

test("US-17: administrator vidi sve kategorije, i neaktivne, sa brojem prijava, po nazivu", async () => {
  const neaktivna = await novaKategorija("Ćoškovi bez osvetljenja");
  await izmeniKategoriju(neaktivna.telo.id, { aktivna: false });

  const r = await posalji("GET", "/admin/kategorije", null, admin);
  assert.equal(r.status, 200);
  for (const k of r.telo) {
    assert.deepEqual(Object.keys(k).sort(), ["aktivna", "brojPrijava", "id", "naziv"]);
    assert.equal(typeof k.aktivna, "boolean");
  }
  assert.equal(r.telo.length, db.prepare("SELECT COUNT(*) AS n FROM kategorija").get().n);
  assert.ok(r.telo.some((k) => k.id === neaktivna.telo.id && k.aktivna === false));

  const nazivi = r.telo.map((k) => k.naziv);
  assert.deepEqual(nazivi, [...nazivi].sort(new Intl.Collator("sr-Latn").compare));
  assert.ok(nazivi.indexOf("Ćoškovi bez osvetljenja") < nazivi.indexOf("Divlje deponije"), "Ć je pre D");

  // Broj prijava odgovara bazi
  for (const k of r.telo) {
    const n = db.prepare("SELECT COUNT(*) AS n FROM prijava WHERE kategorija_id = ?").get(k.id).n;
    assert.equal(k.brojPrijava, n, k.naziv);
  }
  assert.ok(r.telo.some((k) => k.brojPrijava > 0), "bar jedna kategorija ima prijavu iz US-10 testa");
});

test("US-17: nova kategorija je odmah dostupna kao izbor prilikom prijavljivanja problema", async () => {
  const r = await novaKategorija("  Oštećeni hidranti  ");
  assert.equal(r.status, 201);
  assert.deepEqual({ ...r.telo, id: undefined }, { id: undefined, naziv: "Oštećeni hidranti", aktivna: true, brojPrijava: 0 });

  assert.ok((await javneKategorije()).some((k) => k.id === r.telo.id && k.naziv === "Oštećeni hidranti"));

  const prijava = await prijaviProblem(r.telo.id);
  assert.equal(prijava.status, 201);

  const lista = await posalji("GET", "/admin/kategorije", null, admin);
  assert.equal(lista.telo.find((k) => k.id === r.telo.id).brojPrijava, 1);
});

test("US-17: naziv je obavezan i mora imati 2–60 znakova posle trim-a", async () => {
  for (const naziv of [undefined, null, "", "    ", "a", "  a  ", "x".repeat(61)]) {
    const r = await novaKategorija(naziv);
    assert.equal(r.status, 400, JSON.stringify(naziv));
    assert.equal(r.telo.greska, "Proverite unete podatke");
    assert.ok(r.telo.polja.naziv, JSON.stringify(naziv));
  }
  assert.equal((await novaKategorija(" ab ")).status, 201);
  assert.equal((await novaKategorija("y".repeat(60))).status, 201);
});

test("US-17: naziv mora biti jedinstven bez obzira na velika i mala slova (409)", async () => {
  for (const naziv of ["Divlje deponije", "DIVLJE DEPONIJE", "  divlje deponije ", "oštećeni PUTEVI I TROTOARI", "OŠTEĆENI putevi i trotoari"]) {
    const r = await novaKategorija(naziv);
    assert.equal(r.status, 409, naziv);
    assert.equal(r.telo.polja.naziv, "Kategorija sa ovim nazivom već postoji");
  }
});

test("US-17: administrator menja naziv postojeće kategorije, a novi naziv se vidi svuda", async () => {
  const kategorija = (await novaKategorija("Zapušene šahte")).telo;
  const prijava = await prijaviProblem(kategorija.id);

  const r = await izmeniKategoriju(kategorija.id, { naziv: "  Zapušeni slivnici " });
  assert.equal(r.status, 200);
  assert.deepEqual(r.telo, { id: kategorija.id, naziv: "Zapušeni slivnici", aktivna: true, brojPrijava: 1 });

  assert.ok((await javneKategorije()).some((k) => k.naziv === "Zapušeni slivnici"));
  const detalji = await posalji("GET", `/prijave/${prijava.telo.id}`, null, gradjanin);
  assert.equal(detalji.telo.kategorija.naziv, "Zapušeni slivnici", "postojeća prijava prikazuje novi naziv");

  // Isti naziv sa drugačijim velikim slovima za istu kategoriju je dozvoljen
  const velikaSlova = await izmeniKategoriju(kategorija.id, { naziv: "ZAPUŠENI SLIVNICI" });
  assert.equal(velikaSlova.status, 200);
  assert.equal(velikaSlova.telo.naziv, "ZAPUŠENI SLIVNICI");

  // Naziv druge kategorije nije dozvoljen
  const zauzet = await izmeniKategoriju(kategorija.id, { naziv: "divlje deponije" });
  assert.equal(zauzet.status, 409);
  assert.equal(zauzet.telo.polja.naziv, "Kategorija sa ovim nazivom već postoji");

  for (const naziv of ["", " a ", "x".repeat(61), null]) {
    const los = await izmeniKategoriju(kategorija.id, { naziv });
    assert.equal(los.status, 400, JSON.stringify(naziv));
    assert.ok(los.telo.polja.naziv);
  }
  assert.equal(kategorijaIzBaze(kategorija.id).naziv, "ZAPUŠENI SLIVNICI");
});

test("US-17: deaktivirana kategorija se više ne nudi i ne može se izabrati, a ponovo aktivirana može", async () => {
  const kategorija = (await novaKategorija("Polomljene klupe")).telo;
  assert.equal((await prijaviProblem(kategorija.id)).status, 201);

  const r = await izmeniKategoriju(kategorija.id, { aktivna: false });
  assert.equal(r.status, 200);
  assert.equal(r.telo.aktivna, false);
  assert.equal(r.telo.naziv, "Polomljene klupe", "naziv se ne menja kad nije poslat");

  assert.ok(!(await javneKategorije()).some((k) => k.id === kategorija.id), "javna lista nudi samo aktivne");
  const odbijena = await prijaviProblem(kategorija.id);
  assert.equal(odbijena.status, 400);
  assert.equal(odbijena.telo.polja.kategorijaId, "Izabrana kategorija ne postoji");

  const adminLista = await posalji("GET", "/admin/kategorije", null, admin);
  assert.ok(adminLista.telo.some((k) => k.id === kategorija.id && k.aktivna === false));

  const aktivirana = await izmeniKategoriju(kategorija.id, { aktivna: true });
  assert.equal(aktivirana.telo.aktivna, true);
  assert.equal((await prijaviProblem(kategorija.id)).status, 201);
});

test("US-17: izmena kategorije – neispravan broj 400, nepostojeća 404, prazno telo i neispravno aktivna 400", async () => {
  for (const id of ["abc", "-1", "1.5"]) {
    const r = await izmeniKategoriju(id, { naziv: "Bilo šta" });
    assert.equal(r.status, 400, id);
    assert.equal(r.telo.greska, "Neispravan broj kategorije");
  }
  const nepostojeca = await izmeniKategoriju(999999, { naziv: "Bilo šta" });
  assert.equal(nepostojeca.status, 404);
  assert.equal(nepostojeca.telo.greska, "Kategorija ne postoji");

  const id = db.prepare("SELECT id FROM kategorija ORDER BY id LIMIT 1").get().id;
  const pre = kategorijaIzBaze(id);
  const prazno = await izmeniKategoriju(id, {});
  assert.equal(prazno.status, 400);
  assert.equal(prazno.telo.greska, "Nema podataka za izmenu");
  for (const aktivna of ["ne", "false", 2, null]) {
    const r = await izmeniKategoriju(id, { aktivna });
    assert.equal(r.status, 400, JSON.stringify(aktivna));
    assert.ok(r.telo.polja.aktivna);
  }
  assert.deepEqual(kategorijaIzBaze(id), pre);
});

test("US-17: nekorišćena kategorija se briše (204)", async () => {
  const kategorija = (await novaKategorija("Privremena kategorija")).telo;

  const r = await posalji("DELETE", `/admin/kategorije/${kategorija.id}`, null, admin);
  assert.equal(r.status, 204);
  assert.equal(r.tekst, "", "204 nema telo");
  assert.equal(kategorijaIzBaze(kategorija.id), undefined);
  assert.ok(!(await javneKategorije()).some((k) => k.id === kategorija.id));

  const opet = await posalji("DELETE", `/admin/kategorije/${kategorija.id}`, null, admin);
  assert.equal(opet.status, 404);
  assert.equal(opet.telo.greska, "Kategorija ne postoji");

  const los = await posalji("DELETE", "/admin/kategorije/abc", null, admin);
  assert.equal(los.status, 400);
  assert.equal(los.telo.greska, "Neispravan broj kategorije");
});

test("US-17: kategorija koja se koristi u prijavama ne može se obrisati (409) – predlaže se deaktivacija", async () => {
  const kategorija = (await novaKategorija("Korišćena kategorija")).telo;
  const prijava = await prijaviProblem(kategorija.id);
  assert.equal(prijava.status, 201);

  const r = await posalji("DELETE", `/admin/kategorije/${kategorija.id}`, null, admin);
  assert.equal(r.status, 409);
  assert.match(r.telo.greska, /deaktivirajte/);
  assert.deepEqual({ ...kategorijaIzBaze(kategorija.id) }, { id: kategorija.id, naziv: "Korišćena kategorija", aktivna: 1 });
  assert.equal((await posalji("GET", `/prijave/${prijava.telo.id}`, null, gradjanin)).status, 200);

  // I deaktivirana kategorija sa prijavama ostaje zaštićena od brisanja
  await izmeniKategoriju(kategorija.id, { aktivna: false });
  const deaktivirana = await posalji("DELETE", `/admin/kategorije/${kategorija.id}`, null, admin);
  assert.equal(deaktivirana.status, 409);
  assert.ok(kategorijaIzBaze(kategorija.id));
});

test("US-17: javna lista kategorija ostaje kakva jeste – samo aktivne, samo id i naziv", async () => {
  const javne = await javneKategorije();
  const aktivne = db.prepare("SELECT id, naziv FROM kategorija WHERE aktivna = 1 ORDER BY naziv").all();
  assert.deepEqual(javne, aktivne.map((k) => ({ ...k })));
  for (const k of javne) assert.deepEqual(Object.keys(k), ["id", "naziv"]);
});
