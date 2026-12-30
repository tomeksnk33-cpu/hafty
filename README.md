# Baza haftów

Archiwum wykonanych haftów: realizacje ze zdjęciami, klienci, katalog nici,
wyszukiwarka, podsumowania i dziennik pracy pracowników. Dostęp mają tylko
zalogowane osoby, każda na własnym koncie.

W tej samej aplikacji działają też **Trasa pralni** (`/pralnia`),
**Rejestrator czasu pracy** (`/rejestrator`) i **Lista Obecności Brzozów**
(`/obecnosc`). Po zalogowaniu pojawia się ekran
wyboru z aplikacjami, do których konto ma dostęp. Wszystkie części korzystają
z jednej bazy PostgreSQL i tych samych kont pracowników.

## Zlecenia od klientów haftów

Klient z bazy haftów może dostać własne konto i sam składać zlecenia.

- Konto zakłada osoba zarządzająca haftami na karcie klienta (**Klienci → klient →
  Konto do składania zleceń**): login i hasło, które przekazuje klientowi. Tam też
  zmienia się hasło i blokuje konto. Konta klientów nie ma na liście pracowników.
- Klient loguje się na tej samej stronie logowania i trafia od razu do
  **Moje zlecenia** (`/moje-zlecenia`). Nie ma dostępu do żadnej aplikacji
  pracowników — sprawdza to serwer (`lib/auth.ts`, konto z `clientId`).
- Zlecenie: najpierw asortyment ze zdjęciami (do 10), potem dowolnie wiele logo —
  każde z rodzajem (haft albo DTF), miejscem (plecy, przód lewy, przód prawy, rękaw
  albo inne), opisem i własnymi zdjęciami wzoru (do 5, osobno od zdjęć
  asortymentu); na końcu ilość i uwagi. Logo są w tabelach `OrderLogo`
  i `OrderTemplateLogo`, ich zdjęcia w `OrderLogoPhoto` i `OrderTemplateLogoPhoto`. Klient widzi
  tylko swoje zlecenia i ich etap; może wycofać zlecenie, dopóki jest „Nowe”.
- Pracownicy bazy haftów mają zakładkę **Zlecenia**: lista z filtrem etapu,
  szczegóły ze zdjęciami i zmiana etapu (Nowe, W realizacji, Gotowe, Anulowane).
  Usunąć zlecenie może osoba zarządzająca haftami.
- **Szablony zleceń**: na karcie klienta (sekcja „Szablony zleceń”) pracownik
  przygotowuje gotowe zlecenia — asortyment ze zdjęciami, logo (rodzaj i miejsce
  każdego) i opis. Klient widzi je jako kafelki „Zamów z szablonu” i podaje tylko ilość.
  Klient może też sam tworzyć, zmieniać i usuwać swoje szablony (zakładka
  **Szablony** w „Moje zlecenia”) albo zapisać złożone zlecenie jako szablon
  („Zapisz jako szablon”).
  Nad szablonami jest wyszukiwarka (nazwa, asortyment, rodzaj, umiejscowienie,
  opis; bez polskich znaków też działa).
  Zlecenie kopiuje dane szablonu w chwili zamówienia (zmiana szablonu nie zmienia
  złożonych zleceń); zdjęcia są wspólne i plik znika dopiero, gdy nie używa go już
  żaden szablon ani zlecenie.
- O nowym zleceniu idzie mail na `MAIL_TO` (te same zmienne `SMTP_*` co pralnia).
- Dane: tabele `EmbroideryOrder` i `OrderPhoto`, zdjęcia w Vercel Blob w folderze `zlecenia/`.

## STREET AUTONOMY

Kolekcje ubrań z logo (`/street-autonomy`), dla kont z uprawnieniem „STREET AUTONOMY”.

- **Modele** i **Logo**: obrazek z nazwą (`StreetModel`, `StreetLogo`). Pusty margines
  wokół logo jest obcinany w przeglądarce, bo odległości mierzy się od krawędzi logo.
  Obrazka użytego w kolekcji nie da się usunąć.
- **Kolekcje**: kreator nazwa → model → logo → umiejscowienie → wymiary → podsumowanie.
  Na modelu może być kilka logo, każde z wymiarem w cm (jednym albo osobnym dla
  rozmiarów ubrania) i odległościami: punkt na ubraniu, punkt na logo i centymetry.
- Karta kolekcji to instrukcja dla wykonawcy: rysunek z liniami wymiarowymi i tabele,
  po jednym modelu na stronę wydruku. Kreator i karta rysują tym samym
  `components/street/placement-graphics.tsx`.
