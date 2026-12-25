// Testovi za EN-04 Skladištenje fotografija i US-03 Dodavanje fotografije.
// Po jedan test za svaki zadatak, kriterijum prihvatanja i za svaku grešku.
// Pokretanje: npm test   (koristi posebnu, privremenu bazu i folder za slike – vaši lokalni se ne diraju)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const privremeniFolder = fs.mkdtempSync(path.join(os.tmpdir(), "cityfix-test-"));
process.env.DB_PATH = path.join(privremeniFolder, "test.db");
process.env.UPLOAD_DIR = path.join(privremeniFolder, "uploads");

const { app } = await import("../src/app.js");
const { db } = await import("../src/db/index.js");
const {
  UPLOAD_DIR,
  MAX_VELICINA_FOTOGRAFIJE,
  PORUKA_NEPODRZAN_FORMAT,
  NeispravnaFotografija,
  obradiFotografiju,
  sacuvajFotografiju,
  obrisiFotografiju,
  putanjaFotografije,
} = await import("../src/fotografije.js");
await import("../src/db/seed.js");

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let server;
let url;

let gradjanin;
let sluzbenik;
let admin;
let vesna;
let kategorijaId;

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://localhost:${server.address().port}/api`;

  gradjanin = await prijaviSe("gradjanin", "gradjanin123");
  sluzbenik = await prijaviSe("sluzbenik", "sluzbenik123");
  admin = await prijaviSe("admin", "admin123");
  vesna = await noviGradjanin("vesna");
  kategorijaId = db.prepare("SELECT id FROM kategorija WHERE aktivna = 1 ORDER BY id LIMIT 1").get().id;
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
  return { status: odgovor.status, telo: tekst ? JSON.parse(tekst) : null };
}

async function prijaviSe(korisnickoIme, lozinka) {
  const r = await posalji("POST", "/auth/prijava", { korisnickoIme, lozinka });
  return r.telo.token;
}

async function noviGradjanin(korisnickoIme) {
  await posalji("POST", "/auth/registracija", {
    ime: "Vesna",
    prezime: "Vesić",
    korisnickoIme,
    email: `${korisnickoIme}@primer.rs`,
    lozinka: "lozinka123",
  });
  return prijaviSe(korisnickoIme, "lozinka123");
}

// ------------------------- test slike -------------------------

// Jednobojna slika zadatih dimenzija u traženom formatu (sharp je pravi u memoriji)
function slika(sirina, visina, format = "jpeg", boja = "#c83232") {
  return sharp({ create: { width: sirina, height: visina, channels: 3, background: boja } })
    .toFormat(format)
    .toBuffer();
}

