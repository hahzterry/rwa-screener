#!/usr/bin/env python3
"""Fetch spot/futures volume & OI data from Binance, OKX, Coinbase, Deribit, Hyperliquid,
classify RWA (tokenized equity / commodity) instruments, and write data/data.json.

Stdlib only (no pip installs needed) so it runs on any GitHub Actions runner as-is.
"""
import concurrent.futures as cf
import json
import sys
import time
import traceback
import urllib.error
import urllib.request
from datetime import datetime, timezone

UA = "Mozilla/5.0 (compatible; rwa-market-live/2.0; +https://github.com/hahzterry/rwa-screener)"
TIMEOUT = 15
MAX_RETRIES = 3


def http_json(url, method="GET", body=None, timeout=TIMEOUT):
    data = None
    headers = {"User-Agent": UA}
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    last_err = None
    for attempt in range(MAX_RETRIES):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code in (429, 418):
                # rate-limited — worth a backoff-and-retry, unlike a permanent block
                time.sleep(1.5 * (attempt + 1))
            elif 400 <= e.code < 500:
                break  # other client errors (incl. 451 geo-block) won't fix themselves on retry
            else:
                time.sleep(0.5 * (attempt + 1))
        except Exception as e:  # noqa: BLE001
            last_err = e
            time.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"GET/POST {url} failed: {last_err}")


def http_json_any(urls, method="GET", body=None, timeout=TIMEOUT):
    """Try each candidate URL (same logical request, different host/path) in order."""
    errs = []
    for u in urls:
        try:
            return http_json(u, method=method, body=body, timeout=timeout)
        except Exception as e:  # noqa: BLE001
            errs.append(f"{u} -> {e}")
    raise RuntimeError("all hosts failed: " + " | ".join(errs))


def fetch_many(urls, max_workers=25):
    """Fetch many URLs concurrently. Returns list aligned with urls; None on failure."""
    results = [None] * len(urls)

    def _one(i, u):
        try:
            return i, http_json(u)
        except Exception:  # noqa: BLE001
            return i, None

    with cf.ThreadPoolExecutor(max_workers=max_workers) as ex:
        for i, res in ex.map(lambda p: _one(*p), list(enumerate(urls))):
            results[i] = res
    return results


def f(x, default=0.0):
    try:
        return float(x)
    except (TypeError, ValueError):
        return default


def top(rows, key, n=None):
    rows = sorted(rows, key=lambda r: r.get(key, 0), reverse=True)
    return rows[:n] if n else rows


def pct(part, whole):
    return round(100 * part / whole, 2) if whole else 0.0


def oi_stats(rows):
    """Aggregate open-interest totals (and equity/commodity split) for a futures section."""
    total = sum(r.get("oi_usd", 0) for r in rows)
    equity = sum(r.get("oi_usd", 0) for r in rows if r.get("class") == "equity")
    commodity = sum(r.get("oi_usd", 0) for r in rows if r.get("class") == "commodity")
    return {
        "total_oi_usd": total,
        "equity_oi_usd": equity,
        "commodity_oi_usd": commodity,
        "equity_oi_pct": pct(equity, total),
        "commodity_oi_pct": pct(commodity, total),
    }


# ---------------------------------------------------------------------------
# Binance
# ---------------------------------------------------------------------------
COMMODITY_SPOT_TOKENS_BINANCE = {"PAXG", "XAUT"}

