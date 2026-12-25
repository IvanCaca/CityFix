// EN-07 Zaštita od spama: ograničenja broja zahteva.
// Botovi i zlonamerni korisnici ne mogu da preplave sistem prijavama,
// da masovno prave naloge ni da pogađaju lozinke.
//
// Svaka granica može da se promeni u .env (vidi .env.example).
import "dotenv/config";
import { db } from "./db/index.js";

// Pozitivan ceo broj iz .env, inače podrazumevana vrednost
function izEnv(naziv, podrazumevano) {
  const vrednost = Number(process.env[naziv]);
  return Number.isInteger(vrednost) && vrednost > 0 ? vrednost : podrazumevano;
}

// Nove prijave problema po nalogu u poslednjih 60 minuta (broji se iz baze)
export const MAX_PRIJAVA_PO_SATU = izEnv("MAX_PRIJAVA_PO_SATU", 10);
// Neuspešne prijave na sistem za isto korisničko ime pre zaključavanja
export const MAX_NEUSPESNIH_PRIJAVA = izEnv("MAX_NEUSPESNIH_PRIJAVA", 5);
// Koliko dugo se pamte neuspešni pokušaji i koliko traje zaključavanje
export const ZAKLJUCAVANJE_MINUTA = izEnv("ZAKLJUCAVANJE_MINUTA", 15);
// Novi nalozi sa iste IP adrese u poslednjih 60 minuta
export const MAX_REGISTRACIJA_PO_SATU = izEnv("MAX_REGISTRACIJA_PO_SATU", 5);

const SAT_MS = 60 * 60 * 1000;
const MINUT_MS = 60 * 1000;
// Na koliko se najčešće prolazi kroz celu Map i brišu istekli unosi
const CISCENJE_SVAKIH_MS = MINUT_MS;

// Trenutno vreme za brojače u memoriji. Testovi ga menjaju da bi
// „pomerili sat” bez stvarnog čekanja:  vreme.sada = () => Date.now() + 16 * 60 * 1000
export const vreme = { sada: () => Date.now() };

// ---------------------------------------------------------------------------
// Klizni prozor u memoriji: za svaki ključ (korisničko ime, IP adresa…) pamti
// vremena događaja u poslednjih `trajanjeMs` milisekundi.
// Stari unosi se brišu pri svakom čitanju ključa, a jednom u minutu i za sve
// ključeve – Map ne raste bez kraja ni kad se neki ključ više nikad ne pojavi.
// ---------------------------------------------------------------------------
const sviProzori = [];

export function klizniProzor(trajanjeMs) {
  const dogadjaji = new Map(); // ključ -> [vremena, od najstarijeg]
  let poslednjeCiscenje = 0;

  // Vremena za ključ koja su još u prozoru; istekla odmah briše
  function aktivni(kljuc, sada) {
    const lista = (dogadjaji.get(kljuc) ?? []).filter((t) => t > sada - trajanjeMs);
    if (lista.length > 0) dogadjaji.set(kljuc, lista);
    else dogadjaji.delete(kljuc);
    return lista;
  }

  function ocistiSve(sada) {
    if (sada - poslednjeCiscenje < CISCENJE_SVAKIH_MS) return;
    poslednjeCiscenje = sada;
    for (const kljuc of [...dogadjaji.keys()]) aktivni(kljuc, sada);
  }

  const prozor = {
    // Koliko je događaja za ključ u prozoru
    broj(kljuc) {
      return aktivni(kljuc, vreme.sada()).length;
    },

    // Za koliko sekundi ključ opet sme da ima novi događaj, ako ih sme
    // biti najviše `max` u prozoru; 0 znači da je dozvoljeno odmah
    cekanje(kljuc, max) {
      const sada = vreme.sada();
      const lista = aktivni(kljuc, sada);
      if (lista.length < max) return 0;
      // Mesto se oslobađa kad istekne događaj zbog kog je granica dostignuta
      const oslobadja = lista[lista.length - max] + trajanjeMs;
      return Math.max(1, Math.ceil((oslobadja - sada) / 1000));
    },

    dodaj(kljuc) {
      const sada = vreme.sada();
      ocistiSve(sada);
      dogadjaji.set(kljuc, [...aktivni(kljuc, sada), sada]);
    },

    obrisi(kljuc) {
      dogadjaji.delete(kljuc);
    },

    // Broj ključeva u memoriji (za testove)
    velicina() {
      return dogadjaji.size;
    },

    isprazni() {
      dogadjaji.clear();
      poslednjeCiscenje = 0;
    },
  };

  sviProzori.push(prozor);
  return prozor;
}

