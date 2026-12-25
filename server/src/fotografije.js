// EN-04 Skladištenje fotografija: prijem, provera, obrada i čuvanje slika na disku.
// Koristi ga US-03 (fotografija uz prijavu problema), a kasnije i mapa (US-05).
//
// Tok: multer primi fajl u memoriju → sharp proveri pravi format iz sadržaja →
// sharp ispravi orijentaciju, smanji i sačuva kao JPEG bez EXIF i GPS podataka →
// fajl sa nasumičnim imenom ide u UPLOAD_DIR, a u bazu samo njegovo ime.
import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import sharp from "sharp";

export const MAX_VELICINA_FOTOGRAFIJE = 5 * 1024 * 1024; // 5 MB – najveći fajl koji se prima
const MAX_STRANICA = 1920; // najduža strana sačuvane slike, u pikselima
const KVALITET_JPEG = 85;
// Zaštita od „bombe” – mali PNG fajl sa ogromnim dimenzijama koji bi pri obradi
// zauzeo gigabajte memorije. 60 megapiksela pokriva i najveće fotografije sa telefona.
const MAX_BROJ_PIKSELA = 60_000_000;
const PODRZANI_FORMATI = ["jpeg", "png"]; // kako ih sharp imenuje

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");

// Folder sa slikama, relativno na server/ (kao DB_PATH). Pravi se automatski.
export const UPLOAD_DIR = path.resolve(serverRoot, process.env.UPLOAD_DIR || "./data/uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const PORUKA_NEPODRZAN_FORMAT = "Podržane su samo fotografije u formatu JPG i PNG";
export const PORUKA_PREVELIK_FAJL = `Fotografija može imati najviše ${MAX_VELICINA_FOTOGRAFIJE / 1024 / 1024} MB`;
const PORUKA_PREVISE_PIKSELA = `Fotografija može imati najviše ${MAX_BROJ_PIKSELA / 1_000_000} megapiksela`;

// Greška zbog sadržaja fajla (pogrešan format, pokvaren fajl) – ruta je vraća kao 400
export class NeispravnaFotografija extends Error {}

// Prijem jednog fajla iz multipart/form-data polja „fotografija”.
// Fajl ostaje u memoriji (req.file.buffer) – na disk ide tek proveren i obrađen.
export const prijemFotografije = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VELICINA_FOTOGRAFIJE, files: 1 },
}).single("fotografija");

// Proverava i obrađuje primljenu sliku.
// Vraća { podaci, sirina, visina, velicina } – podaci su gotov JPEG za čuvanje.
// Baca NeispravnaFotografija ako fajl nije ispravna JPG ili PNG slika.
export async function obradiFotografiju(ulaz) {
  // Pravi tip se čita iz sadržaja fajla, a ne iz imena ili mime tipa koje šalje
  // korisnik – tekstualni fajl preimenovan u .jpg se ovde odbija.
  let metapodaci;
  try {
    metapodaci = await sharp(ulaz).metadata();
  } catch {
    throw new NeispravnaFotografija(PORUKA_NEPODRZAN_FORMAT);
  }
  if (!PODRZANI_FORMATI.includes(metapodaci.format)) {
    throw new NeispravnaFotografija(PORUKA_NEPODRZAN_FORMAT);
  }
  if (metapodaci.width * metapodaci.height > MAX_BROJ_PIKSELA) {
    throw new NeispravnaFotografija(PORUKA_PREVISE_PIKSELA);
  }

  try {
    const { data, info } = await sharp(ulaz, { limitInputPixels: MAX_BROJ_PIKSELA })
      .rotate() // uspravlja sliku prema EXIF orijentaciji (pre nego što se EXIF odbaci)
      .resize({ width: MAX_STRANICA, height: MAX_STRANICA, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }) // providni delovi PNG-a postaju beli (JPEG nema providnost)
      .jpeg({ quality: KVALITET_JPEG })
      // Bez .withMetadata()/.keepExif() sharp NE prepisuje metapodatke u novu sliku,
      // pa sačuvani fajl nema EXIF ni GPS (lokaciju, model telefona, vreme snimanja).
      .toBuffer({ resolveWithObject: true });
    return { podaci: data, sirina: info.width, visina: info.height, velicina: info.size };
  } catch {
    // Npr. odsečen ili pokvaren fajl čije zaglavlje izgleda ispravno
    throw new NeispravnaFotografija(PORUKA_NEPODRZAN_FORMAT);
  }
}

// Upisuje obrađenu sliku na disk i vraća ime fajla.
// Ime je uvek nasumično – nikad ono koje je poslao korisnik.
export async function sacuvajFotografiju(podaci) {
  const imeFajla = `${crypto.randomUUID()}.jpg`;
  // Folder se pravi ponovo za slučaj da je obrisan dok server radi (npm run db:reset)
  await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.promises.writeFile(putanjaFotografije(imeFajla), podaci, { flag: "wx" });
  return imeFajla;
}

// Briše fajl sa diska; ne prijavljuje grešku ako fajla već nema.
export async function obrisiFotografiju(imeFajla) {
  await fs.promises.rm(putanjaFotografije(imeFajla), { force: true });
}

// Puna putanja do fajla. path.basename sprečava izlazak iz UPLOAD_DIR (npr. „../”).
export function putanjaFotografije(imeFajla) {
  return path.join(UPLOAD_DIR, path.basename(imeFajla));
}