# Static snapshot of Binance USDⓈ-M TRADIFI_PERPETUAL base assets, captured from
# /fapi/v1/exchangeInfo. bStocks spot classification cross-references this set
# (root ticker without the trailing "B"), so it must not go empty just because
# the futures endpoint is unreachable this run (see BINANCE_FAPI_HOSTS above) —
# live exchangeInfo data, when reachable, is unioned on top to pick up new listings.
STATIC_TRADIFI_COMMODITY_BASE = {"XAU", "XAG", "XPT", "XPD", "COPPER", "CL", "BZ", "NATGAS"}
STATIC_TRADIFI_EQUITY_BASE = {
    "TSLA", "INTC", "HOOD", "MSTR", "AMZN", "CRCL", "COIN", "PLTR", "EWY", "PAYP",
    "META", "NVDA", "GOOGL", "QQQ", "SPY", "AAPL", "TSM", "MU", "SNDK", "MSFT",
    "AVGO", "BABA", "AMD", "QCOM", "USAR", "LITE", "ORCL", "DIS", "UBER", "CSCO",
    "HD", "SOXL", "MRVL", "CRWV", "WMT", "JPM", "V", "BRKB", "FLNC", "DRAM",
    "RKLB", "CBRS", "SPCX", "NBIS", "WDC", "ARM", "BE", "COHR", "QNTX", "LLY",
    "NVO", "BBX", "NOK", "EWT", "ASTS", "DELL", "IBM", "NOW", "CRM", "IREN",
    "ONDS", "BX", "HPE", "AMAT", "CRWD", "CRDO", "AAOI", "IWM", "AXTI", "NFLX",
    "COST", "URNM", "HIMS", "EBAY", "ZM", "DKNG", "RIVN", "GME", "XLE", "EWZ",
    "BMNR", "UVXY", "ADBE", "GLW", "STXX", "ASML", "LRCX", "KLAC", "ALAB", "SMCI",
    "CIEN", "KORU", "SONY", "MVLL", "TQQQ", "SQQQ", "STRC", "CAT", "TXN", "FLEX",
    "TER", "TTWO", "KSTR", "BSP", "BOT", "WEN", "INTW", "SNXX", "XBI", "BNC",
    "FWDI", "GEV", "VRT", "SNOW", "APP", "SKHY", "MUU", "SOXS", "TZA", "SHAZ",
    "SOFI", "PANW", "PENG", "TMF", "TBT", "BITO", "PYPL", "GS", "SMH", "EWJ",
    "OPENAI", "ANTHROPIC", "SKHYNIX", "SAMSUNG", "HYUNDAI", "MINIMAX", "ZHIPU",
    "HK0700", "HK1810", "TENCENT", "POPMART", "GIGADEV",
}


BINANCE_SPOT_BASE = "https://data-api.binance.vision"  # unrestricted market-data mirror of api.binance.com
# fapi.binance.com 451-blocks GitHub Actions runner IPs (same restriction the
# sibling alpha-screener project hit). www.binance.com/fapi hits the same block,
# confirmed by testing, so it's kept only as a no-cost fallback in case that
# ever changes; futures data degrades gracefully (see `errors` in data.json)
# when both are blocked rather than failing the whole run.
BINANCE_FAPI_HOSTS = ["https://fapi.binance.com/fapi", "https://www.binance.com/fapi"]


def fapi_urls(path):
    return [f"{host}{path}" for host in BINANCE_FAPI_HOSTS]