// JPEG kakav pravi telefon: sa EXIF podacima (proizvođač, model), GPS lokacijom
// i oznakom orijentacije 6 („okreni za 90°”), pa je sačuvan kao 300×200, a prikazuje se kao 200×300
function slikaSaTelefona() {
  return sharp({ create: { width: 300, height: 200, channels: 3, background: "#3264c8" } })
    .jpeg()
    .withExif({
      IFD0: { Make: "TestTelefon", Model: "CityFix X1" },
      IFD3: { GPSMapDatum: "WGS-84", GPSLatitudeRef: "N", GPSLatitude: "45/1 15/1 3/1" },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

const tekstualniFajl = () => Buffer.from("Ovo je običan tekst, a ne fotografija.\n");

const fajloviNaDisku = () => fs.readdirSync(UPLOAD_DIR).sort();

const UUID_JPG = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/;

// ---------------------------- EN-04 ----------------------------

test("EN-04: prihvataju se JPG i PNG, a čuvaju se kao JPEG", async () => {
  for (const format of ["jpeg", "png"]) {
    const r = await obradiFotografiju(await slika(320, 240, format));
    assert.equal((await sharp(r.podaci).metadata()).format, "jpeg", format);
    assert.equal(r.sirina, 320);
    assert.equal(r.visina, 240);
    assert.equal(r.velicina, r.podaci.length);
  }
});

test("EN-04: pravi tip se proverava iz sadržaja fajla – tekst, GIF, WebP i SVG se odbijaju", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  const neispravni = {
    tekst: tekstualniFajl(),
    prazan: Buffer.alloc(0),
    gif: await slika(20, 20, "gif"),
    webp: await slika(20, 20, "webp"),
    svg,
  };
  for (const [naziv, sadrzaj] of Object.entries(neispravni)) {
    await assert.rejects(obradiFotografiju(sadrzaj), (e) => {
      assert.ok(e instanceof NeispravnaFotografija, naziv);
      assert.equal(e.message, PORUKA_NEPODRZAN_FORMAT, naziv);
      return true;
    });
  }
});

test("EN-04: pokvaren (odsečen) JPG ili PNG fajl se odbija", async () => {
  for (const format of ["jpeg", "png"]) {
    const cela = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#123456" } })
      .toFormat(format)
      .toBuffer();
    const odsecena = cela.subarray(0, Math.floor(cela.length / 2));
    await assert.rejects(obradiFotografiju(odsecena), NeispravnaFotografija, format);
  }
});

test("EN-04: pri čuvanju se uklanjaju EXIF i GPS podaci", async () => {
  const ulaz = await slikaSaTelefona();
  const pre = await sharp(ulaz).metadata();
  // Provera da test slika zaista ima te podatke
  assert.ok(pre.exif, "test slika mora imati EXIF");
  assert.ok(pre.exif.includes("TestTelefon"));
  assert.ok(pre.exif.includes("WGS-84"), "test slika mora imati GPS podatke");

  const { podaci } = await obradiFotografiju(ulaz);
  const posle = await sharp(podaci).metadata();
  assert.equal(posle.exif, undefined, "sačuvana slika ne sme imati EXIF");
  assert.equal(posle.orientation, undefined);
  assert.equal(posle.xmp, undefined);
  assert.equal(posle.iptc, undefined);
  // Ni u bajtovima fajla nema traga EXIF bloka, modela telefona ni GPS podataka
  for (const trag of ["Exif", "TestTelefon", "CityFix X1", "WGS-84"]) {
    assert.ok(!podaci.includes(trag), `u fajlu ne sme biti „${trag}”`);
  }
});

test("EN-04: orijentacija se ispravlja po EXIF-u pre uklanjanja podataka", async () => {
  const r = await obradiFotografiju(await slikaSaTelefona());
  assert.equal(r.sirina, 200);
  assert.equal(r.visina, 300);
});

test("EN-04: najduža strana se smanjuje na 1920 px, a manja slika se ne uvećava", async () => {
  const siroka = await obradiFotografiju(await slika(3000, 1500, "png"));
  assert.deepEqual([siroka.sirina, siroka.visina], [1920, 960]);

  const visoka = await obradiFotografiju(await slika(1000, 4000, "jpeg"));
  assert.deepEqual([visoka.sirina, visoka.visina], [480, 1920]);

  const tacno = await obradiFotografiju(await slika(1920, 1080, "jpeg"));
  assert.deepEqual([tacno.sirina, tacno.visina], [1920, 1080]);

  const mala = await obradiFotografiju(await slika(64, 48, "png"));
  assert.deepEqual([mala.sirina, mala.visina], [64, 48], "mala slika se ne uvećava");
});

test("EN-04: providni delovi PNG-a postaju beli", async () => {
  const providna = await sharp({ create: { width: 10, height: 10, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer();
  const { podaci } = await obradiFotografiju(providna);
  const { channels } = await sharp(podaci).stats();
  for (const kanal of channels.slice(0, 3)) assert.ok(kanal.mean > 250, `boja ${kanal.mean}`);
});

test("EN-04: slika sa previše piksela se odbija i ne obrađuje", async () => {
  // 8000×8000 = 64 megapiksela; jednobojan PNG je mali fajl, ali bi obrada zauzela mnogo memorije
  const ogromna = await slika(8000, 8000, "png");
  assert.ok(ogromna.length < MAX_VELICINA_FOTOGRAFIJE);
  await assert.rejects(obradiFotografiju(ogromna), (e) => {
    assert.ok(e instanceof NeispravnaFotografija);
    assert.match(e.message, /megapiksela/);
    return true;
  });
});

test("EN-04: fajl se čuva u UPLOAD_DIR pod nasumičnim imenom i može se obrisati", async () => {
  assert.equal(UPLOAD_DIR, path.join(privremeniFolder, "uploads"));
  assert.ok(fs.statSync(UPLOAD_DIR).isDirectory(), "folder se pravi automatski");

  const { podaci } = await obradiFotografiju(await slika(50, 50));
  const ime1 = await sacuvajFotografiju(podaci);
  const ime2 = await sacuvajFotografiju(podaci);
  assert.match(ime1, UUID_JPG);
  assert.match(ime2, UUID_JPG);
  assert.notEqual(ime1, ime2);
  assert.deepEqual(fs.readFileSync(path.join(UPLOAD_DIR, ime1)), podaci);

  await obrisiFotografiju(ime1);
  await obrisiFotografiju(ime2);
  assert.ok(!fs.existsSync(path.join(UPLOAD_DIR, ime1)));
  await obrisiFotografiju(ime1); // brisanje fajla koji ne postoji nije greška
});

test("EN-04: folder se pravi ponovo ako je obrisan dok server radi", async () => {
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  const ime = await sacuvajFotografiju(Buffer.from("x"));
  assert.ok(fs.existsSync(path.join(UPLOAD_DIR, ime)));
  await obrisiFotografiju(ime);
});

test("EN-04: putanja do fajla ne može izaći iz UPLOAD_DIR", () => {
  for (const ime of ["../../tajna.txt", "..\\..\\tajna.txt", "/etc/passwd", "a/b/c.jpg"]) {
    assert.equal(path.dirname(putanjaFotografije(ime)), UPLOAD_DIR, ime);
  }
});

test("EN-04: tabela fotografija – jedna po prijavi, javna je 0 dok se ne promeni, briše se sa prijavom", () => {
  const korisnikId = db.prepare("SELECT id FROM korisnik WHERE korisnicko_ime = 'gradjanin'").get().id;
  const prijavaId = Number(
    db
      .prepare(
        `INSERT INTO prijava (naslov, opis, adresa, podnosilac_id, kategorija_id)
         VALUES ('Test', 'Opis', 'Adresa 1', ?, ?)`
      )
      .run(korisnikId, kategorijaId).lastInsertRowid
  );
  const dodaj = db.prepare(
    "INSERT INTO fotografija (prijava_id, ime_fajla, sirina, visina, velicina) VALUES (?, ?, 10, 10, 100)"
  );

  dodaj.run(prijavaId, "prva.jpg");
  const red = db.prepare("SELECT * FROM fotografija WHERE prijava_id = ?").get(prijavaId);
  assert.equal(red.javna, 0);
  assert.ok(red.kreirana);

  assert.throws(() => dodaj.run(prijavaId, "druga.jpg"), /UNIQUE/);
  assert.throws(() => dodaj.run(999999, "treca.jpg"), /FOREIGN KEY/);

  db.prepare("DELETE FROM istorija_statusa WHERE prijava_id = ?").run(prijavaId);
  db.prepare("DELETE FROM prijava WHERE id = ?").run(prijavaId);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM fotografija WHERE prijava_id = ?").get(prijavaId).n, 0);
});

test("EN-04: npm run db:reset briše i folder sa fotografijama", () => {
  const folder = fs.mkdtempSync(path.join(privremeniFolder, "reset-"));
  const uploadDir = path.join(folder, "slike");
  fs.mkdirSync(uploadDir);
  fs.writeFileSync(path.join(uploadDir, "stara.jpg"), "x");

  execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", "src/db/reset.js"], {
    cwd: serverRoot,
    env: { ...process.env, DB_PATH: path.join(folder, "reset.db"), UPLOAD_DIR: uploadDir },
    stdio: "pipe",
  });

  assert.ok(!fs.existsSync(path.join(uploadDir, "stara.jpg")), "stara fotografija mora biti obrisana");
  assert.ok(fs.existsSync(path.join(folder, "reset.db")), "baza je napravljena ponovo");
});