- **Zlecenia produkcyjne** (`StreetOrder`): kreator kolekcja → model → rozmiary i ilości →
  podsumowanie; modele mogą być z różnych kolekcji. PDF (`lib/street/order-pdf.ts`) z tabelą ilości i kartą każdego modelu
  zapisuje się w magazynie i idzie mailem (`SMTP_*`) na podany adres; z listy zleceń można
  go pobrać i wysłać ponownie. Rozmiary bez wymiaru logo w kolekcji są niedostępne.
- **Realizacja**: na karcie zlecenia każdy rozmiar oznacza się osobno jako zrealizowany
  (`StreetOrderLine.doneAt`), a pod spodem są uwagi do realizacji (`StreetOrder.workNotes`).
- **Konta tylko do STREET AUTONOMY** (`User.streetRole`, w formularzu pracownika pole „Rola”):
  Właściciel SA (wszystko), Pracownik SA (tworzy zlecenia, oznacza realizację, wpisuje uwagi),
  Wykonawca SA (tworzy i zmienia kolekcje, zlecenia tylko ogląda). Uprawnienia ról są
  w `lib/street/access.ts`, a sprawdza je każda strona i akcja (`requireStreetAutonomyUser`).
- Pliki w Vercel Blob w folderze `street-autonomy/`.

## Trasa pralni

Aplikacja w telefonie do zapisywania głosem, co zostało zrobione u klientów na trasie.

1. Pracownik mówi nazwę klienta. Aplikacja odpowiada „OK” albo „Brak klienta”.
2. Mówi asortyment i ilość, np. „prześcieradła 20, ręczniki 15”. Aplikacja powtarza, co zapisała.
3. „Następny klient” przechodzi do kolejnego klienta, „cofnij” usuwa ostatni wpis.
4. „Koniec trasy” wysyła mail z podsumowaniem (każdy klient osobno i suma całej trasy).

Asortyment liczy się w sztukach, w kilogramach albo w sztukach i kilogramach
naraz (ustawienie przy pozycji w zakładce Asortyment; przy tej ostatniej
pracownik mówi np. „ręczniki 20 sztuk 8 kilo”). Kilogramy można podać z przecinkiem („pościel 12,5 kilo”)
albo z „pół” / „półtora”. Administrator ma zakładkę **Grafik**: kalendarz
miesiąca osobno dla każdego klienta z wykazem dostaw każdego dnia, podsumowanie
klienta i wszystkich klientów w miesiącu oraz eksport CSV.

- Klienci i asortyment pralni (z „innymi nazwami” do rozpoznawania mowy) oraz
  zakończone trasy są w bazie, w tabelach `LaundryCatalogEntry`, `LaundryRoute`
  i `LaundryRouteEntry`. To osobna lista od klientów haftów. Zmieniać ją może tylko
  administrator; zwykły pracownik pralni widzi tylko zakładki Trasa i Ustawienia.
- Pracownik loguje się swoim kontem; jego imię z konta trafia do maila. Nie ma już PIN-u.
- Bieżąca trasa jest zapisywana w telefonie, więc brak zasięgu (albo wygaśnięcie
  sesji) nic nie psuje: niewysłana trasa czeka i wysyła się sama, gdy wróci
  internet albo po ponownym zalogowaniu.
- Rozpoznawanie mowy działa w Chrome na Androidzie i w Safari na iPhonie. Na
  telefonie otwórz `/pralnia` i wybierz w menu przeglądarki **Dodaj do ekranu głównego**.
- Kod: interfejs w `public/pralnia/` (czysty JS), API w `src/app/api/pralnia/`,
  mail w `src/lib/pralnia/`.

## Rejestrator czasu pracy

Pod `/rejestrator`: rozpoznawanie twarzy kamerą (np. tablet przy drzwiach),
wejścia, wyjścia i przerwy, lista obecności, prace z normami i zatwierdzaniem,
raport dnia mailem (z CSV) i eksport CSV.

- Dostęp: konto z zaznaczonym „Rejestrator czasu pracy”. Na tablet przy
  drzwiach najlepiej założyć osobne konto z dostępem tylko do rejestratora.
- Pracowników z wzorcami twarzy, prace i normy oraz ustawienia raportu
  zmienia się w **trybie kierownika** (hasło kierownika ustawiane przy
  pierwszej takiej czynności, ważne 5 minut od ostatniej czynności).
  Zapomniane hasło kierownika: usuń wiersz `admin` z tabeli `RcpSetting`.
- Dane są w tabelach `RcpPerson`, `RcpTask`, `RcpPunch`, `RcpWork`,
  `RcpRecognition`, `RcpSetting` i `RcpVersion`. Urządzenia co 8 sekund
  sprawdzają numery wersji i pobierają tylko to, co się zmieniło.
