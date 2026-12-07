/**
 * Build external quote / official product URLs for Canadian TSX stocks and ETFs.
 */
export function getStockQuoteUrl(shortTicker: string): string {
  const clean = shortTicker.replace(/\.TO$/i, "").trim().toUpperCase();
  return `https://money.tmx.com/en/quote/${encodeURIComponent(clean)}`;
}

export function getEtfQuoteUrl(shortTicker: string, sourceUrl?: string | null): string {
  if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
    return sourceUrl;
  }
  return getStockQuoteUrl(shortTicker);
}
