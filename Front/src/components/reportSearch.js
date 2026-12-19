export function zaPretragu(tekst) {
  // Đ se ne rastavlja na osnovno slovo i dijakritik pri NFD normalizaciji.
  return tekst.toLowerCase().replaceAll('đ', 'dj').normalize('NFD').replace(/\p{M}/gu, '');
}

export function pretraziPristigle(prijave, upit) {
  const tekst = zaPretragu(upit.trim());
  if (!tekst) return prijave;
  const broj = tekst.match(/^#?(\d+)$/);
  return prijave.filter(p =>
    zaPretragu(p.naslov).includes(tekst) ||
    zaPretragu(p.adresa ?? '').includes(tekst) ||
    (broj && p.id === Number(broj[1])));
}
