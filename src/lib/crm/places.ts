/**
 * Where a client is and what they do, when nobody has typed it in. Each answer says where it came from, so the page can
 * show it as a guess: the client's time zone first, then their website, then their email addresses. Generic addresses
 * (.com, .io…) say nothing about a country, so they give no answer.
 */

/** Time zones and the country they are in. Zones not listed fall back to their continent. */
const ZONE_COUNTRY: Record<string, string> = {
  "Asia/Kolkata": "India", "Asia/Calcutta": "India", "Asia/Jerusalem": "Israel", "Asia/Tel_Aviv": "Israel", "Asia/Dubai": "United Arab Emirates",
  "Asia/Riyadh": "Saudi Arabia", "Asia/Qatar": "Qatar", "Asia/Kuwait": "Kuwait", "Asia/Bahrain": "Bahrain", "Asia/Muscat": "Oman",
  "Asia/Singapore": "Singapore", "Asia/Tokyo": "Japan", "Asia/Seoul": "South Korea", "Asia/Hong_Kong": "Hong Kong", "Asia/Shanghai": "China",
  "Asia/Taipei": "Taiwan", "Asia/Manila": "Philippines", "Asia/Bangkok": "Thailand", "Asia/Ho_Chi_Minh": "Vietnam", "Asia/Saigon": "Vietnam",
  "Asia/Kuala_Lumpur": "Malaysia", "Asia/Jakarta": "Indonesia", "Asia/Karachi": "Pakistan", "Asia/Dhaka": "Bangladesh", "Asia/Colombo": "Sri Lanka",
  "Asia/Kathmandu": "Nepal", "Asia/Katmandu": "Nepal", "Asia/Tehran": "Iran", "Asia/Baghdad": "Iraq", "Asia/Amman": "Jordan", "Asia/Beirut": "Lebanon",
  "Europe/London": "United Kingdom", "Europe/Dublin": "Ireland", "Europe/Berlin": "Germany", "Europe/Paris": "France", "Europe/Amsterdam": "Netherlands",
  "Europe/Brussels": "Belgium", "Europe/Rome": "Italy", "Europe/Madrid": "Spain", "Europe/Lisbon": "Portugal", "Europe/Zurich": "Switzerland",
  "Europe/Vienna": "Austria", "Europe/Stockholm": "Sweden", "Europe/Oslo": "Norway", "Europe/Copenhagen": "Denmark", "Europe/Helsinki": "Finland",
  "Europe/Warsaw": "Poland", "Europe/Prague": "Czechia", "Europe/Budapest": "Hungary", "Europe/Bucharest": "Romania", "Europe/Athens": "Greece",
  "Europe/Istanbul": "Turkey", "Europe/Kyiv": "Ukraine", "Europe/Kiev": "Ukraine", "Europe/Moscow": "Russia",
  "Africa/Johannesburg": "South Africa", "Africa/Cairo": "Egypt", "Africa/Lagos": "Nigeria", "Africa/Nairobi": "Kenya", "Africa/Casablanca": "Morocco",
  "Africa/Accra": "Ghana",
  "America/New_York": "United States", "America/Chicago": "United States", "America/Denver": "United States", "America/Phoenix": "United States",
  "America/Los_Angeles": "United States", "America/Anchorage": "United States", "Pacific/Honolulu": "United States", "America/Detroit": "United States",
  "America/Toronto": "Canada", "America/Vancouver": "Canada", "America/Edmonton": "Canada", "America/Winnipeg": "Canada", "America/Halifax": "Canada",
  "America/Mexico_City": "Mexico", "America/Sao_Paulo": "Brazil", "America/Argentina/Buenos_Aires": "Argentina", "America/Bogota": "Colombia",
  "America/Santiago": "Chile", "America/Lima": "Peru",
  "Australia/Sydney": "Australia", "Australia/Melbourne": "Australia", "Australia/Brisbane": "Australia", "Australia/Perth": "Australia",
  "Australia/Adelaide": "Australia", "Pacific/Auckland": "New Zealand",
};

const CONTINENT: Record<string, string> = { Europe: "Europe", Asia: "Asia", Africa: "Africa", America: "The Americas", Australia: "Australia", Pacific: "Pacific" };