def fetch_binance():
    result = {"spot": None, "futures": None}
    errors = []

    fut_info = fut_tick = None
    fapi_base = None
    try:
        fut_info = http_json_any(fapi_urls("/v1/exchangeInfo"))
        # lock in whichever host just worked so subsequent calls don't re-probe
        for host in BINANCE_FAPI_HOSTS:
            try:
                fut_tick = http_json(f"{host}/v1/ticker/24hr")
                fapi_base = host
                break
            except Exception:  # noqa: BLE001
                continue
        if fut_tick is None:
            raise RuntimeError("ticker/24hr failed on all hosts")
    except Exception as e:  # noqa: BLE001
        errors.append(f"futures fetch failed: {e}")

    tradifi_equity_base = set(STATIC_TRADIFI_EQUITY_BASE)
    tradifi_commodity_base = set(STATIC_TRADIFI_COMMODITY_BASE)
    fut_map = {}
    if fut_info:
        fut_map = {s["symbol"]: s for s in fut_info["symbols"]}
        for s in fut_info["symbols"]:
            if s.get("contractType") == "TRADIFI_PERPETUAL":
                if s.get("underlyingType") == "COMMODITY":
                    tradifi_commodity_base.add(s["baseAsset"])
                else:
                    tradifi_equity_base.add(s["baseAsset"])

    def classify_spot(base_asset):
        if base_asset in COMMODITY_SPOT_TOKENS_BINANCE:
            return "commodity"
        if base_asset.endswith("B"):
            root = base_asset[:-1]
            if root in tradifi_commodity_base:
                return "commodity"
            if root in tradifi_equity_base:
                return "equity"
        return None

    # ---- Spot ----
    try:
        spot_info = http_json(f"{BINANCE_SPOT_BASE}/api/v3/exchangeInfo")
        spot_tick = http_json(f"{BINANCE_SPOT_BASE}/api/v3/ticker/24hr")
        spot_map = {s["symbol"]: s for s in spot_info["symbols"]}

        spot_rows = []
        for t in spot_tick:
            sym = t["symbol"]
            info = spot_map.get(sym)
            if not info or info.get("quoteAsset") != "USDT" or info.get("status") != "TRADING":
                continue
            spot_rows.append(
                {
                    "symbol": sym,
                    "base": info["baseAsset"],
                    "volume_usd": f(t.get("quoteVolume")),
                    "price": f(t.get("lastPrice")),
                    "change_pct": f(t.get("priceChangePercent")),
                    "class": classify_spot(info["baseAsset"]),
                }
            )

        spot_total = sum(r["volume_usd"] for r in spot_rows)
        spot_equity = [r for r in spot_rows if r["class"] == "equity"]
        spot_commodity = [r for r in spot_rows if r["class"] == "commodity"]

        result["spot"] = {
            "total_volume_usd": spot_total,
            "equity_volume_usd": sum(r["volume_usd"] for r in spot_equity),
            "commodity_volume_usd": sum(r["volume_usd"] for r in spot_commodity),
            "equity_pct": pct(sum(r["volume_usd"] for r in spot_equity), spot_total),
            "commodity_pct": pct(sum(r["volume_usd"] for r in spot_commodity), spot_total),
            "equity_ranking": top(spot_equity, "volume_usd"),
            "commodity_ranking": top(spot_commodity, "volume_usd"),
            "top100": top(spot_rows, "volume_usd", 100),
        }
    except Exception as e:  # noqa: BLE001
        errors.append(f"spot fetch failed: {e}")

    # ---- Futures (USDⓈ-M only) ----
    if fut_info and fut_tick:
        try:
            fut_rows = []
            for t in fut_tick:
                sym = t["symbol"]
                info = fut_map.get(sym)
                if not info or info.get("status") != "TRADING":
                    continue
                if info.get("contractType") not in ("PERPETUAL", "TRADIFI_PERPETUAL"):
                    continue
                if info.get("quoteAsset") != "USDT":
                    continue
                cls = None
                if info.get("contractType") == "TRADIFI_PERPETUAL":
                    cls = "commodity" if info.get("underlyingType") == "COMMODITY" else "equity"
                fut_rows.append(
                    {
                        "symbol": sym,
                        "base": info["baseAsset"],
                        "volume_usd": f(t.get("quoteVolume")),
                        "price": f(t.get("lastPrice")),
                        "change_pct": f(t.get("priceChangePercent")),
                        "class": cls,
                    }
                )

            oi_urls = [f"{fapi_base}/v1/openInterest?symbol={r['symbol']}" for r in fut_rows]
            oi_results = fetch_many(oi_urls, max_workers=30)
            for r, oi in zip(fut_rows, oi_results):
                qty = f(oi.get("openInterest")) if oi else 0.0
                r["oi_usd"] = qty * r["price"]

            fut_total = sum(r["volume_usd"] for r in fut_rows)
            fut_equity = [r for r in fut_rows if r["class"] == "equity"]
            fut_commodity = [r for r in fut_rows if r["class"] == "commodity"]

            result["futures"] = {
                "total_volume_usd": fut_total,
                "equity_volume_usd": sum(r["volume_usd"] for r in fut_equity),
                "commodity_volume_usd": sum(r["volume_usd"] for r in fut_commodity),
                "equity_pct": pct(sum(r["volume_usd"] for r in fut_equity), fut_total),
                "commodity_pct": pct(sum(r["volume_usd"] for r in fut_commodity), fut_total),
                "equity_ranking": top(fut_equity, "volume_usd"),
                "commodity_ranking": top(fut_commodity, "volume_usd"),
                "top100_oi": top(fut_rows, "oi_usd", 100),
                **oi_stats(fut_rows),
            }
        except Exception as e:  # noqa: BLE001
            errors.append(f"futures classify failed: {e}")

    if errors:
        result["_errors"] = errors
    return result