// Briše sve brojače u memoriji. Za testove – svaki test može da počne „od nule”.
// (Brojač prijava problema je u bazi i ne briše se ovde.)
export function obrisiBrojace() {
  for (const prozor of sviProzori) prozor.isprazni();
}

// ---------------------------------------------------------------------------
// Odgovor 429 Too Many Requests: zaglavlje Retry-After (u sekundama) i poruka
// koja kaže za koliko minuta korisnik može ponovo da pokuša.
// ---------------------------------------------------------------------------
function minuta(sekundi) {
  const n = Math.max(1, Math.ceil(sekundi / 60));
  return n % 10 === 1 && n % 100 !== 11 ? `${n} minut` : `${n} minuta`;
}

export function previseZahteva(res, sekundi, poruka) {
  res.set("Retry-After", String(sekundi));
  return res.status(429).json({ greska: `${poruka} Pokušajte ponovo za ${minuta(sekundi)}.` });
}

// ---------------------------------------------------------------------------
// 1. Nove prijave problema – broje se iz baze, pa ograničenje važi i posle restarta.
// Vraća 0 ako građanin sme da pošalje prijavu, inače broj sekundi čekanja.
// ---------------------------------------------------------------------------
const SAT_SEKUNDI = SAT_MS / 1000;

export function cekanjeZaNovuPrijavu(korisnikId) {
  // Ako je u poslednjih sat vremena poslato MAX prijava, gleda se MAX-ta po redu
  // od najnovije: kad ona izađe iz prozora, oslobađa se mesto za novu prijavu.
  // Vremena u bazi su u UTC (datetime('now')), pa se i ovde računa u SQL-u.
  const granicna = db
    .prepare(
      `SELECT CAST(strftime('%s', kreirana) AS INTEGER) + ? - CAST(strftime('%s', 'now') AS INTEGER) AS sekundi
       FROM prijava
       WHERE podnosilac_id = ? AND kreirana > datetime('now', ?)
       ORDER BY kreirana DESC, id DESC
       LIMIT 1 OFFSET ?`
    )
    .get(SAT_SEKUNDI, korisnikId, `-${SAT_SEKUNDI} seconds`, MAX_PRIJAVA_PO_SATU - 1);

  return granicna ? Math.max(1, granicna.sekundi) : 0;
}

// ---------------------------------------------------------------------------
// 2. Prijava na sistem – zaštita lozinke od pogađanja.
// Neuspešni pokušaji se pamte po korisničkom imenu (malim slovima), i za imena
// koja ne postoje, da odgovor ne bi otkrio koji nalozi postoje.
// Posle MAX neuspešnih u ZAKLJUCAVANJE_MINUTA minuta ime se zaključava na isto toliko.
// ---------------------------------------------------------------------------
const neuspesnePrijave = klizniProzor(ZAKLJUCAVANJE_MINUTA * MINUT_MS);
const zakljucanaImena = klizniProzor(ZAKLJUCAVANJE_MINUTA * MINUT_MS);

const kljucImena = (korisnickoIme) => String(korisnickoIme).trim().toLowerCase();

// 0 ako ime nije zaključano, inače broj sekundi do otključavanja
export function cekanjeZaPrijavu(korisnickoIme) {
  return zakljucanaImena.cekanje(kljucImena(korisnickoIme), 1);
}

export function zabeleziNeuspesnuPrijavu(korisnickoIme) {
  const kljuc = kljucImena(korisnickoIme);
  neuspesnePrijave.dodaj(kljuc);
  if (neuspesnePrijave.broj(kljuc) >= MAX_NEUSPESNIH_PRIJAVA) {
    // Zaključavanje traje punih ZAKLJUCAVANJE_MINUTA od ovog pokušaja;
    // posle njega korisnik ponovo ima MAX pokušaja
    zakljucanaImena.dodaj(kljuc);
    neuspesnePrijave.obrisi(kljuc);
  }
}

export function zabeleziUspesnuPrijavu(korisnickoIme) {
  neuspesnePrijave.obrisi(kljucImena(korisnickoIme));
}

// ---------------------------------------------------------------------------
// 3. Registracija – broj novih naloga sa iste IP adrese u poslednjih sat vremena
// ---------------------------------------------------------------------------
const registracije = klizniProzor(SAT_MS);

export function cekanjeZaRegistraciju(ip) {
  return registracije.cekanje(ip, MAX_REGISTRACIJA_PO_SATU);
}

export function zabeleziRegistraciju(ip) {
  registracije.dodaj(ip);
}