/** Country web addresses. Unlike a time zone, a country with several zones still names one country. */
const TLD_COUNTRY: Record<string, string> = {
  in: "India", il: "Israel", ae: "United Arab Emirates", sa: "Saudi Arabia", qa: "Qatar", kw: "Kuwait", sg: "Singapore", jp: "Japan", kr: "South Korea",
  hk: "Hong Kong", cn: "China", tw: "Taiwan", ph: "Philippines", th: "Thailand", vn: "Vietnam", my: "Malaysia", id: "Indonesia", pk: "Pakistan",
  bd: "Bangladesh", lk: "Sri Lanka", np: "Nepal", uk: "United Kingdom", ie: "Ireland", de: "Germany", fr: "France", nl: "Netherlands", be: "Belgium",
  it: "Italy", es: "Spain", pt: "Portugal", ch: "Switzerland", at: "Austria", se: "Sweden", no: "Norway", dk: "Denmark", fi: "Finland", pl: "Poland",
  cz: "Czechia", hu: "Hungary", ro: "Romania", gr: "Greece", tr: "Turkey", ua: "Ukraine", za: "South Africa", eg: "Egypt", ng: "Nigeria", ke: "Kenya",
  ma: "Morocco", gh: "Ghana", us: "United States", ca: "Canada", mx: "Mexico", br: "Brazil", ar: "Argentina", co: "Colombia", cl: "Chile", pe: "Peru",
  au: "Australia", nz: "New Zealand",
};

export interface Guess { value: string; from: string }

export function regionFromZone(zone: string | null | undefined): string | null {
  if (!zone) return null;
  return ZONE_COUNTRY[zone] ?? CONTINENT[zone.split("/")[0]!] ?? null;
}

/** "acme.co.il", "https://www.acme.de/about" or "sam@acme.in" → the country of the address, if it names one. */
export function regionFromAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  const host = address.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0]!.split("@").pop()!.replace(/\.$/, "");
  // "acme.co" is a company address, not Colombia; only a two-part name or deeper counts.
  const labels = host.split(".");
  if (labels.length < 2) return null;
  return TLD_COUNTRY[labels.at(-1)!] ?? null;
}

/** The client's region: their time zone first (the person chose or confirmed it), then their website, then their email addresses when they all agree. */
export function guessRegion(input: { timeZone?: string | null; website?: string | null; emails?: Array<string | null> }): Guess | null {
  const zone = regionFromZone(input.timeZone);
  if (zone) return { value: zone, from: "their time zone" };
  const site = regionFromAddress(input.website);
  if (site) return { value: site, from: "their website" };
  const fromMail = new Set((input.emails ?? []).map((e) => regionFromAddress(e)).filter((x): x is string => Boolean(x)));
  if (fromMail.size === 1) return { value: [...fromMail][0]!, from: "their email address" };
  return null;
}

/** Words in a company's name that say what it does. Checked in order; the first match wins. */
const INDUSTRY_WORDS: Array<[RegExp, string]> = [
  [/\b(pharma\w*|drugs?|medicines?)\b/i, "Pharmaceuticals"],
  [/\b(bio\w*|life ?sciences?|labs?)\b/i, "Life sciences"],
  [/\b(clinics?|hospitals?|health\w*|medical|care)\b/i, "Healthcare"],
  [/\b(logistics|freight|shipping|cargo|couriers?|transport\w*|haulage|express)\b/i, "Logistics"],
  [/\b(foods?|beverages?|drinks|dairy|bakery|kitchens?|agro\w*|farms?)\b/i, "Food and beverage"],
  [/\b(banks?|banking|finance|financial|capital|credit|fintech|payments?)\b/i, "Financial services"],
  [/\b(insurance|insurers?|assurance|mutual)\b/i, "Insurance"],
  [/\b(steel\w*|metals?|manufactur\w*|industries|industrial|engineering|works|fabrication)\b/i, "Manufacturing"],
  [/\b(motors?|automotive|auto|cars?|vehicles?)\b/i, "Automotive"],
  [/\b(robotics?|automation)\b/i, "Robotics"],
  [/\b(software|tech\w*|systems|digital|cloud|data|analytics|ai)\b/i, "Technology"],
  [/\b(telecoms?|telecommunications?|networks?|mobile)\b/i, "Telecommunications"],
  [/\b(energy|power|solar|renewables?|oil|gas|utilities)\b/i, "Energy"],
  [/\b(retail|stores?|shops?|mart|outlets?|supermarkets?)\b/i, "Retail"],
  [/\b(apparel|fashion|clothing|textiles?|athletics|sportswear|footwear)\b/i, "Apparel"],
  [/\b(hotels?|resorts?|hospitality|travel|tours?)\b/i, "Hospitality and travel"],
  [/\b(college|school|university|academy|education|learning)\b/i, "Education"],
  [/\b(construction|builders?|infra\w*|cement)\b/i, "Construction"],
  [/\b(realty|real estate|properties|property|estates?)\b/i, "Real estate"],
  [/\b(media|studios?|publishing|entertainment)\b/i, "Media"],
  [/\b(consult\w*|advisory|advisors?|partners)\b/i, "Professional services"],
  [/\b(distribution|distributors?|trading|wholesale|imports?|exports?)\b/i, "Distribution"],
];

/** An industry read from the company's name ("Saranvi Pharma Distribution" → Pharmaceuticals), or null when the name says nothing. */
export function guessIndustry(name: string | null | undefined): Guess | null {
  if (!name) return null;
  for (const [pattern, industry] of INDUSTRY_WORDS) if (pattern.test(name)) return { value: industry, from: "the company’s name" };
  return null;
}
