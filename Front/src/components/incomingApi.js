// US-08, ugovor iz PR #3. Sve operacije su samo za čitanje.
// Server razlikuje kvačice, pa tekst pretražujemo lokalno nakon ova dva filtera.
export function putanjaListe({ status, kategorijaId }) {
  const upit = new URLSearchParams();
  if (status) upit.set('status', status);
  if (kategorijaId) upit.set('kategorijaId', kategorijaId);
  return '/api/prijave' + (upit.size ? '?' + upit : '');
}

export async function procitaj(putanja, sesija, signal) {
  if (!sesija?.token || !['SLUZBENIK', 'ADMIN'].includes(sesija.korisnik?.uloga)) {
    throw new Error('Prijavite se kao službenik ili administrator.');
  }
  const odgovor = await fetch(putanja, {
    method: 'GET',
    signal,
    cache: 'no-store',
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + sesija.token },
  });
  if (odgovor.status === 401) throw new Error('Sesija je istekla. Prijavite se ponovo.');
  if (odgovor.status === 403) throw new Error('Nemate dozvolu za pregled prijava.');
  if (odgovor.status === 404) throw new Error('Traženi podaci nisu dostupni.');
  if (!odgovor.ok) throw new Error('Server nije mogao da obradi zahtev.');
  return odgovor.json();
}

export function proveriOdgovor(putanja, podaci) {
  const ruta = putanja.split('?')[0];
  let ispravno;
  if (ruta === '/api/kategorije') {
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