# ---------------------------------------------------------------------------
# OKX
# ---------------------------------------------------------------------------
def fetch_okx():
    spot_inst = http_json("https://www.okx.com/api/v5/public/instruments?instType=SPOT")["data"]
    spot_tick = http_json("https://www.okx.com/api/v5/market/tickers?instType=SPOT")["data"]
    swap_inst = http_json("https://www.okx.com/api/v5/public/instruments?instType=SWAP")["data"]
    swap_tick = http_json("https://www.okx.com/api/v5/market/tickers?instType=SWAP")["data"]
    swap_oi = http_json("https://www.okx.com/api/v5/public/open-interest?instType=SWAP")["data"]

    spot_inst_map = {i["instId"]: i for i in spot_inst}
    swap_inst_map = {i["instId"]: i for i in swap_inst}
    oi_map = {o["instId"]: f(o.get("oiUsd")) for o in swap_oi}

    def cat_class(cat):
        if cat == "3":
            return "equity"
        if cat == "4":
            return "commodity"
        return None

    spot_rows = []
    for t in spot_tick:
        inst = spot_inst_map.get(t["instId"])
        if not inst or inst.get("quoteCcy") != "USDT" or inst.get("state") != "live":
            continue
        spot_rows.append(
            {
                "symbol": t["instId"],
                "base": inst["baseCcy"],
                "volume_usd": f(t.get("volCcy24h")),
                "price": f(t.get("last")),
                "change_pct": pct(f(t.get("last")) - f(t.get("open24h")), f(t.get("open24h"))),
                "class": cat_class(inst.get("instCategory")),
            }
        )

    spot_total = sum(r["volume_usd"] for r in spot_rows)
    spot_equity = [r for r in spot_rows if r["class"] == "equity"]
    spot_commodity = [r for r in spot_rows if r["class"] == "commodity"]

    swap_rows = []
    for t in swap_tick:
        inst = swap_inst_map.get(t["instId"])
        if not inst or inst.get("settleCcy") != "USDT" or inst.get("state") != "live":
            continue
        last = f(t.get("last"))
        # For derivatives, volCcy24h is the base-currency quantity traded, not a
        # quote-currency value (unlike SPOT) — multiply by price to get USD notional.
        swap_rows.append(
            {
                "symbol": t["instId"],
                "base": inst.get("instFamily", t["instId"]),
                "volume_usd": f(t.get("volCcy24h")) * last,
                "price": last,
                "change_pct": pct(last - f(t.get("open24h")), f(t.get("open24h"))),
                "class": cat_class(inst.get("instCategory")),
                "oi_usd": oi_map.get(t["instId"], 0.0),
            }
        )

    swap_total = sum(r["volume_usd"] for r in swap_rows)
    swap_equity = [r for r in swap_rows if r["class"] == "equity"]
    swap_commodity = [r for r in swap_rows if r["class"] == "commodity"]

    return {
        "spot": {
            "total_volume_usd": spot_total,
            "equity_volume_usd": sum(r["volume_usd"] for r in spot_equity),
            "commodity_volume_usd": sum(r["volume_usd"] for r in spot_commodity),
            "equity_pct": pct(sum(r["volume_usd"] for r in spot_equity), spot_total),
            "commodity_pct": pct(sum(r["volume_usd"] for r in spot_commodity), spot_total),
            "equity_ranking": top(spot_equity, "volume_usd"),
            "commodity_ranking": top(spot_commodity, "volume_usd"),
            "top100": top(spot_rows, "volume_usd", 100),
        },
        "futures": {
            "total_volume_usd": swap_total,
            "equity_volume_usd": sum(r["volume_usd"] for r in swap_equity),
            "commodity_volume_usd": sum(r["volume_usd"] for r in swap_commodity),
            "equity_pct": pct(sum(r["volume_usd"] for r in swap_equity), swap_total),
            "commodity_pct": pct(sum(r["volume_usd"] for r in swap_commodity), swap_total),
            "equity_ranking": top(swap_equity, "volume_usd"),
            "commodity_ranking": top(swap_commodity, "volume_usd"),
            "top100_oi": top(swap_rows, "oi_usd", 100),
            **oi_stats(swap_rows),
        },
    }