- Raport wysyła o ustawionej godzinie pierwsze otwarte urządzenie, a jeśli
  żadne nie jest otwarte — Vercel Cron (`vercel.json`, codziennie 15:00 UTC).
  Raport nie wyjdzie dwa razy tego samego dnia. Używa tych samych zmiennych
  `SMTP_*` co trasa pralni; opcjonalnie `SMTP_SECURITY` (`ssl`, `starttls`,
  `brak`) i `CRON_SECRET`.
- Kod: interfejs w `public/rejestrator/` (czysty JS, `core.js` wspólny z
  serwerem), API w `src/app/api/rejestrator/`, logika w `src/lib/rejestrator/`.
- Wzorce twarzy to dane biometryczne (RODO, art. 9): potrzebna dobrowolna zgoda
  pracowników i możliwość innej metody rejestracji. Zapisywane są tylko wektory
  cech twarzy, nie zdjęcia. Biblioteka: @vladmandic/face-api (MIT,
  `public/rejestrator/LICENSE-face-api.txt`).

## Lista Obecności Brzozów

Pod `/obecnosc`: jedno urządzenie w zakładzie (telefon lub tablet) słucha zdań
„Nazywam się Jan Kowalski, rozpoczynam pracę” i „…, kończę pracę”. Rozpoznaje
osobę z listy po imieniu i nazwisku, mówi, kogo rozpoznało, zapisuje godzinę
serwera i wysyła mail (te same zmienne `SMTP_*` i `MAIL_TO` co trasa pralni).

- Dostęp: konto z zaznaczonym „Lista Obecności Brzozów” (domyślnie wyłączone).
  Na urządzenie w zakładzie najlepiej założyć osobne konto tylko z tą aplikacją.
- Administrator widzi dodatkowo zakładki **Grafik** (kalendarz miesiąca z
  godzinami każdego dnia, szczegóły dnia, poprawki i ręczne wpisy, podsumowanie
  miesiąca) oraz **Pracownicy** (lista osób i inne formy imion).
- Osoby na liście nie muszą mieć kont. Dane są w tabelach `AttendancePerson`
  i `AttendanceShift`. Kod: `public/obecnosc/`, `src/app/api/obecnosc/`,
  `src/lib/obecnosc/`.

Mail wymaga zmiennych środowiskowych (patrz `.env.example`):

| Zmienna | Co wpisać |
|---|---|
| `MAIL_TO` | `tomasz@gtm-bukowski.pl` (kilka adresów po przecinku) |
| `SMTP_HOST` | serwer poczty wychodzącej, np. z panelu hostingu domeny |
| `SMTP_PORT` | zwykle `465` |
| `SMTP_USER` | login skrzynki, z której idą maile, np. `trasy@gtm-bukowski.pl` |
| `SMTP_PASS` | hasło tej skrzynki |
| `MAIL_FROM` | opcjonalnie nadawca, domyślnie `SMTP_USER` |
| `SMS_WEBHOOK_TOKEN` | pralnia: tajny klucz adresu `/api/pralnia/sms?token=…`, na który bramka SMS (np. SMSAPI.pl) przekazuje SMS-y od klientów; puste = odbiór SMS wyłączony |

**Stanowisko dotykowe: przycisk ⏻ „Wyłącz komputer”.** Strona `/kiosk` (bez
logowania) prowadzi przez instalację małego programu na komputerze z monitorem
(`public/kiosk/wylacz-komputer.ps1` dla Windows, instalator
`zainstaluj-wylaczanie.cmd`; `wylacz-komputer.py` dla Linuksa). Program słucha tylko
na `127.0.0.1:47800` i wyłącza komputer na `POST /wylacz` z nagłówkiem Origin
aplikacji. Przycisk (`public/kiosk/wylacz.js`, wczytywany w `layout.tsx` i w
statycznych aplikacjach) pokazuje się tylko w przeglądarce, w której włączono go na
`/kiosk` (albo `?kiosk=1`; `?kiosk=0` wyłącza).

**Zgłoszenia odbioru prania (pralnia).** Lista „Do odebrania” w zakładce Trasa:
SMS od klienta (rozpoznanego po numerze z pola „Telefony” w zakładce Klienci)
albo zgłoszenie dodane ręcznie. Każdy pracownik pralni widzi, dodaje i odhacza
zgłoszenia; usuwa je administrator. Przy SMS-ie wychodzi też mail na `MAIL_TO`.
Tabela `LaundryPickup`, kod: `src/app/api/pralnia/odbiory/`, `src/app/api/pralnia/sms/`.

