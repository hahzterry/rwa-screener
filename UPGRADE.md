# rwamarket.live research terminal upgrade

Run `python3 -m http.server 8000` from the repository root and open http://localhost:8000. The included data snapshot allows offline preview. Run `python3 scripts/fetch_data.py` for fresh data (network required). Existing scheduled workflow and collector are preserved.

New: searchable instrument explorer, exchange/market/class filters, sortable columns, pagination, local watchlist, filtered CSV export, funding display where supplied, coverage and freshness indicators, cross-venue indicative futures price dispersion, theme preference, periodic snapshot checks, SEO sitemap and robots file. The explorer deduplicates published ranking rows, not the full exchange universe. Watchlists are browser-local, not accounts or alerts. No external dependencies.

Limitations: Deribit OI remains estimated; stablecoins approximated at USD 1; Hyperliquid classification is heuristic; ticker matching is heuristic and does not establish contract equivalence; no executable arbitrage, TVL, issuer reserves, on-chain ownership, tokenized treasury analytics or real-time streaming. Existing data collector can be geographically restricted. Browser and live network integration were not verified in the build environment. Original archive contains no license file; verify upstream redistribution rights before publishing.

Deploy by merging changed files into your existing repository, preserving your Git history and reviewing the diff. Do not replace the .git directory. Existing workflow will continue refreshing snapshots.