# ---------------------------------------------------------------------------
# Coinbase
# ---------------------------------------------------------------------------

COINBASE_API = "https://api.coinbase.com/api/v3/brokerage/market"

COMMODITY_SPOT_TOKENS_COINBASE = {"PAXG", "XAUT"}
EQUITY_SPOT_TOKENS_COINBASE = set()

USD_QUOTE_CURRENCIES = {"USD", "USDC", "USDT"}


def summarize_market(rows, futures=False):
    """Normalize exchange statistics for the RWA Market Live dashboard."""

    total = sum(r["volume_usd"] for r in rows)

    equity = [
        r for r in rows
        if r.get("class") == "equity"
    ]

    commodity = [
        r for r in rows
        if r.get("class") == "commodity"
    ]

    equity_volume = sum(
        r["volume_usd"] for r in equity
    )

    commodity_volume = sum(
        r["volume_usd"] for r in commodity
    )

    result = {
        "total_volume_usd": total,
        "equity_volume_usd": equity_volume,
        "commodity_volume_usd": commodity_volume,
        "equity_pct": pct(equity_volume, total),
        "commodity_pct": pct(commodity_volume, total),
        "equity_ranking": top(equity, "volume_usd"),
        "commodity_ranking": top(commodity, "volume_usd"),
    }

    if futures:
        result["top100_oi"] = top(
            rows, "oi_usd", 100
        )

        result.update(oi_stats(rows))

    else:
        result["top100"] = top(
            rows, "volume_usd", 100
        )

    return result


def fetch_coinbase():
    """Collect Coinbase spot market statistics independently."""

    result = {
        "spot": None,
        "futures": None,
    }

    errors = []

    try:
        products_response = http_json(
            f"{COINBASE_API}/products"
        )

        products = products_response.get("products", [])

        if not products:
            raise RuntimeError(
                "Coinbase returned no market products."
            )

        spot_rows = []
        seen = set()

        for product in products:

            if product.get("product_type") != "SPOT":
                continue

            if str(product.get("status", "")).lower() != "online":
                continue

            if product.get("trading_disabled"):
                continue

            if product.get("is_disabled"):
                continue

            if product.get("view_only"):
                continue

            quote = product.get("quote_currency_id", "")

            if quote not in USD_QUOTE_CURRENCIES:
                continue

            symbol = product.get("product_id", "")
            base = product.get("base_currency_id", "")

            if not symbol or not base or symbol in seen:
                continue

            # Avoid counting unified USD/USDC books twice.
            alias_to = product.get("alias_to", [])

            if quote == "USDC" and any(
                str(a).endswith("-USD") for a in alias_to
            ):
                continue

            seen.add(symbol)

            classification = None

            if base in COMMODITY_SPOT_TOKENS_COINBASE:
                classification = "commodity"

            elif base in EQUITY_SPOT_TOKENS_COINBASE:
                classification = "equity"

            price = f(product.get("price"))

            volume = f(
                product.get("approximate_quote_24h_volume")
            )

            if product.get("approximate_quote_24h_volume") is None:
                volume = f(product.get("volume_24h")) * price

            spot_rows.append({
                "symbol": symbol,
                "base": base,
                "volume_usd": volume,
                "price": price,
                "change_pct": f(
                    product.get("price_percentage_change_24h")
                ),
                "class": classification,
            })

        if not spot_rows:
            raise RuntimeError(
                "No eligible Coinbase spot markets were found."
            )

        result["spot"] = summarize_market(spot_rows)

        print(
            f"[coinbase] Loaded {len(spot_rows)} spot markets.",
            file=sys.stderr,
        )

    except Exception as exc:
        errors.append(f"Spot market collection failed: {exc}")

    # Legacy Coinbase International derivatives endpoint
    # has been removed. Deribit is collected independently.

    if errors:
        result["_errors"] = errors

    return result


# ---------------------------------------------------------------------------
# Deribit
# ---------------------------------------------------------------------------

DERIBIT_API = "https://www.deribit.com/api/v2/public"


def deribit_json(endpoint, query=""):
    """Read and validate a Deribit JSON-RPC response."""

    url = f"{DERIBIT_API}/{endpoint}"

    if query:
        url += f"?{query}"

    response = http_json(url)

    if response.get("error"):
        raise RuntimeError(
            f"Deribit API error: {response['error']}"
        )

    if "result" not in response:
        raise RuntimeError(
            f"Deribit returned no result for {endpoint}."
        )

    return response["result"]


