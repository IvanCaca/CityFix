const kategorije = ['Oštećeni putevi i trotoari', 'Javna rasveta', 'Otpad', 'Urbana oprema']
  .map((naziv, i) => ({ id: i + 1, naziv }));

const prijave = [
  [101, 'Rupa na kolovozu', 1, 'Korzo 12', 'NA_CEKANJU', 'Pored pešačkog prelaza je duboka rupa. Nakon kiše se ne vidi od vode.'],
  [102, 'Ne radi ulična svetiljka', 2, 'Matije Gupca 5', 'NA_CEKANJU', 'Svetiljka ispred broja 5 ne radi već nedelju dana.'],
  [103, 'Otpad pored pruge', 3, 'Segedinski put bb', 'U_OBRADI', 'Pored pruge je odložen građevinski otpad.'],
  [104, 'Polomljena klupa', 4, 'Park Ferenca Rajhla', 'RESENA', 'Na klupi nedostaju dve daske.'],
  [105, 'Prepun kontejner', 3, 'Prozivka', 'PRIHVACENA', 'Otpad se prosipa na trotoar.'],
  [106, 'Oštećen trotoar', 1, null, 'NA_CEKANJU', 'Ploče su se podigle i otežavaju prolaz kolicima.'],
  [107, 'Oštećena ograda', 4, 'Dudova šuma', 'ODBIJENA', 'Ograda je oštećena na ulazu.'],
].map(([id, naslov, k, adresa, status, opis], i) => ({
  id, naslov, kategorija: kategorije[k - 1], adresa, status, opis,
  kreirana: '2026-12-0' + (i + 1) + ' 10:00:00',
  lat: adresa ? null : 46.1, lng: adresa ? null : 19.66,
}));

// Promene žive samo u memoriji ove stranice, do ponovnog učitavanja.
const prihvatanja = [];
const sluzbe = [
  { id: 1, naziv: 'Javna rasveta', opis: 'Održavanje uličnog osvetljenja' },
  { id: 2, naziv: 'Putevi', opis: 'Kolovozi i trotoari' },
  { id: 3, naziv: 'Čistoća i zelenilo', opis: 'Otpad i javne zelene površine' },
];

export async function simulirajDodelu(id, sluzbaId, scenario) {
  await new Promise(resolve => setTimeout(resolve, scenario === 'sporo' ? 3000 : 450));
  const indeks = prijave.findIndex(p => p.id === id);
  const prijava = prijave[indeks];
  const izbor = sluzbe.find(s => s.id === sluzbaId);
  if (!prijava || !izbor) throw new Error('Proverite prijavu i izbor službe.');
  if (prijava.status === 'ODBIJENA') throw new Error('Odbijenoj prijavi se ne može dodeliti služba.');
  if (scenario === 'dodela') throw new Error('Simulirana greška. Dodela nije promenjena.');
  if (prijava.sluzba?.id === sluzbaId) return prijava;
  const vreme = new Date().toISOString();
  prijave[indeks] = {
    ...prijava, izmenjena: vreme,
    sluzba: { id: izbor.id, naziv: izbor.naziv, dodeljena: vreme },
  };
  return prijave[indeks];
}

export async function simulirajPromenu(id, telo, scenario) {
  await new Promise(resolve => setTimeout(resolve, scenario === 'sporo' ? 3000 : 450));
  if (scenario === 'izmena') throw new Error('Simulirana greška servera. Status je ostao isti.');
  const indeks = prijave.findIndex(p => p.id === id);
  if (indeks < 0) throw new Error('Probna prijava nije pronađena.');
  const izmenjena = new Date().toISOString();
  prijave[indeks] = {
    ...prijave[indeks], status: telo.status, razlogOdbijanja: telo.razlog ?? null, izmenjena,
  };
  if (telo.status === 'PRIHVACENA') prihvatanja.push(izmenjena.slice(0, 10));
  return prijave[indeks];
}

export function probniOdgovor(putanja, scenario) {
  const [ruta, upit] = putanja.split('?');
  const lista = scenario === 'prazno' ? [] : prijave;
  if (ruta === '/api/kategorije') return kategorije;
  if (ruta === '/api/sluzbe') {
    if (scenario === 'sluzbe') throw new Error('Simulirana greška pri učitavanju službi.');
    return sluzbe;
  }
  if (ruta === '/api/prijave/brojaci') {
    const danas = new Date().toISOString().slice(0, 10);
    return {
      naCekanju: lista.filter(p => p.status === 'NA_CEKANJU').length,
      prihvaceneDanas: lista.length ? prihvatanja.filter(d => d === danas).length : 0,
      uObradi: lista.filter(p => p.status === 'U_OBRADI').length,
    };
  }
  if (ruta !== '/api/prijave') {
    if (scenario === 'detalji') throw new Error('Probna greška pri otvaranju detalja.');
    return lista.find(p => ruta === '/api/prijave/' + p.id);
  }
  if (scenario === 'greska') throw new Error('Probna greška pri učitavanju liste.');
  const parametri = new URLSearchParams(upit);
  const status = parametri.get('status');
  const kategorija = parametri.get('kategorijaId');
  return lista.filter(p =>
    (!status || status === p.status) &&
    (!kategorija || Number(kategorija) === p.kategorija.id));
}