## Co jest w środku

- **Realizacje** — nazwa, data wykonania, klient, typ produktu, wymiary,
  liczba ściegów, ilość sztuk, cena, zdjęcia, plik maszynowy (.dst/.pes/…),
  użyte nici i notatki.
- **Klienci** — kartoteka plus strona podsumowania: liczba realizacji, sztuki,
  suma kwot, okres współpracy i najczęściej używane nici.
- **Katalog nici** — producent + numer (unikalne), nazwa koloru, podgląd
  koloru; przy każdej nici lista realizacji, w których jej użyto.
- **Nici oznaczone na zdjęciu** — do realizacji można przypiąć dowolnie wiele
  nici i wskazać klikiem, w którym miejscu zdjęcia której użyto. Nici dostają
  numery 1, 2, 3…, te same na znacznikach i na liście pod zdjęciem, a najechanie
  na nić podświetla jej znaczniki. Rozwiązuje to problem nici o zbliżonych
  kolorach, nierozróżnialnych na fotografii.
- **Historia z wyszukiwarką** — jedna fraza przeszukuje nazwy realizacji,
  klientów i nici; do tego filtry po kliencie, nici, typie produktu i zakresie dat.
- **Podsumowanie miesięczne** — wartość, liczba realizacji i sztuk w rozbiciu na
  miesiące wybranego roku, z przejściem z każdego miesiąca do przefiltrowanej
  historii. Realizacje bez ceny są liczone, ale nie wchodzą do kwoty i strona
  wprost to sygnalizuje.
- **Konta i uprawnienia** — każdy loguje się swoim loginem i hasłem (zob. niżej).
- **Dziennik pracy** — pracownik wpisuje, którego dnia przy której realizacji
  pracował i ile sztuk zrobił. Wpisy może dodawać i poprawiać przez 7 dni
  (liczone razem z dzisiejszym, w czasie warszawskim); starsze zmienia tylko
  administrator.
- **Rozliczenia** (administrator) — tabela „pracownik × dzień" dla wybranego
  miesiąca, a po kliknięciu nazwiska pełna lista wpisów z możliwością poprawiania
  i dodawania wpisów za pracownika.

### Role

| | Pracownik | Pracownik z uprawnieniem do haftów | Administrator |
|---|:---:|:---:|:---:|
| Własny dziennik pracy | ✓ | ✓ | ✓ |
| Przeglądanie realizacji i nici | ✓ | ✓ | ✓ |
| Ceny, wartości, podsumowania | | | ✓ |
| Dodawanie i edycja haftów, klientów, nici | | ✓ | ✓ |
| Rozliczenia, konta pracowników | | | ✓ |

Przy każdym koncie administrator zaznacza też **dostęp do aplikacji**: Baza
haftów, Trasa pralni albo obie. Osoba bez dostępu do haftów (np. kierowca
pralni) po zalogowaniu trafia od razu do trasy pralni i nie wejdzie na żadną
stronę haftów; osoba bez dostępu do pralni nie dostanie danych pralni.
Administrator ma zawsze dostęp do obu.

Uprawnienia sprawdza serwer w każdej stronie, akcji i endpoincie — ukrycie
przycisku w menu to tylko wygoda, nie zabezpieczenie. Osoba z uprawnieniem do
haftów nie widzi pola ceny, a jej edycja haftu **nie nadpisuje** ceny ustawionej
przez administratora. Konta się nie usuwa, tylko wyłącza (wpisy zostają), a
wyłączenie działa od razu — także na już zalogowaną osobę.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind 4 · Prisma 7 + PostgreSQL ·
Vercel Blob na pliki · sesja na podpisanym ciasteczku (jose).

## Uruchomienie lokalne

Wymagany Node.js 20.9+ i PostgreSQL.

```bash
npm install
```

Skopiuj `.env.example` do `.env` i uzupełnij:

- `DATABASE_URL` — adres bazy.
- `SESSION_SECRET` — losowy ciąg (min. 32 znaki).
- `APP_PASSWORD_HASH` — wynik `npm run haslo "twoje-haslo"`. Służy **tylko do
  pierwszego logowania** (patrz niżej); potem hasła są w bazie.
- `ADMIN_LOGIN` — opcjonalnie, login pierwszego administratora (domyślnie `admin`).
- `BLOB_STORE_ID` i `BLOB_READ_WRITE_TOKEN` — zostaw puste lokalnie.

Zastosuj schemat i wystartuj:

```bash
npx prisma migrate deploy
```

```bash
npm run dev
```