def deribit_classify(instrument):
    """Use the exchange's asset classification metadata."""

    underlying = str(
        instrument.get("underlying_type", "")
    ).lower()

    if underlying in {"equity", "stock", "etf"}:
        return "equity"

    if underlying in {"commodity", "commodities", "commod"}:
        return "commodity"

    return None


def fetch_deribit():
    """Collect active USDC-settled linear perpetual futures."""

    result = {
        "spot": None,
        "futures": None,
    }

    errors = []

    try:
        instruments = deribit_json(
            "get_instruments",
            "currency=any&kind=future&expired=false",
        )

        summaries = deribit_json(
            "get_book_summary_by_currency",
            "currency=USDC&kind=future",
        )

        instrument_map = {
            item["instrument_name"]: item
            for item in instruments
            if item.get("instrument_name")
        }

        rows = []
        seen = set()
        missing_oi = 0
        missing_volume = 0

        for summary in summaries:

            symbol = summary.get("instrument_name", "")

            if not symbol or symbol in seen:
                continue

            instrument = instrument_map.get(symbol)

            if not instrument:
                continue

            if not instrument.get("is_active"):
                continue

            if instrument.get("state") != "open":
                continue

            if instrument.get("settlement_currency") != "USDC":
                continue

            if instrument.get("settlement_period") != "perpetual":
                continue

            if instrument.get("instrument_type") != "linear":
                continue

            seen.add(symbol)

            classification = deribit_classify(instrument)

            mark_price = f(summary.get("mark_price"))
            last_price = f(summary.get("last"), mark_price)

            if last_price <= 0:
                last_price = mark_price

            oi_quantity = f(summary.get("open_interest"))

            # Linear futures are treated as underlying units.
            # Convert to estimated USD notional using mark price.
            # USDC is approximated at USD 1.
            oi_usd = oi_quantity * mark_price

            if summary.get("open_interest") is None:
                missing_oi += 1

            if summary.get("volume_usd") is None:
                missing_volume += 1

            # Prefer the exchange's published USD trading volume.
            volume_usd = f(
                summary.get("volume_usd"),
                f(summary.get("volume_notional")),
            )

            rows.append({
                "symbol": symbol,
                "base": instrument.get(
                    "base_currency", symbol
                ),
                "volume_usd": volume_usd,
                "price": last_price,
                "change_pct": f(summary.get("price_change")),
                "class": classification,
                "oi_usd": oi_usd,
                "open_interest_raw": oi_quantity,
                "mark_price": mark_price,
                "settlement_currency": "USDC",
                "underlying_type": instrument.get(
                    "underlying_type", ""
                ),
                "product_group": instrument.get(
                    "product_group", ""
                ),
                "funding_rate": f(
                    summary.get("current_funding")
                ),
                "funding_8h": f(
                    summary.get("funding_8h")
                ),
            })

        if not rows:
            raise RuntimeError(
                "No eligible Deribit perpetual futures found."
            )

        result["futures"] = summarize_market(
            rows, futures=True
        )

        result["futures"]["oi_method"] = (
            "Estimated linear base quantity multiplied by mark price"
        )

        result["futures"]["settlement_currency"] = "USDC"

        equity_count = sum(
            r["class"] == "equity" for r in rows
        )

        commodity_count = sum(
            r["class"] == "commodity" for r in rows
        )

        print(
            f"[deribit] Loaded {len(rows)} perpetual futures.",
            file=sys.stderr,
        )

        print(
            f"[deribit] Equities: {equity_count} | "
            f"Commodities: {commodity_count}",
            file=sys.stderr,
        )

        if missing_oi:
            errors.append(
                f"Open interest unavailable for {missing_oi} markets."
            )

        if missing_volume:
            errors.append(
                f"USD volume unavailable for {missing_volume} markets; "
                "quote notional used where available."
            )

    except Exception as exc:
        errors.append(
            f"Futures market collection failed: {exc}"
        )

    if errors:
        result["_errors"] = errors

    return result


