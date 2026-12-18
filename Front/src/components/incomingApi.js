// US-08 i US-09, ugovori iz PR #3 i #4.
// Server razlikuje kvačice, pa tekst pretražujemo lokalno nakon ova dva filtera.
export function putanjaListe({ status, kategorijaId }) {
  const upit = new URLSearchParams();
  if (status) upit.set('status', status);
  if (kategorijaId) upit.set('kategorijaId', kategorijaId);
  return '/api/prijave' + (upit.size ? '?' + upit : '');
}

function autorizacija(sesija) {
  if (!sesija?.token || !['SLUZBENIK', 'ADMIN'].includes(sesija.korisnik?.uloga)) {
    throw new Error('Prijavite se kao službenik ili administrator.');
  }
  return { Accept: 'application/json', Authorization: 'Bearer ' + sesija.token };
}

export async function procitaj(putanja, sesija, signal) {
  const odgovor = await fetch(putanja, {
    method: 'GET',
    signal,
    cache: 'no-store',
    headers: autorizacija(sesija),
  });
  if (odgovor.status === 401) throw new Error('Sesija je istekla. Prijavite se ponovo.');
  if (odgovor.status === 403) throw new Error('Nemate dozvolu za pregled prijava.');
  if (odgovor.status === 404) throw new Error('Traženi podaci nisu dostupni.');
  if (!odgovor.ok) throw new Error('Server nije mogao da obradi zahtev.');
  return odgovor.json();
}

export function pripremiPromenu(trenutni, status, razlog = '') {
  if (!status) throw new Error('Izaberite novi status.');
  if (status === trenutni) throw new Error('Prijava već ima taj status.');
  if (status !== 'ODBIJENA') return { status };
  const tekst = razlog.trim();
  if (!tekst) throw new Error('Unesite razlog odbijanja.');
  if (tekst.length < 5 || tekst.length > 500) {
    throw new Error('Razlog odbijanja mora imati od 5 do 500 znakova.');
  }
  return { status, razlog: tekst };
}

export async function promeniStatus(id, telo, sesija) {
  const putanja = '/api/prijave/' + id;
  const odgovor = await fetch(putanja + '/status', {
    method: 'PATCH',
    headers: { ...autorizacija(sesija), 'Content-Type': 'application/json' },
    body: JSON.stringify(telo),
  });
  const podaci = await odgovor.json().catch(() => null);
  if (odgovor.status === 401) throw new Error('Sesija je istekla. Prijavite se ponovo.');
  if (odgovor.status === 403) throw new Error('Nemate dozvolu za promenu statusa.');
  if (odgovor.status === 404) throw new Error('Prijava nije pronađena.');
  if (odgovor.status === 400) {
    throw new Error(podaci?.polja?.razlog || podaci?.polja?.status || podaci?.greska || 'Proverite podatke.');
  }
  if (odgovor.status !== 200 || podaci?.status !== telo.status || !podaci.izmenjena) {
    throw new Error('Server nije potvrdio promenu. Osvežite listu pre novog pokušaja.');
  }
  return proveriOdgovor(putanja, podaci);
}

export async function dodeliSluzbi(id, sluzbaId, sesija) {
  if (!Number.isSafeInteger(sluzbaId) || sluzbaId <= 0) throw new Error('Izaberite službu.');
  const putanja = '/api/prijave/' + id;
  const odgovor = await fetch(putanja + '/sluzba', {
    method: 'PATCH',
    headers: { ...autorizacija(sesija), 'Content-Type': 'application/json' },
    body: JSON.stringify({ sluzbaId }),
  });
  const podaci = await odgovor.json().catch(() => null);
  if (odgovor.status === 401) throw new Error('Sesija je istekla. Prijavite se ponovo.');
  if (odgovor.status === 403) throw new Error('Nemate dozvolu za dodelu prijave.');
  if (odgovor.status === 404) throw new Error('Prijava nije pronađena.');
  if (odgovor.status === 400) {
    throw new Error(podaci?.polja?.sluzbaId || podaci?.greska || 'Proverite izabranu službu.');
  }
  if (odgovor.status !== 200 || podaci?.sluzba?.id !== sluzbaId || !podaci.sluzba.naziv) {
    throw new Error('Server nije potvrdio dodelu. Ponovo otvorite prijavu pre novog pokušaja.');
  }
  return proveriOdgovor(putanja, podaci);
}

export function proveriOdgovor(putanja, podaci) {
  const ruta = putanja.split('?')[0];
  let ispravno;
  if (ruta === '/api/kategorije' || ruta === '/api/sluzbe') {
    ispravno = Array.isArray(podaci) && podaci.every(k => Number.isInteger(k?.id) && typeof k.naziv === 'string');
  } else if (ruta === '/api/prijave/brojaci') {
    ispravno = ['naCekanju', 'prihvaceneDanas', 'uObradi'].every(k => Number.isInteger(podaci?.[k]));
  } else if (ruta === '/api/prijave') {
    ispravno = Array.isArray(podaci) && podaci.every(ispravnaPrijava);
  } else {
    ispravno = ispravnaPrijava(podaci) && ruta === '/api/prijave/' + podaci.id;
  }
  if (!ispravno) throw new Error('Podaci sa servera nisu u očekivanom formatu.');
  return podaci;
}

function ispravnaPrijava(p) {
  return Number.isSafeInteger(p?.id) && p.id > 0 && typeof p.naslov === 'string'
    && typeof p.status === 'string' && typeof p.kategorija?.naziv === 'string'
    && typeof p.kreirana === 'string' && typeof p.opis === 'string';
}
