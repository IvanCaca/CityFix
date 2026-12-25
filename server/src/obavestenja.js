// EN-05 Mehanizam obaveštenja: pravljenje obaveštenja za podnosioca prijave.
// Koristi ga US-06 (obaveštenja o promenama), a rute za čitanje su u routes/obavestenja.js.
//
// Funkcije se pozivaju UNUTAR transakcije u kojoj se menja prijava, na primer:
//   transakcija(() => { promeniStatus(); upisiIstoriju(); obavestiOPromeniStatusa(...); });
// Tako se obaveštenje upisuje samo ako uspe i sama promena, i obrnuto.
import { db } from "./db/index.js";

// Šta se dodaje posle „Vaša prijava „naslov” je …” za svaki novi status
const OPIS_STATUSA = {
  NA_CEKANJU: "vraćena na čekanje",
  PRIHVACENA: "prihvaćena",
  U_OBRADI: "u obradi",
  RESENA: "rešena",
  ODBIJENA: "odbijena",
};

const pocetakPoruke = (naslov) => `Vaša prijava „${naslov}” je`;

export function porukaPromeneStatusa(naslov, noviStatus, razlog) {
  const poruka = `${pocetakPoruke(naslov)} ${OPIS_STATUSA[noviStatus]}.`;
  return noviStatus === "ODBIJENA" ? `${poruka} Razlog: ${razlog}` : poruka;
}

export function porukaDodeleSluzbe(naslov, nazivSluzbe) {
  return `${pocetakPoruke(naslov)} dodeljena službi ${nazivSluzbe}.`;
}

// Upisuje jedno obaveštenje i vraća njegov id
function upisiObavestenje({ korisnikId, prijavaId, tip, stariStatus = null, noviStatus = null, poruka }) {
  const rezultat = db
    .prepare(
      `INSERT INTO obavestenje (korisnik_id, prijava_id, tip, stari_status, novi_status, poruka)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(korisnikId, prijavaId, tip, stariStatus, noviStatus, poruka);
  return Number(rezultat.lastInsertRowid);
}

// Ko je sam napravio promenu, ne dobija obaveštenje o njoj. Podnosilac je uvek
// građanin, ali admin mu kasnije može promeniti ulogu u službenika (US-10).
const sam = (prijava, promenioId) => prijava.podnosilac_id === promenioId;

// US-06: podnosilac saznaje da se status njegove prijave promenio.
// prijava: { id, naslov, podnosilac_id } i stari status (pre promene)
export function obavestiOPromeniStatusa({ prijava, stariStatus, noviStatus, razlog, promenioId }) {
  if (sam(prijava, promenioId)) return null;
  return upisiObavestenje({
    korisnikId: prijava.podnosilac_id,
    prijavaId: prijava.id,
    tip: "PROMENA_STATUSA",
    stariStatus,
    noviStatus,
    poruka: porukaPromeneStatusa(prijava.naslov, noviStatus, razlog),
  });
}

// US-06: podnosilac saznaje kojoj je službi prijava dodeljena.
// Poziva se samo kad se služba zaista promeni (ponovni izbor iste službe nije promena).
export function obavestiODodeliSluzbe({ prijava, sluzba, promenioId }) {
  if (sam(prijava, promenioId)) return null;
  return upisiObavestenje({
    korisnikId: prijava.podnosilac_id,
    prijavaId: prijava.id,
    tip: "DODELA_SLUZBE",
    poruka: porukaDodeleSluzbe(prijava.naslov, sluzba.naziv),
  });
}
