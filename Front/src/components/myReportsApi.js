// Format građanskog odgovora iz server/src/routes/prijave.js (PR #4).
export function mapirajPrijavu(p) {
  if (!Number.isSafeInteger(p?.id) || typeof p.status !== 'string') {
    throw new Error('Podaci o prijavi nisu ispravni.');
  }
  const koordinate = Number.isFinite(p.lat) && Number.isFinite(p.lng)
    ? [p.lat, p.lng].join(', ') : '';
  return {
    id: p.id,
    naslov: p.naslov || 'Prijava #' + p.id,
    kategorija: p.kategorija?.naziv,
    lokacija: p.adresa || koordinate,
    status: p.status,
    datum: p.kreirana?.slice(0, 10).split('-').reverse().join('.'),
    opis: p.opis,
  };
}

async function procitaj(putanja, token, signal) {
  if (!token) throw new Error('Ponovo se prijavite na sistem.');
  const odgovor = await fetch('/api/prijave/' + putanja, {
    signal,
    cache: 'no-store',
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
  });
  if (odgovor.status === 401) throw new Error('Sesija je istekla. Prijavite se ponovo.');
  if (odgovor.status === 403) throw new Error('Nemate pristup ovim prijavama.');
  if (odgovor.status === 404) throw new Error('Traženi podaci nisu dostupni.');
  if (!odgovor.ok) throw new Error('Server nije vratio podatke o prijavama.');
  return odgovor.json();
}

export async function mojePrijave(token, status, signal) {
  const putanja = status ? 'moje?status=' + encodeURIComponent(status) : 'moje';
  const lista = await procitaj(putanja, token, signal);
  if (!Array.isArray(lista)) throw new Error('Neočekivan format liste prijava.');
  return lista.map(mapirajPrijavu);
}

export async function detaljiPrijave(token, id, signal) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Neispravan broj prijave.');
  const prijava = mapirajPrijavu(await procitaj(String(id), token, signal));
  if (prijava.id !== id) throw new Error('Podaci ne odgovaraju izabranoj prijavi.');
  return prijava;
}
