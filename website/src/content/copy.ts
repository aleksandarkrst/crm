// Site copy in English and Serbian (Latin script). English follows the approved canvas design
// "pultly.com, redesigned" (section 19b); Serbian is Dev's draft, approved at the local check.
// Serbian must have exactly the same keys as English; TypeScript checks it.

const en = {
  langLabel: 'Language', menu: 'Menu', mainNav: 'Main',
  navProduct: 'Product', navHow: 'How it works', navModules: 'Modules', navTeam: 'Team', navBlog: 'Blog',
  demoCta: 'Book a demo',
  // /demo, where every Book a demo button leads: cal.com's booking calendar.
  callTitle: 'Book a call', callMetaTitle: 'Book a call · Pultly',
  callMetaDescription: 'Pick a time for a 30-minute video call with the founders of Pultly. We show you what works today and talk through whether it fits your team.',
  callLoading: 'Loading the calendar…', callSlow: 'Calendar not showing? Book on', callFailed: 'The calendar could not load here. Book on',

  eyebrow: 'One pult for the whole business', h1: 'One pult for',
  // The hero's last word, changing every 2.4 s in this order (as on the earlier pultly.com).
  h1Words: ['sales.', 'planning.', 'projects.', 'people.', 'reporting.'],
  heroSub: 'Pultly is one workspace for small and mid-sized businesses. CRM, projects, timesheets, time off and your team already share one screen. Organizational assessment and business planning follow.',
  heroAlt: 'The CRM Overview in Pultly: open pipeline, weighted pipeline, won and stalled opportunities, and the pipeline funnel',
  lateLabel: 'Late', lateTask: 'Send pricing for three depots', lateMeta: 'Kestrel Logistics, 1 day late',
  wonLabel: 'Won this month', wonValue: '€3.6k',
  openLabel: 'Open pipeline', openValue: '€47.7k', openNote: '4 open opportunities',

  howCaps: 'How it works',
  salesTitle: 'From first contact to signed deal, in one place.',
  salesSteps: [
    { t: 'Add an opportunity', d: 'Enter an opportunity or import a CSV file. It moves through your funnel’s stages, left to right.', alt: 'Pipeline in Pultly: opportunities as cards in their stages' },
    { t: 'Today fills itself', d: 'Each opportunity brings its next step, plus the tasks you add. In the morning you see what is due.', alt: 'Today in Pultly: late and due tasks from every opportunity' },
    { t: 'The pult shows the whole picture', d: 'Open pipeline, the funnel and stalled opportunities on one screen, built from what you already track.', alt: 'Overview in Pultly: open pipeline, won and stalled' },
  ],
  chainTitle: 'From signed deal to logged hours, in one place.',
  chainSub: 'Five modules that already work together. The same companies, people and data, from the first call to the last hour on the project.',
  stepWord: 'Step',
  chain: [
    { t: 'Win the deal', d: 'Every opportunity moves through your pipeline with a next step, so nothing goes quiet.', mods: ['CRM'] },
    { t: 'Turn it into work', d: 'A won opportunity becomes a project with tasks, work orders and a team.', mods: ['Projects'] },
    { t: 'Log the hours', d: 'The team logs weekly hours on tasks and projects, and managers approve them.', mods: ['Timesheet'] },
    { t: 'Know who is in', d: 'The org chart, vacation and sick leave, and who is in today.', mods: ['Employees', 'Time off'] },
  ],

  modCaps: 'Modules', modTitle: 'What works today, and what comes next.',
  modSub: 'Every module shares the same companies, people and data. Nothing is copied twice.',
  homeAlt: 'The Pultly home screen with the CRM, Projects, Employees, Timesheet and Time off modules',
  available: 'Available', comingNext: 'Coming next',
  mods: [
    { name: 'CRM', d: 'Pipeline, companies, contacts, products and meetings. Import from Excel.' },
    { name: 'Projects', d: 'A won opportunity becomes a project with tasks, work orders and a team.' },
    { name: 'Employees', d: 'The team, the org chart and who is in today.' },
    { name: 'Timesheet', d: 'Weekly hours on tasks and projects, approved by managers.' },
    { name: 'Time off', d: 'Vacation, sick leave and balances, with approvals.' },
    { name: 'Organizational assessment', d: 'Where your firm stands today: processes, roles and responsibilities.' },
    { name: 'Business planning', d: 'The year’s plan for revenue, costs and initiatives, in one place.' },
  ],
  askTitle: 'See it on your own firm', askBody: '30 minutes with the founders, on a video call.',

  // Import from Excel: only what the CRM import does today (CSV; companies, contacts, opportunities;
  // up to 5,000 rows and 2 MB per file; columns matched before anything is saved).
  importCaps: 'Import from Excel', importTitle: 'Your spreadsheet becomes a CRM in one afternoon.',
  importSub: 'Save the sheet from Excel as CSV and import companies, contacts and opportunities. Pultly shows you which columns match which fields before it writes anything.',
  importChecks: [
    'Companies, contacts and opportunities, from a CSV file',
    'You check the column matches before anything is saved',
    'Up to 5,000 rows and 2 MB per file',
  ],
  importHelp: 'Moving over from Excel? The founders help you bring your data across.',
  importFile: 'customers-2026.csv', importCols: ['Company', 'Tax ID', 'Contact'],
  importAlt: 'Companies in Pultly after the import',

  forCaps: 'Who it’s for', forTitle: 'For firms of 30 to 50 people.',
  forSub: 'Big enough that one spreadsheet no longer holds the firm. Small enough to have no IT department. Sales in one sheet, hours in another, time off in emails: in Pultly they are the same companies, the same people, the same data.',
  swaps: [
    { from: 'Sales spreadsheet', to: 'Pipeline' }, { from: 'To-do app', to: 'Today' }, { from: 'Contacts in your phone', to: 'Companies' },
    { from: 'Hours in Excel', to: 'Timesheet' }, { from: 'Vacation requests by email', to: 'Time off' }, { from: 'Who works where, in a document', to: 'Employees' },
  ],
  pains: [
    { t: 'Sales live in a spreadsheet', d: 'Nobody sees which deal is late or who should call whom. In Pultly every opportunity has its next step.' },
    { t: 'Work is spread over five tools', d: 'Sales in one sheet, hours in another, time off in emails. In Pultly they share the same companies and people.' },
    { t: 'Hours and time off go by email', d: 'Timesheets and vacation requests go back and forth. In Pultly the team enters them and managers approve them in one place.' },
  ],

  bandCaps: '30 minutes', bandTitle: 'See Pultly on your own firm.',
  bandSub: 'A short video call with the founders. We show you what works today and talk through whether it fits how your team works.',
  bandChecks: ['The CRM, projects, timesheets and time off, live', 'Your questions, answered by the people who build it', 'Free, with no commitment'],

  blogCaps: 'Blog', blogTeaser: 'From the blog', allArticles: 'All articles', read: 'Read article',
  nlTitle: 'One email a month, worth reading.', nlSub: 'Planning, sales and running a firm, plus what is new in Pultly.',
  nlPlaceholder: 'Your email', nlCta: 'Subscribe', nlNote: 'No spam. Unsubscribe with one click.',
  nlDone: 'Almost there! Check your inbox and confirm your email.', nlError: 'That didn’t work. Please try again.',

  blogTitle: 'Blog', blogSub: 'Planning, sales and running a firm, plus news from Pultly.',
  cats: { all: 'All', guides: 'Guides', sales: 'Sales', product: 'Product' }, minRead: 'min read', by: 'Pultly team',
  moreArticles: 'More articles',

  footTag: 'One pult for the whole business: CRM, projects, your team, timesheets and time off.',
  footProduct: 'Product', footCompany: 'Company', footLegal: 'Legal', privacy: 'Privacy policy',

  metaTitle: 'Pultly: one pult for the whole business',
  metaDescription: 'Pultly is one workspace for small and mid-sized businesses: CRM, projects, timesheets, time off and your team on one screen.',
  notFoundTitle: 'Page not found · Pultly', notFoundHeading: 'This page does not exist.', notFoundBody: 'The link may be old or mistyped. Start again from the home page.', notFoundCta: 'Go to the home page'
};

