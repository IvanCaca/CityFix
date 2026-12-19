const zaglavlja = { Accept: 'application/json' };

async function zahtev(url, opcije) {
  let odgovor;
  try {
    odgovor = await fetch(url, { credentials: 'include', ...opcije });
  } catch {
    throw new Error('Veza sa serverom nije uspostavljena. Proverite vezu.');
  }
  if (odgovor.status === 401) throw new Error('Ponovo se prijavite na sistem.');
  if (odgovor.status === 403) throw new Error('Samo prijavljeni građani mogu da prijave problem.');
  return odgovor;
}

// Putanje u odgovoru GET /api/kategorije podešavaju se tek kada tim potvrdi format.
// Za listu u korenu JSON-a putanja liste ostaje prazna.
function procitaj(objekat, putanja) {
  return putanja ? putanja.split('.').reduce((deo, kljuc) => deo?.[kljuc], objekat) : objekat;
}

export async function ucitajKategorije(signal) {
  const odgovor = await zahtev('/api/kategorije', { signal, headers: zaglavlja });
  const podaci = await odgovor.json().catch(() => null);
  if (!odgovor.ok || !podaci) throw new Error('Kategorije nisu dostupne. Pokušajte ponovo kasnije.');

  const lista = procitaj(podaci, import.meta.env.VITE_KATEGORIJE_LISTA);
  const idPolje = import.meta.env.VITE_KATEGORIJE_ID;
  const nazivPolje = import.meta.env.VITE_KATEGORIJE_NAZIV;
  const aktivnaPolje = import.meta.env.VITE_KATEGORIJE_AKTIVNA;
  const aktivnaVrednost = import.meta.env.VITE_KATEGORIJE_AKTIVNA_VREDNOST;
  if (!Array.isArray(lista) || !idPolje || !nazivPolje || !aktivnaPolje || !aktivnaVrednost) {
    throw new Error('Format kategorija još nije usklađen sa serverom. Slanje nije dostupno.');
  }

  const kategorije = lista
    .filter(k => String(procitaj(k, aktivnaPolje)) === aktivnaVrednost)
    .map(k => ({ id: Number(procitaj(k, idPolje)), naziv: procitaj(k, nazivPolje) }))
    .filter(k => Number.isSafeInteger(k.id) && k.id > 0 && typeof k.naziv === 'string' && k.naziv.trim());
  if (!kategorije.length) throw new Error('Nema dostupnih aktivnih kategorija.');
  return kategorije;
}

export async function posaljiPrijavu({ naslov, opis, kategorija, adresa }) {
  const kategorijaId = Number(kategorija);
  if (!Number.isSafeInteger(kategorijaId) || kategorijaId <= 0) {
    throw new Error('Izaberite važeću kategoriju.');
  }
  const odgovor = await zahtev('/api/prijave', {
    method: 'POST',
    headers: { ...zaglavlja, 'Content-Type': 'application/json' },
    body: JSON.stringify({ naslov, opis, kategorijaId, adresa }),
  });
  if (odgovor.status === 400 || odgovor.status === 422) {
    throw new Error('Server je odbio podatke. Proverite uneta polja.');
  }
  const rezultat = await odgovor.json().catch(() => null);
  if (odgovor.status !== 201 || !Number.isSafeInteger(rezultat?.id) ||
      rezultat.id <= 0 || rezultat.status !== 'NA_CEKANJU') {
    throw new Error('Server nije potvrdio čuvanje i status prijave. Proverite pre ponovnog slanja.');
  }
  return 'Na čekanju';
}
