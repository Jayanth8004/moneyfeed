from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import math
import sys

import yfinance as yf


def finite(value):
    if value is None:
        return None
    try:
        num = float(value)
        return num if math.isfinite(num) else None
    except (TypeError, ValueError):
        return None


def fetch_quote_and_history(ticker_symbol: str, period: str = "1y"):
    ticker = yf.Ticker(ticker_symbol)
    hist = ticker.history(period=period, interval="1d", auto_adjust=True)
    meta = getattr(ticker, "history_metadata", None) or {}

    bars = []
    if hist is not None and not hist.empty:
        for idx, row in hist.iterrows():
            close_v = finite(row.get("Close"))
            open_v = finite(row.get("Open"))
            high_v = finite(row.get("High"))
            low_v = finite(row.get("Low"))
            vol_v = finite(row.get("Volume")) or 0.0
            if not all(v and v > 0 for v in (close_v, open_v, high_v, low_v)):
                continue
            high_v = max(high_v, open_v, close_v)
            low_v = min(low_v, open_v, close_v)
            date_str = idx.strftime("%Y-%m-%d")
            bars.append(
                {
                    "tradingDate": date_str,
                    "open": open_v,
                    "high": high_v,
                    "low": low_v,
                    "close": close_v,
                    "volume": max(0, int(round(vol_v))),
                }
            )

    last_bar = bars[-1] if bars else None
    prev_bar = bars[-2] if len(bars) >= 2 else None
    price = finite(meta.get("regularMarketPrice")) or (last_bar["close"] if last_bar else None)
    pct_hint = finite(meta.get("regularMarketChangePercent"))
    prev_close = None
    if price is not None and pct_hint is not None and pct_hint != -100:
        prev_close = price / (1.0 + pct_hint / 100.0)
    if prev_close is None and prev_bar is not None:
        prev_close = prev_bar["close"]
    if prev_close is None:
        try:
            prev_close = finite(ticker.fast_info.get("previousClose"))
        except Exception:
            prev_close = None

    if price is None or price <= 0:
        raise ValueError(f"No live price available for {ticker_symbol}")

    payload = {
        "symbol": ticker_symbol.replace(".NS", ""),
        "companyName": meta.get("longName") or meta.get("shortName") or ticker_symbol.replace(".NS", ""),
        "sector": None,
        "industry": None,
        "price": price,
        "previousClose": prev_close,
        "open": (last_bar["open"] if last_bar else None),
        "dayHigh": finite(meta.get("regularMarketDayHigh")) or (last_bar["high"] if last_bar else None),
        "dayLow": finite(meta.get("regularMarketDayLow")) or (last_bar["low"] if last_bar else None),
        "volume": int(round(finite(meta.get("regularMarketVolume")) or (last_bar["volume"] if last_bar else 0))) or None,
        "fiftyTwoWeekHigh": finite(meta.get("fiftyTwoWeekHigh")),
        "fiftyTwoWeekLow": finite(meta.get("fiftyTwoWeekLow")),
        "marketState": meta.get("marketState") or "CLOSED",
        "retrievedAt": datetime.now(timezone.utc).isoformat(),
        "bars": bars,
    }
    return payload


def _fetch_single_pulse(sym_label):
    sym, label = sym_label
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        t = yf.Ticker(sym)
        hist = t.history(period="1mo", interval="1d")
        meta = getattr(t, "history_metadata", None) or {}
        closes = [finite(v) for v in hist["Close"].tolist()] if hist is not None and not hist.empty else []
        closes = [c for c in closes if c is not None and c > 0]
        price = finite(meta.get("regularMarketPrice")) or (closes[-1] if closes else None)
        if price is None:
            return None

        pct_hint = finite(meta.get("regularMarketChangePercent"))
        prev = None
        if pct_hint is not None and pct_hint != -100:
            prev = price / (1.0 + pct_hint / 100.0)
        elif len(closes) > 1:
            prev = closes[-2]

        change = (price - prev) if prev is not None else None
        pct = ((change / prev) * 100.0) if (change is not None and prev) else pct_hint
        return {
            "id": sym,
            "label": label,
            "price": price,
            "previousClose": prev,
            "change": change,
            "changePercent": pct,
            "marketState": meta.get("marketState") or "CLOSED",
            "retrievedAt": now_iso,
            "sparkline": closes[-22:],
        }
    except Exception:
        return None


def fetch_pulse():
    indices = [
        ("^NSEI", "NIFTY 50"),
        ("^NSEBANK", "NIFTY BANK"),
        ("^BSESN", "BSE SENSEX"),
        ("^INDIAVIX", "INDIA VIX"),
    ]
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(_fetch_single_pulse, indices))
    return [item for item in results if item is not None]


def search_nse(query: str):
    res = yf.Search(query, max_results=20, news_count=0)
    quotes = getattr(res, "quotes", []) or []
    matches = []
    seen = set()
    for item in quotes:
        if item.get("exchange") != "NSI" or item.get("quoteType") != "EQUITY":
            continue
        raw_sym = item.get("symbol", "")
        sym = raw_sym.replace(".NS", "").upper()
        if not sym or sym in seen:
            continue
        seen.add(sym)
        matches.append(
            {
                "symbol": sym,
                "companyName": item.get("longname") or item.get("shortname") or sym,
                "sector": item.get("sector"),
                "industry": item.get("industry"),
            }
        )
    return matches


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: yfinance_fetch.py <quote|pulse|search> ...")
    cmd = sys.argv[1]
    if cmd == "quote":
        ticker = sys.argv[2]
        period = sys.argv[3] if len(sys.argv) > 3 else "1y"
        print(json.dumps(fetch_quote_and_history(ticker, period)))
    elif cmd == "pulse":
        print(json.dumps(fetch_pulse()))
    elif cmd == "search":
        query = sys.argv[2]
        print(json.dumps(search_nse(query)))
    else:
        raise SystemExit(f"Unknown command: {cmd}")


if __name__ == "__main__":
    main()
