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

// ---------------------------- US-03 ----------------------------

// Nova prijava (JSON, kao i do sada) – vraća id
async function novaPrijava(token = vesna, naslov = "Rupa na kolovozu") {
  const r = await posalji(
    "POST",
    "/prijave",
    { naslov, opis: `Opis: ${naslov}`, kategorijaId, adresa: "Bulevar oslobođenja 10" },
    token
  );
  assert.equal(r.status, 201);
  return r.telo.id;
}

// Šalje fajl kao multipart/form-data, kao forma u pregledaču
async function posaljiFotografiju(id, sadrzaj, { token = vesna, ime = "slika.jpg", tip = "image/jpeg", polje = "fotografija" } = {}) {
  const forma = new FormData();
  if (sadrzaj !== null) forma.append(polje, new Blob([sadrzaj], { type: tip }), ime);
  const odgovor = await fetch(`${url}/prijave/${id}/fotografija`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: forma,
  });
  const tekst = await odgovor.text();
  return { status: odgovor.status, telo: tekst ? JSON.parse(tekst) : null };
}

// Preuzima sliku – telo je Buffer kad je odgovor slika, inače JSON
async function preuzmiFotografiju(id, token) {
  const odgovor = await fetch(`${url}/prijave/${id}/fotografija`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const tip = odgovor.headers.get("content-type") ?? "";
  const telo = tip.startsWith("application/json")
    ? await odgovor.json()
    : Buffer.from(await odgovor.arrayBuffer());
  return { status: odgovor.status, tip, zaglavlja: odgovor.headers, telo };
}

const obrisiFotografijuPrijave = (id, token = vesna) => posalji("DELETE", `/prijave/${id}/fotografija`, null, token);
const promeniStatus = (id, telo, token = sluzbenik) => posalji("PATCH", `/prijave/${id}/status`, telo, token);

const redFotografije = (prijavaId) => db.prepare("SELECT * FROM fotografija WHERE prijava_id = ?").get(prijavaId);
const brojFotografija = () => db.prepare("SELECT COUNT(*) AS n FROM fotografija").get().n;

// Prijava sa već dodatom fotografijom
async function prijavaSaFotografijom(token = vesna) {
  const id = await novaPrijava(token);
  const r = await posaljiFotografiju(id, await slika(400, 300), { token });
  assert.equal(r.status, 201);
  return id;
}

// Proverava da neuspeo zahtev nije ništa sačuvao – ni red u bazi ni fajl na disku
async function bezPromena(fn) {
  const pre = { fajlovi: fajloviNaDisku(), redovi: brojFotografija() };
  await fn();
  assert.deepEqual({ fajlovi: fajloviNaDisku(), redovi: brojFotografija() }, pre, "ništa ne sme biti sačuvano");
}

test("US-03: prijava se može podneti i bez fotografije", async () => {
  const id = await novaPrijava();

  const detalji = await posalji("GET", `/prijave/${id}`, null, vesna);
  assert.equal(detalji.status, 200);
  assert.equal(detalji.telo.fotografija, null);

  const moje = await posalji("GET", "/prijave/moje", null, vesna);
  assert.equal(moje.telo.find((p) => p.id === id).imaFotografiju, false);

  const pristigle = await posalji("GET", "/prijave", null, sluzbenik);
  assert.equal(pristigle.telo.find((p) => p.id === id).imaFotografiju, false);
});

test("US-03: građanin dodaje JPG fotografiju i ona se vezuje za prijavu", async () => {
  const id = await novaPrijava();

  const r = await posaljiFotografiju(id, await slika(800, 600), { ime: "moja-rupa.jpg" });
  assert.equal(r.status, 201);
  assert.deepEqual(r.telo, { url: `/api/prijave/${id}/fotografija`, sirina: 800, visina: 600, javna: false });

  const red = redFotografije(id);
  assert.equal(red.javna, 0);
  assert.equal(red.sirina, 800);
  assert.equal(red.visina, 600);
  assert.match(red.ime_fajla, UUID_JPG, "ime fajla je nasumično, ne ono koje je poslao korisnik");
  const naDisku = fs.readFileSync(path.join(UPLOAD_DIR, red.ime_fajla));
  assert.equal(red.velicina, naDisku.length);
  assert.equal((await sharp(naDisku).metadata()).format, "jpeg");
});

test("US-03: prihvata se i PNG fotografija (čuva se kao JPEG)", async () => {
  const id = await novaPrijava();

  const r = await posaljiFotografiju(id, await slika(500, 400, "png"), { ime: "slika.png", tip: "image/png" });
  assert.equal(r.status, 201);
  assert.equal(r.telo.sirina, 500);
  const red = redFotografije(id);
  assert.match(red.ime_fajla, /\.jpg$/);
  assert.equal((await sharp(path.join(UPLOAD_DIR, red.ime_fajla)).metadata()).format, "jpeg");
});

test("US-03: format se proverava iz sadržaja – tekst preimenovan u .jpg se odbija, PNG sa pogrešnim imenom prihvata", async () => {
  const id = await novaPrijava();

  await bezPromena(async () => {
    const r = await posaljiFotografiju(id, tekstualniFajl(), { ime: "slika.jpg", tip: "image/jpeg" });
    assert.equal(r.status, 400);
    assert.equal(r.telo.greska, "Podržane su samo fotografije u formatu JPG i PNG");
  });

  const r = await posaljiFotografiju(id, await slika(100, 100, "png"), { ime: "dokument.txt", tip: "text/plain" });
  assert.equal(r.status, 201);
});

test("US-03: za nepodržan format ili pokvaren fajl prikazuje se greška (400) i ništa se ne čuva", async () => {
  const id = await novaPrijava();
  const cela = await slika(300, 300);
  const neispravni = [
    ["gif", await slika(20, 20, "gif"), "slika.gif", "image/gif"],
    ["webp", await slika(20, 20, "webp"), "slika.webp", "image/webp"],
    ["pdf", Buffer.from("%PDF-1.4\n%âãÏÓ\n"), "dokument.pdf", "application/pdf"],
    ["prazan fajl", Buffer.alloc(0), "slika.jpg", "image/jpeg"],
    ["odsečen JPG", cela.subarray(0, Math.floor(cela.length / 2)), "slika.jpg", "image/jpeg"],
  ];

  await bezPromena(async () => {
    for (const [naziv, sadrzaj, ime, tip] of neispravni) {
      const r = await posaljiFotografiju(id, sadrzaj, { ime, tip });
      assert.equal(r.status, 400, naziv);
      assert.equal(r.telo.greska, "Podržane su samo fotografije u formatu JPG i PNG", naziv);
      assert.equal(r.telo.polja.fotografija, r.telo.greska, naziv);
    }
  });
  assert.equal(redFotografije(id), undefined);
});

test("US-03: zahtev bez fajla → 400 sa polja.fotografija", async () => {
  const id = await novaPrijava();

  await bezPromena(async () => {
    const praznaForma = await posaljiFotografiju(id, null);
    assert.equal(praznaForma.status, 400);
    assert.equal(praznaForma.telo.polja.fotografija, "Fotografija je obavezna");

    const json = await posalji("POST", `/prijave/${id}/fotografija`, { fotografija: "slika.jpg" }, vesna);
    assert.equal(json.status, 400);
    assert.ok(json.telo.polja.fotografija);

    const pogresnoPolje = await posaljiFotografiju(id, await slika(50, 50), { polje: "slika" });
    assert.equal(pogresnoPolje.status, 400);
    assert.ok(pogresnoPolje.telo.polja.fotografija);
  });
});

test("US-03: fajl veći od 5 MB se odbija (400) sa porukom o najvećoj veličini", async () => {
  const id = await novaPrijava();

  await bezPromena(async () => {
    const r = await posaljiFotografiju(id, Buffer.alloc(MAX_VELICINA_FOTOGRAFIJE + 1));
    assert.equal(r.status, 400);
    assert.equal(r.telo.greska, "Fotografija može imati najviše 5 MB");
    assert.equal(r.telo.polja.fotografija, r.telo.greska);
  });

  // Prijava je i dalje upotrebljiva – ispravna fotografija prolazi
  const ispravna = await posaljiFotografiju(id, await slika(100, 100));
  assert.equal(ispravna.status, 201);
});

test("US-03: velika fotografija se smanjuje i u odgovoru su nove dimenzije", async () => {
  const id = await novaPrijava();
  const r = await posaljiFotografiju(id, await slika(4000, 3000, "png"), { ime: "velika.png", tip: "image/png" });
  assert.equal(r.status, 201);
  assert.equal(r.telo.sirina, 1920);
  assert.equal(r.telo.visina, 1440);
});

test("US-03: fotografija sa telefona se čuva bez EXIF i GPS podataka i uspravljena", async () => {
  const id = await novaPrijava();
  const r = await posaljiFotografiju(id, await slikaSaTelefona());
  assert.equal(r.status, 201);
  assert.deepEqual([r.telo.sirina, r.telo.visina], [200, 300]);

  const slikaSaServera = (await preuzmiFotografiju(id, vesna)).telo;
  assert.equal((await sharp(slikaSaServera).metadata()).exif, undefined);
  for (const trag of ["Exif", "TestTelefon", "WGS-84"]) assert.ok(!slikaSaServera.includes(trag), trag);
});

test("US-03: prijava može imati samo jednu fotografiju (409)", async () => {
  const id = await prijavaSaFotografijom();
  const prva = redFotografije(id);

  await bezPromena(async () => {
    const r = await posaljiFotografiju(id, await slika(60, 60));
    assert.equal(r.status, 409);
    assert.ok(r.telo.greska);
  });
  assert.deepEqual({ ...redFotografije(id) }, { ...prva });
});

test("US-03: dva istovremena zahteva za istu prijavu – sačuva se samo jedna fotografija", async () => {
  const id = await novaPrijava();
  const fajloviPre = fajloviNaDisku().length;

  const odgovori = await Promise.all([
    posaljiFotografiju(id, await slika(1500, 1500, "png"), { ime: "a.png", tip: "image/png" }),
    posaljiFotografiju(id, await slika(1500, 1500, "png", "#00ff00"), { ime: "b.png", tip: "image/png" }),
  ]);
  assert.deepEqual(odgovori.map((r) => r.status).sort(), [201, 409]);
  assert.equal(fajloviNaDisku().length, fajloviPre + 1, "višak fajla ne sme ostati na disku");
});

test("US-03: tuđa ili nepostojeća prijava → 404, neispravan broj → 400", async () => {
  const tudja = await novaPrijava(gradjanin);

  await bezPromena(async () => {
    for (const id of [tudja, 999999]) {
      const r = await posaljiFotografiju(id, await slika(50, 50));
      assert.equal(r.status, 404, `prijava ${id}`);
      assert.equal(r.telo.greska, "Prijava ne postoji");
    }
    for (const id of ["abc", "1.5", "-1"]) {
      const r = await posaljiFotografiju(id, await slika(50, 50));
      assert.equal(r.status, 400, `id ${id}`);
    }
  });
});

test("US-03: fotografija se dodaje samo dok prijava čeka pregled (inače 409)", async () => {
  for (const [status, razlog] of [["PRIHVACENA"], ["U_OBRADI"], ["RESENA"], ["ODBIJENA", "Nije komunalni problem"]]) {
    const id = await novaPrijava();
    await promeniStatus(id, { status, razlog });

    await bezPromena(async () => {
      const r = await posaljiFotografiju(id, await slika(50, 50));
      assert.equal(r.status, 409, status);
      assert.ok(r.telo.greska);
    });
  }
});

test("US-03: službenik i admin ne dodaju fotografije (403), neprijavljen korisnik dobija 401", async () => {
  const id = await novaPrijava();

  await bezPromena(async () => {
    for (const token of [sluzbenik, admin]) {
      const r = await posaljiFotografiju(id, await slika(50, 50), { token });
      assert.equal(r.status, 403);
    }
    const bezTokena = await posaljiFotografiju(id, await slika(50, 50), { token: null });
    assert.equal(bezTokena.status, 401);
  });
});

test("US-03: ako upis u bazu ne uspe, fajl se briše sa diska", async () => {
  const id = await novaPrijava();
  // Privremeni okidač koji obara svaki upis u tabelu fotografija
  db.exec("CREATE TEMP TRIGGER pokvaren_upis BEFORE INSERT ON fotografija BEGIN SELECT RAISE(ABORT, 'test'); END;");
  const ispis = console.error;
  console.error = () => {}; // server ispisuje grešku – u testu je očekivana
  try {
    await bezPromena(async () => {
      const r = await posaljiFotografiju(id, await slika(200, 200));
      assert.equal(r.status, 500);
      assert.ok(r.telo.greska);
    });
  } finally {
    console.error = ispis;
    db.exec("DROP TRIGGER pokvaren_upis");
  }

  const ponovo = await posaljiFotografiju(id, await slika(200, 200));
  assert.equal(ponovo.status, 201);
});

test("US-03: GET vraća sliku (image/jpeg) podnosiocu, službeniku i adminu", async () => {
  const id = await prijavaSaFotografijom();
  const naDisku = fs.readFileSync(path.join(UPLOAD_DIR, redFotografije(id).ime_fajla));

  for (const token of [vesna, sluzbenik, admin]) {
    const r = await preuzmiFotografiju(id, token);
    assert.equal(r.status, 200);
    assert.equal(r.tip, "image/jpeg");
    assert.deepEqual(r.telo, naDisku);
    assert.match(r.zaglavlja.get("cache-control"), /private/);
  }
});

test("US-03: GET – tuđa fotografija 404 za građanina, prijava bez fotografije 404, bez tokena 401", async () => {
  const id = await prijavaSaFotografijom();

  const tudja = await preuzmiFotografiju(id, gradjanin);
  assert.equal(tudja.status, 404);
  assert.equal(tudja.telo.greska, "Prijava ne postoji");

  const bezFotografije = await preuzmiFotografiju(await novaPrijava(), vesna);
  assert.equal(bezFotografije.status, 404);
  assert.equal(bezFotografije.telo.greska, "Prijava nema fotografiju");

  assert.equal((await preuzmiFotografiju(999999, sluzbenik)).status, 404);
  assert.equal((await preuzmiFotografiju("abc", sluzbenik)).status, 400);
  assert.equal((await preuzmiFotografiju(id, null)).status, 401);
});

test("US-03: GET – ako fajla nema na disku, odgovor je 404 (a ne greška servera)", async () => {
  const id = await prijavaSaFotografijom();
  fs.rmSync(path.join(UPLOAD_DIR, redFotografije(id).ime_fajla));

  const r = await preuzmiFotografiju(id, sluzbenik);
  assert.equal(r.status, 404);
  assert.equal(r.telo.greska, "Prijava nema fotografiju");
});

test("US-03: podnosilac briše fotografiju dok prijava čeka pregled – briše se red i fajl (204)", async () => {
  const id = await prijavaSaFotografijom();
  const { ime_fajla } = redFotografije(id);

  const r = await obrisiFotografijuPrijave(id);
  assert.equal(r.status, 204);
  assert.equal(r.telo, null);
  assert.equal(redFotografije(id), undefined);
  assert.ok(!fs.existsSync(path.join(UPLOAD_DIR, ime_fajla)), "fajl mora biti obrisan sa diska");

  const detalji = await posalji("GET", `/prijave/${id}`, null, vesna);
  assert.equal(detalji.telo.fotografija, null);

  // Posle brisanja može se dodati nova fotografija
  const nova = await posaljiFotografiju(id, await slika(120, 90));
  assert.equal(nova.status, 201);
});

test("US-03: DELETE – tuđa 404, bez fotografije 404, posle pregleda 409, službenik 403, bez tokena 401", async () => {
  const id = await prijavaSaFotografijom();
  const pre = { ...redFotografije(id) };

  assert.equal((await obrisiFotografijuPrijave(id, gradjanin)).status, 404);
  assert.equal((await obrisiFotografijuPrijave(id, sluzbenik)).status, 403);
  assert.equal((await obrisiFotografijuPrijave(id, admin)).status, 403);
  assert.equal((await obrisiFotografijuPrijave(id, null)).status, 401);
  assert.equal((await obrisiFotografijuPrijave(999999)).status, 404);
  assert.equal((await obrisiFotografijuPrijave("abc")).status, 400);

  const bezFotografije = await obrisiFotografijuPrijave(await novaPrijava());
  assert.equal(bezFotografije.status, 404);
  assert.equal(bezFotografije.telo.greska, "Prijava nema fotografiju");

  await promeniStatus(id, { status: "PRIHVACENA" });
  const posle = await obrisiFotografijuPrijave(id);
  assert.equal(posle.status, 409);
  assert.ok(posle.telo.greska);

  assert.deepEqual({ ...redFotografije(id), javna: pre.javna }, pre, "fotografija je i dalje tu");
  assert.ok(fs.existsSync(path.join(UPLOAD_DIR, pre.ime_fajla)));
});

test("US-03: fotografija nije javna dok službenik ne pregleda prijavu", async () => {
  const id = await prijavaSaFotografijom();

  // Otvaranje prijave nije pregled – ne menja ništa
  const otvorena = await posalji("GET", `/prijave/${id}`, null, sluzbenik);
  assert.equal(otvorena.telo.fotografija.javna, false);
  assert.equal(redFotografije(id).javna, 0);

  const r = await promeniStatus(id, { status: "PRIHVACENA" });
  assert.equal(r.status, 200);
  assert.equal(r.telo.fotografija.javna, true);
  assert.equal(redFotografije(id).javna, 1);

  const zaGradjanina = await posalji("GET", `/prijave/${id}`, null, vesna);
  assert.equal(zaGradjanina.telo.fotografija.javna, true);
});

test("US-03: U_OBRADI i RESENA čine fotografiju javnom, a ODBIJENA ne", async () => {
  for (const status of ["U_OBRADI", "RESENA"]) {
    const id = await prijavaSaFotografijom();
    const r = await promeniStatus(id, { status });
    assert.equal(r.telo.fotografija.javna, true, status);
    assert.equal(redFotografije(id).javna, 1, status);
  }

  const odbijena = await prijavaSaFotografijom();
  const r = await promeniStatus(odbijena, { status: "ODBIJENA", razlog: "Nije komunalni problem" });
  assert.equal(r.telo.fotografija.javna, false);
  assert.equal(redFotografije(odbijena).javna, 0);
});

test("US-03: posle odbijanja ili vraćanja na čekanje fotografija više nije javna", async () => {
  const id = await prijavaSaFotografijom();
  await promeniStatus(id, { status: "PRIHVACENA" });
  assert.equal(redFotografije(id).javna, 1);

  await promeniStatus(id, { status: "ODBIJENA", razlog: "Duplikat prijave" });
  assert.equal(redFotografije(id).javna, 0);

  await promeniStatus(id, { status: "U_OBRADI" });
  assert.equal(redFotografije(id).javna, 1);

  await promeniStatus(id, { status: "NA_CEKANJU" });
  assert.equal(redFotografije(id).javna, 0);
});

test("US-03: neuspela promena statusa ne menja javnost fotografije", async () => {
  const id = await prijavaSaFotografijom();
  const r = await promeniStatus(id, { status: "ODBIJENA" }); // nema razloga
  assert.equal(r.status, 400);
  const isti = await promeniStatus(id, { status: "NA_CEKANJU" });
  assert.equal(isti.status, 400);
  assert.equal(redFotografije(id).javna, 0);
});

test("US-03: detalji prijave imaju polje fotografija i za građanina i za službenika", async () => {
  const id = await prijavaSaFotografijom();
  const ocekivano = { url: `/api/prijave/${id}/fotografija`, sirina: 400, visina: 300, javna: false };

  for (const token of [vesna, sluzbenik, admin]) {
    const r = await posalji("GET", `/prijave/${id}`, null, token);
    assert.deepEqual(r.telo.fotografija, ocekivano);
  }

  // Adresa iz polja url zaista vraća sliku
  const slikaSaUrl = await fetch(`http://localhost:${server.address().port}${ocekivano.url}`, {
    headers: { Authorization: `Bearer ${vesna}` },
  });
  assert.equal(slikaSaUrl.status, 200);
  assert.equal(slikaSaUrl.headers.get("content-type"), "image/jpeg");
});

test("US-03: liste „Moje prijave” i „Pristigle prijave” imaju imaFotografiju", async () => {
  const sa = await prijavaSaFotografijom();
  const bez = await novaPrijava();

  const moje = (await posalji("GET", "/prijave/moje", null, vesna)).telo;
  assert.equal(moje.find((p) => p.id === sa).imaFotografiju, true);
  assert.equal(moje.find((p) => p.id === bez).imaFotografiju, false);
  assert.equal(moje.find((p) => p.id === sa).fotografija, undefined, "lista ne šalje ceo opis fotografije");

  const pristigle = (await posalji("GET", "/prijave", null, sluzbenik)).telo;
  assert.equal(pristigle.find((p) => p.id === sa).imaFotografiju, true);
  assert.equal(pristigle.find((p) => p.id === bez).imaFotografiju, false);
  assert.ok(pristigle.every((p) => typeof p.imaFotografiju === "boolean"));
});
