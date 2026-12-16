export const MARKETS = {
  NG: { name: 'Nigeria', currency: 'NGN' },
  GH: { name: 'Ghana', currency: 'GHS' },
  KE: { name: 'Kenya', currency: 'KES' },
  ZA: { name: 'South Africa', currency: 'ZAR' },
  UG: { name: 'Uganda', currency: 'UGX' },
} as const;

export type CountryCode = keyof typeof MARKETS;
export type CurrencyCode = (typeof MARKETS)[CountryCode]['currency'];

export const COUNTRY_CODES = Object.keys(MARKETS) as [CountryCode, ...CountryCode[]];
export const CURRENCY_CODES = [...new Set(Object.values(MARKETS).map((m) => m.currency))] as [
  CurrencyCode,
  ...CurrencyCode[],
];

export const defaultCurrencyFor = (country: CountryCode): CurrencyCode => MARKETS[country].currency;