# ---------------------------------------------------------------------------
# Hyperliquid
# ---------------------------------------------------------------------------
HL_CRYPTO_BLOCKLIST = {
    "BTC", "ETH", "SOL", "XRP", "DOGE", "ADA", "LTC", "BNB", "BCH", "XMR", "SUI",
    "LINK", "ENA", "XPL", "ZEC", "PUMP", "FARTCOIN", "IP", "LIGHTER", "LIT", "HYPE",
    "USDE", "BTCD", "TOTAL2", "OTHERS", "PURRDAT", "QNT", "NIGHT",
}
HL_FOREX = {"EUR", "GBP", "JPY", "KRW", "DXY", "USD"}
HL_COMMODITY_KEYWORDS = {
    "GOLD", "GOLDJM", "GLDMINE", "SILVER", "SILVERJM", "COPPER", "OIL", "WTI", "WTIOIL",
    "BRENT", "BRENTOIL", "CL", "BZ", "NATGAS", "GAS", "PLATINUM", "PALLADIUM", "ALUMINIUM",
    "WHEAT", "CORN", "SOY", "URANIUM", "XAU", "XAG", "XPT", "XPD", "XCU",
}


def hl_classify(hip3_name):
    ticker = hip3_name.split(":")[-1]
    if ticker in HL_CRYPTO_BLOCKLIST or ticker in HL_FOREX:
        return None
    if ticker in HL_COMMODITY_KEYWORDS:
        return "commodity"
    return "equity"


