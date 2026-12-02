# rwamarket.live — Institutional research edition

Static market research terminal with five existing exchange collectors. Run from the repository root with Python 3.10+; no package installation required.

```sh
python3 -m unittest discover -s tests
python3 scripts/fetch_data.py
python3 -m http.server 8000
```

Open http://localhost:8000. The included data is a historical snapshot, not a live feed. GitHub Actions requests new snapshots every 20 minutes; scheduling and API availability can vary. Deploy the root as a static site on Vercel. No environment variables required for included features.

## Research tools
Market explorer, CSV export, local watchlist, indicative cross-venue comparisons, funding rankings, deterministic market pulse, hypothetical spot portfolio, local snapshot threshold alerts, 30-day historical coverage and data quality panel. Public JSON and JSONL files provide unauthenticated snapshot access, not a commercial API service.

## Data limitations
Exchange rankings are incomplete for ordinary crypto; futures are derivatives, not tokenized ownership. Stablecoin USD parity is approximated. Deribit OI conversion is estimated and requires contract-specific verification. Hyperliquid HIP-3 classification is heuristic. Cross-venue prices are not executable arbitrage. Binance futures may be unavailable on hosted runners. Coinbase futures and Deribit spot are not collected. Historical aggregate coverage changes over time. Portfolio and alerts use browser storage only; alerts do not run in the background. No AI, payments, on-chain issuer data or streaming infrastructure is included. Upstream license and market data redistribution rights must be verified before commercial use.

## Deployment
Review changes and preserve your Git history. Copy source files into your existing clone; do not overwrite newer data snapshots. Run tests and browser checks before committing. Existing scheduled workflow is retained.

## Mass Adoption Edition
Vibrant navy, blue, emerald, coral, gold and purple styling, emoji labels, discovery links and beginner glossary. Header registration CTA points to `register.html`, a local demo with no submission or storage. Replace its href with your real form URL when ready.

## Enterprise UX edition
Light-first obsidian/emerald design, snapshot-derived overview and historical chart, category shortcuts, unified responsive layout and header theme switch. Registration remains a non-submitting demo. No new dependencies. Browser navigation was blocked in the build environment; verify locally before deployment.
