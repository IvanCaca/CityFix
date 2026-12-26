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

export async function ucitajKategorije(signal) {
  const odgovor = await zahtev('/api/kategorije', { signal, headers: zaglavlja });
  const podaci = await odgovor.json().catch(() => null);
  if (!odgovor.ok || !podaci) throw new Error('Kategorije nisu dostupne. Pokušajte ponovo kasnije.');

  if (!Array.isArray(podaci)) {
    throw new Error('Format kategorija još nije usklađen sa serverom. Slanje nije dostupno.');
  }

  const kategorije = podaci.filter(k =>
    Number.isSafeInteger(k?.id) && k.id > 0 && typeof k.naziv === 'string' && k.naziv.trim()
  );
  if (!kategorije.length) throw new Error('Nema dostupnih aktivnih kategorija.');
  return kategorije;
}

export async function posaljiPrijavu({ naslov, opis, kategorija, adresa }, token) {
  if (!token) throw new Error('Ponovo se prijavite na sistem.');
  const kategorijaId = Number(kategorija);
  if (!Number.isSafeInteger(kategorijaId) || kategorijaId <= 0) {
    throw new Error('Izaberite važeću kategoriju.');
  }
  const odgovor = await zahtev('/api/prijave', {
    method: 'POST',
    headers: { ...zaglavlja, 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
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
