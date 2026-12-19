// Primeri za ?us04. Bez mrežnih zahteva i bez pristupa podacima naloga.
const primeri = [
  [1, 'Rupa na kolovozu', 'Oštećeni putevi i trotoari', 'Korzo 12', 'NA_CEKANJU', '08.12.2026'],
  [2, 'Ne radi ulična svetiljka', 'Neispravna ulična rasveta', 'Matije Gupca 5', 'PRIHVACENA', '05.12.2026'],
  [3, 'Divlja deponija kod pruge', 'Divlje deponije', 'Segedinski put bb', 'U_OBRADI', '01.12.2026'],
  [4, 'Polomljena klupa u parku', 'Oštećena urbana oprema', 'Park Ferenca Rajhla', 'RESENA', '20.11.2026'],
  [5, 'Nepokošena trava', 'Neuređene javne površine', 'Prozivka', 'ODBIJENA', '14.11.2026'],
  [6, 'Oštećen pešački prelaz', 'Oštećeni putevi i trotoari', 'Ive Lole Ribara 3', 'RESENA', '08.11.2026'],
];

export function probnePrijave(scenario, osvezeno, status) {
  if (scenario === 'greska') throw new Error('Probna greška pri učitavanju prijava.');
  if (scenario === 'prazno') return [];
  return primeri.map(([id, naslov, kategorija, lokacija, stanje, datum]) => ({
    id, naslov, kategorija, lokacija, datum,
    status: scenario === 'promena' && osvezeno && id === 1 ? 'PRIHVACENA' : stanje,
  })).filter(p => !status || p.status === status);
}
