import type { IncomingMessage } from "node:http";

import { getCountries, getCountryCallingCode } from "libphonenumber-js/max";

function firstHeader(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Best-effort ISO 3166-1 alpha-2 country of the caller: Vercel's geo header, else the
 * Accept-Language region. Only a hint for parsing phone numbers typed without a country code.
 */
export function guessCountryIso(req: IncomingMessage): string | null {
  const geoHeader = firstHeader(req.headers["x-vercel-ip-country"])?.trim();

  if (geoHeader && /^[A-Za-z]{2}$/.test(geoHeader)) {
    return geoHeader.toUpperCase();
  }

  const region = firstHeader(req.headers["accept-language"])?.match(/^\s*[A-Za-z]{2,3}[-_]([A-Za-z]{2})(?![A-Za-z])/);

  return region ? region[1].toUpperCase() : null;
}

export type Continent = "Africa" | "Antarctica" | "Asia" | "Europe" | "North America" | "Oceania" | "South America";

export interface CountryOption {
  iso: string;
  name: string;
  callingCode: string;
}

// UN geoscheme (M49) regions; the Caribbean and Central America count as North America.
const CONTINENT_COUNTRIES: Record<Continent, string> = {
  Africa:
    "AC AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW IO KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TA TD TF TG TN TZ UG YT ZA ZM ZW",
  Antarctica: "AQ",
  Asia:
    "AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE",
  Europe:
    "AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK",
  "North America":
    "AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI",
  Oceania: "AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS",
  "South America": "AR BO BR BV CL CO EC FK GF GS GY PE PY SR UY VE",
};

const CONTINENT_BY_ISO = new Map<string, Continent>(
  (Object.entries(CONTINENT_COUNTRIES) as [Continent, string][]).flatMap(([continent, codes]) => codes.split(" ").map((iso) => [iso, continent] as const)),
);

// CLDR names for these two-letter codes describe groupings, not countries.
const NON_COUNTRY_REGIONS = new Set(["EU", "EZ", "QO", "UN", "ZZ"]);

let regionNames: Intl.DisplayNames | undefined;
let countryOptions: CountryOption[] | undefined;

function toIso(iso: string) {
  const code = typeof iso === "string" ? iso.trim().toUpperCase() : "";

  return /^[A-Z]{2}$/.test(code) ? code : null;
}

/** English name of an ISO 3166-1 alpha-2 region, or null when unknown. */
export function getCountryName(iso: string): string | null {
  const code = toIso(iso);

  if (!code || NON_COUNTRY_REGIONS.has(code)) {
    return null;
  }

  regionNames ??= new Intl.DisplayNames(["en"], { fallback: "none", type: "region" });

  const name = regionNames.of(code);

  return name && name !== code ? name : null;
}

export function getContinent(iso: string): Continent | null {
  const code = toIso(iso);

  return code ? (CONTINENT_BY_ISO.get(code) ?? null) : null;
}

/** Every region libphonenumber supports, sorted by English name. Server only. */
export function getCountryOptions(): CountryOption[] {
  countryOptions ??= getCountries()
    .map((iso) => ({
      callingCode: `+${getCountryCallingCode(iso)}`,
      iso,
      name: getCountryName(iso) ?? iso,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));

  return countryOptions.map((option) => ({ ...option }));
}