def fetch_hyperliquid():
    dexs = http_json(
        "https://api.hyperliquid.xyz/info", method="POST", body={"type": "perpDexs"}
    )
    dex_names = [d["name"] for d in dexs if d]  # skip the null default entry

    all_rows = []

    def load_dex(dex_name):
        body = {"type": "metaAndAssetCtxs"}
        if dex_name:
            body["dex"] = dex_name
        meta, ctxs = http_json("https://api.hyperliquid.xyz/info", method="POST", body=body)
        rows = []
        for asset, ctx in zip(meta["universe"], ctxs):
            name = asset["name"]
            mark = f(ctx.get("markPx"))
            rows.append(
                {
                    "symbol": name,
                    "base": name,
                    "volume_usd": f(ctx.get("dayNtlVlm")),
                    "price": mark,
                    "change_pct": pct(mark - f(ctx.get("prevDayPx")), f(ctx.get("prevDayPx"))),
                    "class": hl_classify(name) if dex_name else None,
                    "oi_usd": f(ctx.get("openInterest")) * mark,
                }
            )
        return rows

    all_rows.extend(load_dex(None))  # main dex: crypto only, excluded from equity/commodity
    for name in dex_names:
        try:
            all_rows.extend(load_dex(name))
        except Exception:  # noqa: BLE001
            print(f"[hyperliquid] failed to load dex {name}", file=sys.stderr)

    fut_total = sum(r["volume_usd"] for r in all_rows)
    fut_equity = [r for r in all_rows if r["class"] == "equity"]
    fut_commodity = [r for r in all_rows if r["class"] == "commodity"]

    # Hyperliquid does have a real spot market — just no tokenized equity/commodity
    # products on it (unlike its HIP-3 perps), so this is a bare volume total with
    # no equity/commodity split.
    spot_section = None
    try:
        spot_meta, spot_ctxs = http_json(
            "https://api.hyperliquid.xyz/info", method="POST", body={"type": "spotMetaAndAssetCtxs"}
        )
        spot_rows = []
        for pair, ctx in zip(spot_meta["universe"], spot_ctxs):
            mark = f(ctx.get("markPx"))
            spot_rows.append(
                {
                    "symbol": pair["name"],
                    "base": pair["name"],
                    "volume_usd": f(ctx.get("dayNtlVlm")),
                    "price": mark,
                    "change_pct": pct(mark - f(ctx.get("prevDayPx")), f(ctx.get("prevDayPx"))),
                    "class": None,
                }
            )
        spot_total = sum(r["volume_usd"] for r in spot_rows)
        spot_section = {
            "total_volume_usd": spot_total,
            "equity_volume_usd": 0.0,
            "commodity_volume_usd": 0.0,
            "equity_pct": 0.0,
            "commodity_pct": 0.0,
            "equity_ranking": [],
            "commodity_ranking": [],
            "top100": top(spot_rows, "volume_usd", 100),
        }
    except Exception as e:  # noqa: BLE001
        print(f"[hyperliquid] spot fetch failed: {e}", file=sys.stderr)

    return {
        "spot": spot_section,
        "futures": {
            "total_volume_usd": fut_total,
            "equity_volume_usd": sum(r["volume_usd"] for r in fut_equity),
            "commodity_volume_usd": sum(r["volume_usd"] for r in fut_commodity),
            "equity_pct": pct(sum(r["volume_usd"] for r in fut_equity), fut_total),
            "commodity_pct": pct(sum(r["volume_usd"] for r in fut_commodity), fut_total),
            "equity_ranking": top(fut_equity, "volume_usd"),
            "commodity_ranking": top(fut_commodity, "volume_usd"),
            "top100_oi": top(all_rows, "oi_usd", 100),
            **oi_stats(all_rows),
        },
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
FETCHERS = {
    "binance": fetch_binance,
    "okx": fetch_okx,
    "coinbase": fetch_coinbase,
    "deribit": fetch_deribit,
    "hyperliquid": fetch_hyperliquid,
}


def build_aggregate(exchanges, section):
    total = equity = commodity = 0.0
    oi_total = oi_equity = oi_commodity = 0.0
    for ex in exchanges.values():
        sec = ex.get(section)
        if not sec:
            continue
        total += sec.get("total_volume_usd", 0)
        equity += sec.get("equity_volume_usd", 0)
        commodity += sec.get("commodity_volume_usd", 0)
        oi_total += sec.get("total_oi_usd", 0)
        oi_equity += sec.get("equity_oi_usd", 0)
        oi_commodity += sec.get("commodity_oi_usd", 0)
    result = {
        "total_volume_usd": total,
        "equity_volume_usd": equity,
        "commodity_volume_usd": commodity,
        "equity_pct": pct(equity, total),
        "commodity_pct": pct(commodity, total),
    }
    if oi_total:
        result.update(
            {
                "total_oi_usd": oi_total,
                "equity_oi_usd": oi_equity,
                "commodity_oi_usd": oi_commodity,
                "equity_oi_pct": pct(oi_equity, oi_total),
                "commodity_oi_pct": pct(oi_commodity, oi_total),
            }
        )
    return result


def compact_section(sec):
    if not sec:
        return None
    keys = ["total_volume_usd", "equity_volume_usd", "commodity_volume_usd"]
    if "total_oi_usd" in sec:
        keys += ["total_oi_usd", "equity_oi_usd", "commodity_oi_usd"]
    return {k: round(sec[k], 2) for k in keys if k in sec}


def append_history(output):
    snapshot = {
        "t": output["generated_at"],
        "agg": {
            "spot": compact_section(output["aggregate"]["spot"]),
            "futures": compact_section(output["aggregate"]["futures"]),
        },
    }
    for ex, sec in output["exchanges"].items():
        snapshot[ex] = {
            "spot": compact_section(sec.get("spot")),
            "futures": compact_section(sec.get("futures")),
        }
    with open("data/history.jsonl", "a") as fp:
        fp.write(json.dumps(snapshot, separators=(",", ":")) + "\n")


def main():
    exchanges = {}
    errors = []
    for name, fn in FETCHERS.items():
        try:
            print(f"Fetching {name}...", file=sys.stderr)
            exchanges[name] = fn()
            sub_errors = exchanges[name].pop("_errors", None)
            if sub_errors:
                errors.extend(f"{name}: {msg}" for msg in sub_errors)
        except Exception as e:  # noqa: BLE001
            errors.append(f"{name}: {e}")
            traceback.print_exc()
            exchanges[name] = {"spot": None, "futures": None}

    output = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "exchanges": exchanges,
        "aggregate": {
            "spot": build_aggregate(exchanges, "spot"),
            "futures": build_aggregate(exchanges, "futures"),
        },
        "errors": errors,
    }

    with open("data/data.json", "w") as fp:
        json.dump(output, fp, separators=(",", ":"))
    append_history(output)

    print(f"Wrote data/data.json ({'OK' if not errors else 'with errors: ' + str(errors)})")


if __name__ == "__main__":
    main()
