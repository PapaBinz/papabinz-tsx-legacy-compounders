# PapaBinZ · TSX Legacy Compounders

A free web app for Canadian investors who like dividend-growth companies and long-term compounding.

Live app: https://papabinz-tsx.pplx.app

## What it does

- **Market dashboard:** live mini-charts for TSX, Bitcoin, Nasdaq and S&P 500, with a detail window (1D to 5Y, line or candles).
- **News tape:** world and market headlines (CBC News in English, Radio-Canada in French), with an in-app PapaBinZ AI explanation.
- **Search:** look up any ticker, ETF, company name or crypto, and see the price, yield, payment frequency and next payment date.
- **Personal portfolio:** track your holdings, upcoming paydays and monthly income goal. Data stays private in your own browser (localStorage).
- **20-year simulator, backtests and screeners** focused on Canadian dividend-growth leaders.
- **English and French:** use the A / F buttons.

## Run it yourself

```bash
npm install
npm run dev          # development
npm run build        # production build
NODE_ENV=production node dist/index.cjs
```

The PapaBinZ AI assistant uses Groq's free tier. Without a key, the rest of the app still works.

## Disclaimer

For information and education only. This app is not financial, tax or legal advice, and nothing here is a recommendation to buy or sell any security. Prices and data may be delayed or inaccurate. Distributions are never guaranteed. Always do your own research and talk to a qualified professional before investing.

## License

MIT. See [LICENSE](LICENSE).
