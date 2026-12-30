const PORTFOLIO_WORDS = /\b(portfolios?|portefeuilles?|pierre|flora|how much do i|my total)\b/;

/** "mes actions", "my dividends", "mes 500 actions", "my ENB shares": up to two words may sit in between. */
const MY_HOLDINGS =
  /\b(?:my|our|mes|mon|ma|nos|notre)\s+(?:(?!(?:on|about|for|of|in|with|sur|pour|de|des|du|dans|avec)\s)\S+\s+){0,2}(?:stocks?|shares?|holdings?|positions?|investments?|etfs?|actions?|titres?|placements?|fnb|dividends?|dividendes?)\b/;

/**
 * True when a chat question is about the visitor's own holdings. Those are answered on the device and
 * never sent to the AI or the translator. Accents are removed first so "mêmes actions" is not read as "mes actions".
 */
export function isPortfolioQuestion(question: string): boolean {
  const q = question.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return PORTFOLIO_WORDS.test(q) || MY_HOLDINGS.test(q);
}
