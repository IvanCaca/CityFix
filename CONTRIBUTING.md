# Pravila rada u timu (EN-01)

## Grane (branching)

- `main` – uvek ispravna verzija koja radi. **Ne radi se direktno na njoj.**
- Za svaku karticu sa Trella pravi se posebna grana:

```
feature/US-01-registracija
feature/US-16-prijava-na-sistem
enabler/EN-02-model-baze
fix/US-02-validacija-lokacije
```

## Tok rada za jednu karticu

1. Prevucite karticu u **In Progress** i dodelite je sebi.
2. Povucite najnoviji `main` i napravite granu:
   ```bash
   git checkout main
   git pull
   git checkout -b feature/US-01-registracija
   ```
3. Radite i pravite commit-ove (pravila ispod).
4. Pošaljite granu i otvorite **Pull Request** ka `main`:
   ```bash
   git push -u origin feature/US-01-registracija
   ```
5. Prevucite karticu u **Testing**. Bar **jedan drugi član tima** pregleda PR i proveri kriterijume prihvatanja.
6. Posle odobrenja PR se spaja u `main`, a kartica ide u **Done**.

## Commit poruke

Format: `ID: kratak opis šta je urađeno`

```
US-01: dodata forma za registraciju
US-01: validacija e-mail adrese i jedinstvenog korisničkog imena
EN-02: dodata tabela istorija_statusa
```

## Definition of Done

Kartica sme u **Done** kada:

- [ ] su svi zadaci i kriterijumi prihvatanja na kartici štiklirani,
- [ ] aplikacija se pokreće bez grešaka (`npm run dev` u `server` i `client`),
- [ ] je funkcionalnost ručno testirana u browseru,
- [ ] je drugi član tima pregledao kod (Pull Request),
- [ ] je grana spojena u `main`.

## Izmena baze

Ako menjate `server/src/db/schema.sql`:
1. Napišite to u opisu Pull Requesta.
2. Posle spajanja svi članovi pokreću `npm run db:reset` u folderu `server`.
