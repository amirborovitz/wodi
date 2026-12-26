/**
 * The athlete's country, worked out on the device with nothing asked and nothing sent:
 * the phone's time zone names a place ("America/New_York" → US), and when it doesn't
 * ("UTC"), the region in the browser language ("he-IL" → IL) does.
 * A two-letter ISO code, or undefined when neither says.
 */

/** Country code → the time zones inside it (the IANA names browsers report, old and new spellings). */
const ZONES_BY_COUNTRY: Record<string, string> = {
  // Africa
  CI: 'Africa/Abidjan', GH: 'Africa/Accra', ET: 'Africa/Addis_Ababa', DZ: 'Africa/Algiers',
  ER: 'Africa/Asmera Africa/Asmara', ML: 'Africa/Bamako', CF: 'Africa/Bangui', GM: 'Africa/Banjul',
  GW: 'Africa/Bissau', MW: 'Africa/Blantyre', CG: 'Africa/Brazzaville', BI: 'Africa/Bujumbura',
  EG: 'Africa/Cairo', MA: 'Africa/Casablanca', GN: 'Africa/Conakry', SN: 'Africa/Dakar',
  TZ: 'Africa/Dar_es_Salaam', DJ: 'Africa/Djibouti', CM: 'Africa/Douala', EH: 'Africa/El_Aaiun',
  SL: 'Africa/Freetown', BW: 'Africa/Gaborone', ZW: 'Africa/Harare', ZA: 'Africa/Johannesburg',
  SS: 'Africa/Juba', UG: 'Africa/Kampala', SD: 'Africa/Khartoum', RW: 'Africa/Kigali',
  CD: 'Africa/Kinshasa Africa/Lubumbashi', NG: 'Africa/Lagos', GA: 'Africa/Libreville', TG: 'Africa/Lome',
  AO: 'Africa/Luanda', ZM: 'Africa/Lusaka', GQ: 'Africa/Malabo', MZ: 'Africa/Maputo', LS: 'Africa/Maseru',
  SZ: 'Africa/Mbabane', SO: 'Africa/Mogadishu', LR: 'Africa/Monrovia', KE: 'Africa/Nairobi',
  TD: 'Africa/Ndjamena', NE: 'Africa/Niamey', MR: 'Africa/Nouakchott', BF: 'Africa/Ouagadougou',
  BJ: 'Africa/Porto-Novo', ST: 'Africa/Sao_Tome', LY: 'Africa/Tripoli', TN: 'Africa/Tunis', NA: 'Africa/Windhoek',
  // Americas
  US: 'America/Adak America/Anchorage America/Boise America/Chicago America/Denver America/Detroit '
    + 'America/Indiana/Knox America/Indiana/Marengo America/Indiana/Petersburg America/Indiana/Tell_City '
    + 'America/Indiana/Vevay America/Indiana/Vincennes America/Indiana/Winamac America/Indianapolis '
    + 'America/Indiana/Indianapolis America/Juneau America/Kentucky/Monticello America/Louisville '
    + 'America/Kentucky/Louisville America/Los_Angeles America/Menominee America/Metlakatla America/New_York '
    + 'America/Nome America/North_Dakota/Beulah America/North_Dakota/Center America/North_Dakota/New_Salem '
    + 'America/Phoenix America/Sitka America/Yakutat Pacific/Honolulu',
  CA: 'America/Blanc-Sablon America/Cambridge_Bay America/Coral_Harbour America/Atikokan America/Creston '
    + 'America/Dawson America/Dawson_Creek America/Edmonton America/Fort_Nelson America/Glace_Bay '
    + 'America/Goose_Bay America/Halifax America/Inuvik America/Iqaluit America/Moncton America/Rankin_Inlet '
    + 'America/Regina America/Resolute America/St_Johns America/Swift_Current America/Toronto '
    + 'America/Vancouver America/Whitehorse America/Winnipeg',
  MX: 'America/Bahia_Banderas America/Cancun America/Chihuahua America/Ciudad_Juarez America/Hermosillo '
    + 'America/Matamoros America/Mazatlan America/Merida America/Mexico_City America/Monterrey '
    + 'America/Ojinaga America/Tijuana',
  BR: 'America/Araguaina America/Bahia America/Belem America/Boa_Vista America/Campo_Grande America/Cuiaba '
    + 'America/Eirunepe America/Fortaleza America/Maceio America/Manaus America/Noronha America/Porto_Velho '
    + 'America/Recife America/Rio_Branco America/Santarem America/Sao_Paulo',
  AR: 'America/Argentina/La_Rioja America/Argentina/Rio_Gallegos America/Argentina/Salta '
    + 'America/Argentina/San_Juan America/Argentina/San_Luis America/Argentina/Tucuman America/Argentina/Ushuaia '
    + 'America/Buenos_Aires America/Argentina/Buenos_Aires America/Catamarca America/Argentina/Catamarca '
    + 'America/Cordoba America/Argentina/Cordoba America/Jujuy America/Argentina/Jujuy America/Mendoza '
    + 'America/Argentina/Mendoza',
  CL: 'America/Santiago America/Punta_Arenas America/Coyhaique Pacific/Easter',
  GL: 'America/Godthab America/Nuuk America/Danmarkshavn America/Scoresbysund America/Thule',
  AI: 'America/Anguilla', AG: 'America/Antigua', AW: 'America/Aruba', PY: 'America/Asuncion', BB: 'America/Barbados',
  BZ: 'America/Belize', CO: 'America/Bogota', VE: 'America/Caracas', GF: 'America/Cayenne', KY: 'America/Cayman',
  CR: 'America/Costa_Rica', CW: 'America/Curacao', DM: 'America/Dominica', SV: 'America/El_Salvador',
  TC: 'America/Grand_Turk', GD: 'America/Grenada', GP: 'America/Guadeloupe', GT: 'America/Guatemala',
  EC: 'America/Guayaquil Pacific/Galapagos', GY: 'America/Guyana', CU: 'America/Havana', JM: 'America/Jamaica',
  BQ: 'America/Kralendijk', BO: 'America/La_Paz', PE: 'America/Lima', SX: 'America/Lower_Princes',
  NI: 'America/Managua', MF: 'America/Marigot', MQ: 'America/Martinique', PM: 'America/Miquelon',
  UY: 'America/Montevideo', MS: 'America/Montserrat', BS: 'America/Nassau', PA: 'America/Panama',
  SR: 'America/Paramaribo', HT: 'America/Port-au-Prince', TT: 'America/Port_of_Spain', PR: 'America/Puerto_Rico',
  DO: 'America/Santo_Domingo', BL: 'America/St_Barthelemy', KN: 'America/St_Kitts', LC: 'America/St_Lucia',
  VI: 'America/St_Thomas', VC: 'America/St_Vincent', HN: 'America/Tegucigalpa', VG: 'America/Tortola',
  BM: 'Atlantic/Bermuda', FK: 'Atlantic/Stanley', GS: 'Atlantic/South_Georgia',
  // Asia
  RU: 'Asia/Anadyr Asia/Barnaul Asia/Chita Asia/Irkutsk Asia/Kamchatka Asia/Khandyga Asia/Krasnoyarsk '
    + 'Asia/Magadan Asia/Novokuznetsk Asia/Novosibirsk Asia/Omsk Asia/Sakhalin Asia/Srednekolymsk Asia/Tomsk '
    + 'Asia/Ust-Nera Asia/Vladivostok Asia/Yakutsk Asia/Yekaterinburg Europe/Astrakhan Europe/Kaliningrad '
    + 'Europe/Kirov Europe/Moscow Europe/Samara Europe/Saratov Europe/Ulyanovsk Europe/Volgograd',
  KZ: 'Asia/Almaty Asia/Aqtau Asia/Aqtobe Asia/Atyrau Asia/Oral Asia/Qostanay Asia/Qyzylorda',
  CN: 'Asia/Shanghai Asia/Urumqi', ID: 'Asia/Jakarta Asia/Jayapura Asia/Makassar Asia/Pontianak',
  MY: 'Asia/Kuala_Lumpur Asia/Kuching', MN: 'Asia/Hovd Asia/Ulaanbaatar', UZ: 'Asia/Samarkand Asia/Tashkent',
  PS: 'Asia/Gaza Asia/Hebron', CY: 'Asia/Famagusta Asia/Nicosia Europe/Nicosia',
  YE: 'Asia/Aden', JO: 'Asia/Amman', TM: 'Asia/Ashgabat', IQ: 'Asia/Baghdad', BH: 'Asia/Bahrain', AZ: 'Asia/Baku',
  TH: 'Asia/Bangkok', LB: 'Asia/Beirut', KG: 'Asia/Bishkek', BN: 'Asia/Brunei', IN: 'Asia/Calcutta Asia/Kolkata',
  LK: 'Asia/Colombo', SY: 'Asia/Damascus', BD: 'Asia/Dhaka', TL: 'Asia/Dili', AE: 'Asia/Dubai', TJ: 'Asia/Dushanbe',
  HK: 'Asia/Hong_Kong', IL: 'Asia/Jerusalem Asia/Tel_Aviv', AF: 'Asia/Kabul', PK: 'Asia/Karachi',
  NP: 'Asia/Katmandu Asia/Kathmandu', KW: 'Asia/Kuwait', MO: 'Asia/Macau', PH: 'Asia/Manila', OM: 'Asia/Muscat',
  KH: 'Asia/Phnom_Penh', KP: 'Asia/Pyongyang', QA: 'Asia/Qatar', MM: 'Asia/Rangoon Asia/Yangon', SA: 'Asia/Riyadh',
  VN: 'Asia/Saigon Asia/Ho_Chi_Minh', KR: 'Asia/Seoul', SG: 'Asia/Singapore', TW: 'Asia/Taipei', GE: 'Asia/Tbilisi',
  IR: 'Asia/Tehran', BT: 'Asia/Thimphu', JP: 'Asia/Tokyo', LA: 'Asia/Vientiane', AM: 'Asia/Yerevan',
  // Atlantic, Australia, Europe
  PT: 'Europe/Lisbon Atlantic/Azores Atlantic/Madeira', ES: 'Europe/Madrid Africa/Ceuta Atlantic/Canary',
  CV: 'Atlantic/Cape_Verde', FO: 'Atlantic/Faeroe Atlantic/Faroe', IS: 'Atlantic/Reykjavik', SH: 'Atlantic/St_Helena',
  AU: 'Australia/Adelaide Australia/Brisbane Australia/Broken_Hill Australia/Darwin Australia/Eucla '
    + 'Australia/Hobart Australia/Lindeman Australia/Lord_Howe Australia/Melbourne Australia/Perth '
    + 'Australia/Sydney Antarctica/Macquarie',
  DE: 'Europe/Berlin Europe/Busingen', UA: 'Europe/Kiev Europe/Kyiv Europe/Simferopol', NO: 'Europe/Oslo',
  SJ: 'Arctic/Longyearbyen', NL: 'Europe/Amsterdam', AD: 'Europe/Andorra', GR: 'Europe/Athens', RS: 'Europe/Belgrade',
  SK: 'Europe/Bratislava', BE: 'Europe/Brussels', RO: 'Europe/Bucharest', HU: 'Europe/Budapest', MD: 'Europe/Chisinau',
  DK: 'Europe/Copenhagen', IE: 'Europe/Dublin', GI: 'Europe/Gibraltar', GG: 'Europe/Guernsey', FI: 'Europe/Helsinki',
  IM: 'Europe/Isle_of_Man', TR: 'Europe/Istanbul Asia/Istanbul', JE: 'Europe/Jersey', SI: 'Europe/Ljubljana',
  GB: 'Europe/London', LU: 'Europe/Luxembourg', MT: 'Europe/Malta', AX: 'Europe/Mariehamn', BY: 'Europe/Minsk',
  MC: 'Europe/Monaco', FR: 'Europe/Paris', ME: 'Europe/Podgorica', CZ: 'Europe/Prague', LV: 'Europe/Riga',
  IT: 'Europe/Rome', SM: 'Europe/San_Marino', BA: 'Europe/Sarajevo', MK: 'Europe/Skopje', BG: 'Europe/Sofia',
  SE: 'Europe/Stockholm', EE: 'Europe/Tallinn', AL: 'Europe/Tirane', LI: 'Europe/Vaduz', VA: 'Europe/Vatican',
  AT: 'Europe/Vienna', LT: 'Europe/Vilnius', PL: 'Europe/Warsaw', HR: 'Europe/Zagreb', CH: 'Europe/Zurich',
  // Indian Ocean, Pacific
  MG: 'Indian/Antananarivo', IO: 'Indian/Chagos', CX: 'Indian/Christmas', CC: 'Indian/Cocos', KM: 'Indian/Comoro',
  TF: 'Indian/Kerguelen', SC: 'Indian/Mahe', MV: 'Indian/Maldives', MU: 'Indian/Mauritius', YT: 'Indian/Mayotte',
  RE: 'Indian/Reunion',
  NZ: 'Pacific/Auckland Pacific/Chatham Antarctica/McMurdo', PG: 'Pacific/Port_Moresby Pacific/Bougainville',
  KI: 'Pacific/Enderbury Pacific/Kanton Pacific/Kiritimati Pacific/Tarawa',
  FM: 'Pacific/Kosrae Pacific/Ponape Pacific/Pohnpei Pacific/Truk Pacific/Chuuk',
  MH: 'Pacific/Kwajalein Pacific/Majuro', PF: 'Pacific/Gambier Pacific/Marquesas Pacific/Tahiti',
  UM: 'Pacific/Midway Pacific/Wake', WS: 'Pacific/Apia', VU: 'Pacific/Efate', TK: 'Pacific/Fakaofo', FJ: 'Pacific/Fiji',
  TV: 'Pacific/Funafuti', SB: 'Pacific/Guadalcanal', GU: 'Pacific/Guam', NR: 'Pacific/Nauru', NU: 'Pacific/Niue',
  NF: 'Pacific/Norfolk', NC: 'Pacific/Noumea', AS: 'Pacific/Pago_Pago', PW: 'Pacific/Palau', PN: 'Pacific/Pitcairn',
  CK: 'Pacific/Rarotonga', MP: 'Pacific/Saipan', TO: 'Pacific/Tongatapu', WF: 'Pacific/Wallis',
};

const COUNTRY_BY_ZONE: ReadonlyMap<string, string> = new Map(
  Object.entries(ZONES_BY_COUNTRY).flatMap(([country, zones]) => zones.split(' ').map((zone) => [zone, country] as const)),
);

export function countryOf(timeZone: string | undefined, languages: readonly string[]): string | undefined {
  const fromZone = timeZone ? COUNTRY_BY_ZONE.get(timeZone) : undefined;
  if (fromZone) return fromZone;
  for (const tag of languages) {
    try {
      const region = new Intl.Locale(tag).region;
      if (region && /^[A-Z]{2}$/.test(region)) return region;
    } catch { /* not a language tag */ }
  }
  return undefined;
}

export function deviceCountry(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  let timeZone: string | undefined;
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { timeZone = undefined; }
  return countryOf(timeZone, navigator.languages ?? [navigator.language]);
}
