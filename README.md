<p align="center">
  <img src="docs/logo.png" alt="PapaBinZ logo" width="140">
</p>

<h1 align="center">PapaBinZ · TSX Legacy Compounders</h1>

A free web app for Canadian investors who like dividend-growth companies and long-term compounding.

Live app: https://papabinz-tsx.pplx.app

## Demo

A 25-second tour of the live app: home page, chart details, today's #1 pick, the dividend calendar and the Portfolio Simulator.

![PapaBinZ demo](docs/demo-en.gif)

## Screenshots

### Home page (PC)

Market mood, news tape, search, live mini-charts, monthly income goal and upcoming paydays.

![PapaBinZ home page on PC](docs/screenshots/pc-home.png)

### PapaBinZ #1 Single-Stock Pick Today (TSX)

The daily pick with its quality and value score, plus the #2 and #3 contenders.

![PapaBinZ #1 Single-Stock Pick Today](docs/screenshots/pc-top-pick.png)

### 7th-of-month entries and dividend payout calendar

![Best 6 for the 7th of the month and 12-month payout calendar](docs/screenshots/pc-calendar.png)

### Portfolio Simulator

![Portfolio Simulator](docs/screenshots/pc-simulator.png)

### On a phone

<p align="center">
  <img src="docs/screenshots/phone-home.png" alt="PapaBinZ on a phone" width="320">
</p>

Screenshots use a sample portfolio (Enbridge, Fortis, RBC, CN, TD) for illustration only. They are not recommendations.

<details>
<summary><strong>Captures d'écran en français (cliquez pour ouvrir)</strong></summary>

<br>

L'application est offerte en anglais et en français : utilisez les boutons A / F en haut de la page.

### Démo animée

Un tour de 25 secondes : page d'accueil, détails d'un graphique, choix #1 du jour, calendrier des dividendes et Simulateur de Portfolio.

![Démo PapaBinZ en français](docs/demo-fr.gif)

### Page d'accueil (PC)

Humeur du marché, bandeau d'infos, recherche, mini-graphiques en direct, objectif de revenu mensuel et prochains versements.

![Page d'accueil PapaBinZ sur PC](docs/screenshots/fr/pc-home.png)

### PapaBinZ #1 choix d'action unique aujourd'hui (TSX)

Le choix du jour avec son pointage qualité et valeur, ainsi que les concurrents #2 et #3.

![PapaBinZ #1 choix d'action unique aujourd'hui](docs/screenshots/fr/pc-top-pick.png)

### Achats du 7 du mois et calendrier des dividendes

![Meilleures 6 actions pour le 7 du mois et calendrier de paiement sur 12 mois](docs/screenshots/fr/pc-calendar.png)

### Simulateur de Portfolio

![Simulateur de Portfolio](docs/screenshots/fr/pc-simulator.png)

### Sur un téléphone

<p align="center">
  <img src="docs/screenshots/fr/phone-home.png" alt="PapaBinZ sur un téléphone" width="320">
</p>

Les captures utilisent un portefeuille d'exemple (Enbridge, Fortis, RBC, CN, TD), à titre d'illustration seulement. Ce ne sont pas des recommandations.

</details>

## What it does

- **Market dashboard:** live mini-charts for TSX, Bitcoin, Nasdaq and S&P 500, with a detail window (1D to 5Y, line or candles).
- **News tape:** world and market headlines (CBC News in English, Radio-Canada in French), with an in-app PapaBinZ AI explanation.
- **Search:** look up any ticker, ETF, company name or crypto, and see the price, yield, payment frequency and next payment date.
- **Personal portfolio:** track your holdings, enter your number of shares (or import your Wealthsimple holdings report) so values follow the market, upcoming paydays and monthly income goal. Data stays private in your own browser (localStorage).
- **Portfolio Simulator, backtests and screeners** focused on Canadian dividend-growth leaders.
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

PapaBinZ Non-Commercial License (English and French). See [LICENSE](LICENSE).

You may use, study, modify and share this code for free, for non-commercial purposes, with credit to "PapaBinZ by Pierre Binette". Selling or reselling the code, or using it in a paid product or service, is not allowed without written permission.