export type Copy = typeof en;

const sr: Copy = {
  langLabel: 'Jezik', menu: 'Meni', mainNav: 'Glavni meni',
  navProduct: 'Proizvod', navHow: 'Kako radi', navModules: 'Moduli', navTeam: 'Tim', navBlog: 'Blog',
  demoCta: 'Zakažite demo',
  callTitle: 'Zakažite poziv', callMetaTitle: 'Zakažite poziv · Pultly',
  callMetaDescription: 'Izaberite termin za 30-minutni video poziv sa osnivačima Pultlyja. Pokažemo šta radi danas i razgovaramo da li odgovara vašem timu.',
  callLoading: 'Učitavamo kalendar…', callSlow: 'Kalendar se ne prikazuje? Zakažite na', callFailed: 'Kalendar ne može da se učita ovde. Zakažite na',

  eyebrow: 'Jedan pult za ceo biznis', h1: 'Jedan pult za',
  h1Words: ['prodaju.', 'planiranje.', 'projekte.', 'ljude.', 'izveštaje.'],
  heroSub: 'Pultly je jedan radni prostor za male i srednje firme. CRM, projekti, timesheet, odsustva i vaš tim već dele jedan ekran. Slede organizaciona procena i poslovno planiranje.',
  heroAlt: 'Pregled CRM-a u Pultlyju: otvoreni levak, ponderisani levak, dobijene i zastale prilike i levak po fazama',
  lateLabel: 'Kasni', lateTask: 'Poslati cene za tri skladišta', lateMeta: 'Kestrel Logistics, kasni 1 dan',
  wonLabel: 'Dobijeno ovog meseca', wonValue: '€3,6k',
  openLabel: 'Otvoreni levak', openValue: '€47,7k', openNote: '4 otvorene prilike',

  howCaps: 'Kako radi',
  salesTitle: 'Od prvog kontakta do potpisanog posla, na jednom mestu.',
  salesSteps: [
    { t: 'Dodajte priliku', d: 'Unesite priliku ili uvezite CSV fajl. Ona prolazi kroz faze vašeg levka, s leva na desno.', alt: 'Levak u Pultlyju: prilike kao kartice u svojim fazama' },
    { t: 'Danas se puni samo', d: 'Svaka prilika donosi svoj sledeći korak, uz zadatke koje dodate. Ujutru vidite šta je na redu.', alt: 'Danas u Pultlyju: zadaci koji kasne i koji su na redu, iz svake prilike' },
    { t: 'Pult pokazuje celu sliku', d: 'Otvoreni levak, faze i zastale prilike na jednom ekranu, iz onoga što već vodite.', alt: 'Pregled u Pultlyju: otvoreni levak, dobijene i zastale prilike' },
  ],
  chainTitle: 'Od potpisanog posla do upisanih sati, na jednom mestu.',
  chainSub: 'Pet modula koji već rade zajedno. Iste firme, isti ljudi i isti podaci, od prvog poziva do poslednjeg sata na projektu.',
  stepWord: 'Korak',
  chain: [
    { t: 'Dobijte posao', d: 'Svaka prilika ide kroz levak sa sledećim korakom, pa ništa ne zastane.', mods: ['CRM'] },
    { t: 'Pretvorite ga u rad', d: 'Dobijena prilika postaje projekat sa zadacima, radnim nalozima i timom.', mods: ['Projekti'] },
    { t: 'Upišite sate', d: 'Tim upisuje nedeljne sate na zadatke i projekte, a rukovodioci ih odobravaju.', mods: ['Timesheet'] },
    { t: 'Znajte ko je tu', d: 'Organizaciona šema, godišnji odmori i bolovanja, i ko je danas na poslu.', mods: ['Zaposleni', 'Odsustva'] },
  ],

  modCaps: 'Moduli', modTitle: 'Šta radi danas, a šta sledi.',
  modSub: 'Svi moduli dele iste firme, ljude i podatke. Ništa se ne kopira dvaput.',
  homeAlt: 'Početni ekran Pultlyja sa modulima CRM, Projekti, Zaposleni, Timesheet i Odsustva',
  available: 'Dostupno', comingNext: 'Uskoro',
  mods: [
    { name: 'CRM', d: 'Levak, firme, kontakti, proizvodi i sastanci. Uvoz iz Excela.' },
    { name: 'Projekti', d: 'Dobijena prilika postaje projekat sa zadacima, radnim nalozima i timom.' },
    { name: 'Zaposleni', d: 'Tim, organizaciona šema i ko je danas na poslu.' },
    { name: 'Timesheet', d: 'Nedeljni sati na zadacima i projektima, uz odobrenje rukovodilaca.' },
    { name: 'Odsustva', d: 'Godišnji odmori, bolovanja i preostali dani, uz odobrenja.' },
    { name: 'Organizaciona procena', d: 'Gde je vaša firma danas: procesi, uloge i odgovornosti.' },
    { name: 'Poslovno planiranje', d: 'Godišnji plan prihoda, troškova i inicijativa, na jednom mestu.' },
  ],
  askTitle: 'Pogledajte ga na svojoj firmi', askBody: '30 minuta sa osnivačima, video pozivom.',

  importCaps: 'Uvoz iz Excela', importTitle: 'Vaša tabela postaje CRM za jedno popodne.',
  importSub: 'Sačuvajte tabelu iz Excela kao CSV i uvezite firme, kontakte i prilike. Pultly vam pokaže koja kolona odgovara kom polju pre nego što išta upiše.',
  importChecks: [
    'Firme, kontakti i prilike, iz CSV fajla',
    'Uparene kolone proverite pre nego što se išta sačuva',
    'Do 5.000 redova i 2 MB po fajlu',
  ],
  importHelp: 'Prelazite sa Excela? Osnivači vam pomažu pri prebacivanju podataka.',
  importFile: 'kupci-2026.csv', importCols: ['Firma', 'PIB', 'Kontakt'],
  importAlt: 'Firme u Pultlyju posle uvoza',

  forCaps: 'Za koga je', forTitle: 'Za firme od 30 do 50 ljudi.',
  forSub: 'Dovoljno velike da jedna tabela više ne drži celu firmu. Dovoljno male da nemaju IT sektor. Prodaja u jednoj tabeli, sati u drugoj, odsustva u mejlovima: u Pultlyju su to iste firme, isti ljudi i isti podaci.',
  swaps: [
    { from: 'Tabela za prodaju', to: 'Levak' }, { from: 'To-do aplikacija', to: 'Danas' }, { from: 'Kontakti u telefonu', to: 'Firme' },
    { from: 'Sati u Excelu', to: 'Timesheet' }, { from: 'Zahtevi za odmor mejlom', to: 'Odsustva' }, { from: 'Ko gde radi, u dokumentu', to: 'Zaposleni' },
  ],
  pains: [
    { t: 'Prodaja živi u tabeli', d: 'Niko ne vidi koji posao kasni ni ko koga treba da pozove. U Pultlyju svaka prilika ima sledeći korak.' },
    { t: 'Posao je raštrkan po pet alata', d: 'Prodaja u jednoj tabeli, sati u drugoj, odsustva u mejlovima. U Pultlyju dele iste firme i iste ljude.' },
    { t: 'Sati i odsustva idu mejlom', d: 'Sati i zahtevi za odmor idu tamo-amo. U Pultlyju ih tim unosi, a rukovodioci odobravaju na jednom mestu.' },
  ],

  bandCaps: '30 minuta', bandTitle: 'Pogledajte Pultly na svojoj firmi.',
  bandSub: 'Kratak video poziv sa osnivačima. Pokažemo šta radi danas i razgovaramo da li odgovara načinu na koji vaš tim radi.',
  bandChecks: ['CRM, projekti, timesheet i odsustva, uživo', 'Na pitanja odgovaraju ljudi koji ga grade', 'Besplatno i bez obaveza'],

  blogCaps: 'Blog', blogTeaser: 'Sa bloga', allArticles: 'Svi članci', read: 'Pročitajte članak',
  nlTitle: 'Jedan mejl mesečno, vredan čitanja.', nlSub: 'Planiranje, prodaja i vođenje firme, i novosti iz Pultlyja.',
  nlPlaceholder: 'Vaš email', nlCta: 'Pretplatite se', nlNote: 'Bez spama. Odjava jednim klikom.',
  nlDone: 'Još samo jedan korak: proverite inbox i potvrdite email.', nlError: 'Nije uspelo. Pokušajte ponovo.',

  blogTitle: 'Blog', blogSub: 'Planiranje, prodaja i vođenje firme, i novosti iz Pultlyja.',
  cats: { all: 'Sve', guides: 'Vodiči', sales: 'Prodaja', product: 'Proizvod' }, minRead: 'min čitanja', by: 'Tim Pultly',
  moreArticles: 'Još članaka',

  footTag: 'Jedan pult za ceo biznis: CRM, projekti, vaš tim, timesheet i odsustva.',
  footProduct: 'Proizvod', footCompany: 'Kompanija', footLegal: 'Pravno', privacy: 'Politika privatnosti',

  metaTitle: 'Pultly: jedan pult za ceo biznis',
  metaDescription: 'Pultly je jedan radni prostor za male i srednje firme: CRM, projekti, timesheet, odsustva i vaš tim na jednom ekranu.',
  notFoundTitle: 'Stranica nije pronađena · Pultly', notFoundHeading: 'Ova stranica ne postoji.', notFoundBody: 'Link je možda star ili pogrešno upisan. Krenite ponovo sa početne strane.', notFoundCta: 'Na početnu stranu'
};

export type Lang = 'en' | 'sr';

export const COPY: Record<Lang, Copy> = { en, sr };