Aplikacja stoi na http://localhost:3000.

### Pierwsze logowanie i zapomniane hasło administratora

Loginem `admin` (albo `ADMIN_LOGIN`) i hasłem, z którego powstał
`APP_PASSWORD_HASH`, można się zawsze zalogować, dopóki ta zmienna jest ustawiona:

- jeśli konta `admin` nie ma, zostaje założone jako administrator,
- jeśli jest (np. zapomniane hasło), dostaje to hasło, zostaje włączone i ma rolę administratora.

Po zalogowaniu zmień hasło w **Moje konto** (kliknij swoje imię w nagłówku) i
**usuń `APP_PASSWORD_HASH` z ustawień Vercel**, żeby nie zostawiać drugiego
hasła do konta administratora. Pozostałe konta zakładasz w zakładce **Pracownicy**.

### Skrypty

| Polecenie | Do czego |
|---|---|
| `npm run dev` | serwer deweloperski |
| `npm run build` | `prisma generate` + `prisma migrate deploy` + build produkcyjny |
| `npm run db:migrate` | nowa migracja po zmianie `prisma/schema.prisma` |
| `npm run db:studio` | podgląd i edycja danych w przeglądarce |
| `npm run haslo "..."` | wygenerowanie nowego `APP_PASSWORD_HASH` |
| `npm run typecheck` | kontrola typów |

### Gdzie lądują pliki

Bez podłączonego Vercel Blob zdjęcia i pliki projektów zapisują się w
`public/uploads` (katalog jest w `.gitignore`) — dzięki temu całą aplikację
można przetestować bez konta w chmurze. Gdy ustawiony jest `BLOB_STORE_ID` (albo
starszy `BLOB_READ_WRITE_TOKEN`), ten sam kod zapisuje do Vercel Blob. Logika siedzi w [`src/lib/storage.ts`](src/lib/storage.ts).

Zdjęcia są zmniejszane w przeglądarce do 2000 px przed wysyłką
([`src/lib/resize-image.ts`](src/lib/resize-image.ts)), więc można wgrywać je
prosto z telefonu i nie zapychać darmowego limitu magazynu.

## Wdrożenie na Vercel

1. Wypchnij repozytorium na GitHub.
2. **Neon** — załóż bazę i skopiuj connection string.
3. **Vercel** — zaimportuj repozytorium (framework wykryje się sam).
4. W ustawieniach projektu na Vercel dodaj zmienne środowiskowe:
   - `DATABASE_URL` — z Neona,
   - `SESSION_SECRET` — **inny niż lokalny**,
   - `APP_PASSWORD_HASH` — z `npm run haslo`,
   - `SHADOW_DATABASE_URL` **pomiń** — jest potrzebny tylko lokalnie.
   - `MAIL_TO`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` — dla maili
     z trasy pralni (zob. wyżej).
5. Storage → Blob → utwórz **prywatny** store i połącz z projektem. Vercel sam
   ustawi `BLOB_STORE_ID`; token nie jest potrzebny (logowanie OIDC).
6. Deploy. Komenda builda sama zastosuje migracje na bazie Neona.

Po wdrożeniu zaloguj się jako `admin` dotychczasowym hasłem, od razu zmień je w
**Moje konto** i załóż konta pracownikom. Zmiana hasła w bazie nie wymaga już
redeployu ani ruszania zmiennych w Vercel.

Migracje dodające konta i dziennik pracy są addytywne (nowe tabele) — nie
zmieniają istniejących danych: realizacji, klientów ani katalogu nici.

## Uwagi

- Pliki w Vercel Blob są prywatne. Podaje je trasa `/pliki/...` po sprawdzeniu
  logowania i uprawnień, dlatego mail o zleceniu zawiera linki, a nie obrazki.
- Po zmianie hasła przez administratora albo przez samą osobę **inne jej sesje
  nie wygasają** — działają do wylogowania albo 30 dni. Wyłączenie konta
  natomiast przerywa dostęp natychmiast.
- Po błędnym haśle odpowiedź jest tylko opóźniana o ułamek sekundy; na serverless
  nie ma tu pełnego limitu prób.
- Usunięcie klienta **nie kasuje** jego realizacji — tracą tylko przypisanie.
  Usunięcie realizacji kasuje jej zdjęcia i pliki także z magazynu.
- Pliki wgrane w formularzu, który nigdy nie został zapisany, zostają
  w magazynie jako sieroty. Przy tej skali to pomijalne.
- Kwoty trzymane są w bazie jako liczby całkowite w groszach (`unitPriceGr`),
  żeby uniknąć błędów zaokrągleń przy sumowaniu.
