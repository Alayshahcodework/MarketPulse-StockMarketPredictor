import io
import math
import urllib.request
import zlib
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
import yfinance as yf

NASDAQ_LISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt"
OTHER_LISTED_URL = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt"
CATALOG_TIMEOUT_SECONDS = 10

# Used for search suggestions when the full NASDAQ/NYSE list cannot be downloaded.
FALLBACK_CATALOG = {
    "AAPL": "Apple Inc.",
    "MSFT": "Microsoft Corporation",
    "GOOGL": "Alphabet Inc. Class A",
    "AMZN": "Amazon.com, Inc.",
    "META": "Meta Platforms, Inc.",
    "NVDA": "NVIDIA Corporation",
    "TSLA": "Tesla, Inc.",
    "NFLX": "Netflix, Inc.",
    "AMD": "Advanced Micro Devices, Inc.",
    "INTC": "Intel Corporation",
    "JPM": "JPMorgan Chase & Co.",
    "V": "Visa Inc.",
    "MA": "Mastercard Incorporated",
    "WMT": "Walmart Inc.",
    "KO": "The Coca-Cola Company",
    "DIS": "The Walt Disney Company",
    "BA": "The Boeing Company",
    "XOM": "Exxon Mobil Corporation",
    "SPY": "SPDR S&P 500 ETF Trust",
    "QQQ": "Invesco QQQ Trust",
}

# Need at least this many daily closes to compute the indicators meaningfully.
MIN_LIVE_ROWS = 30


def _last(series: pd.Series) -> Optional[float]:
    """Last value of a series as a float, or None if it is missing (e.g. not enough history)."""
    value = float(series.iloc[-1])
    return None if math.isnan(value) or math.isinf(value) else value


def _finite(value: Optional[float], default: float = 0.0) -> float:
    return default if value is None or math.isnan(value) or math.isinf(value) else float(value)


class StockAnalysisService:

    def __init__(self) -> None:
        self.catalog: Dict[str, str] = {}
        self.options: List[str] = []
        self._load_ticker_catalog()

    def _fetch_listing(self, url: str) -> pd.DataFrame:
        with urllib.request.urlopen(url, timeout=CATALOG_TIMEOUT_SECONDS) as response:
            text = response.read().decode("utf-8", errors="replace")
        return pd.read_csv(io.StringIO(text), sep="|", dtype=str, keep_default_na=False)

    def _load_ticker_catalog(self) -> None:
        """Download the full NASDAQ/NYSE/AMEX ticker list and build the search catalog."""
        try:
            nasdaq = self._fetch_listing(NASDAQ_LISTED_URL)
            other = self._fetch_listing(OTHER_LISTED_URL)

            # The last row of each file is a "File Creation Time" footer, not a ticker.
            nasdaq = nasdaq.iloc[:-1][["Symbol", "Security Name"]]
            other = other.iloc[:-1][["ACT Symbol", "Security Name"]].rename(columns={"ACT Symbol": "Symbol"})

            all_tickers = pd.concat([nasdaq, other]).drop_duplicates(subset="Symbol")
            all_tickers["Symbol"] = all_tickers["Symbol"].astype(str).str.strip().str.upper()
            all_tickers["Security Name"] = all_tickers["Security Name"].astype(str).str.strip()
            all_tickers = all_tickers[all_tickers["Symbol"] != ""]

            self.catalog = {
                symbol: (name or symbol)
                for symbol, name in zip(all_tickers["Symbol"], all_tickers["Security Name"])
            }
            print(f"Loaded {len(self.catalog)} tickers")
        except Exception as exc:
            print(f"Could not load full ticker list ({exc}). Using a small fallback catalog.")
            self.catalog = dict(FALLBACK_CATALOG)
        self.options = [f"{symbol} - {name}" for symbol, name in self.catalog.items()]

    def search_symbols(self, query: str) -> List[Dict[str, str]]:
        if not query:
            return [{"symbol": key, "name": value} for key, value in list(self.catalog.items())[:8]]

        normalized = str(query).strip().lower()
        exact, prefix, contains = [], [], []
        for symbol, name in self.catalog.items():
            symbol_text = symbol.lower()
            item = {"symbol": symbol, "name": name}
            if symbol_text == normalized:
                exact.append(item)
            elif symbol_text.startswith(normalized):
                prefix.append(item)
            elif normalized in symbol_text or normalized in name.lower():
                contains.append(item)
        return (exact + prefix + contains)[:8]

    def analyze_symbol(self, symbol: str, ma_window: int) -> Dict[str, object]:
        frame, is_live = self._download_frame(symbol)
        company = self.catalog.get(symbol, symbol)

        close = frame["Close"].astype(float).reset_index(drop=True)
        volume = frame["Volume"].astype(float).reset_index(drop=True)

        ma_series = close.rolling(window=ma_window).mean()
        ma_5 = _last(close.rolling(5).mean())
        ma_20 = _last(close.rolling(20).mean())
        ma_30 = _last(close.rolling(30).mean())
        ma_252 = _last(close.rolling(252).mean())

        rsi = self._calculate_rsi(close)
        macd, signal = self._calculate_macd(close)
        volume_change = self._calculate_volume_change(volume)
        price = float(close.iloc[-1])
        previous_close = float(close.iloc[-2])
        recent_change = (price / previous_close - 1) * 100 if previous_close else 0.0

        features = {
            "return_1": _finite(_last(close.pct_change())),
            "return_5": _finite(_last(close.pct_change(5))),
            "return_20": _finite(_last(close.pct_change(20))),
            "ma_spread": _finite(_last(ma_series - close)),
            "rsi": _finite(rsi, 50.0),
            "macd": _finite(macd),
            "volume_change": _finite(volume_change),
            "recent_change": _finite(recent_change),
        }

        def rounded(value: Optional[float]) -> Optional[float]:
            return None if value is None else round(value, 2)

        return {
            "company": company,
            "price": price,
            "previous_close": previous_close,
            "moving_averages": [
                {"label": "5D", "value": rounded(ma_5)},
                {"label": "20D", "value": rounded(ma_20)},
                {"label": "1M", "value": rounded(ma_30)},
                {"label": "1Y", "value": rounded(ma_252)},
            ],
            "indicators": {
                "rsi": round(_finite(rsi, 50.0), 2),
                "macd": round(_finite(macd), 2),
                "signal": round(_finite(signal), 2),
                "volume_change": round(_finite(volume_change), 2),
                "momentum": round(_finite(recent_change), 2),
            },
            "features": features,
            "news": self._build_news(symbol),
            "quarter_snapshot": self._build_quarter_snapshot(symbol),
            "data_source": "live" if is_live else "demo",
            "live_status": "Live Yahoo Finance data" if is_live else "Offline demo data (Yahoo Finance unavailable)",
        }

    def _download_frame(self, symbol: str) -> Tuple[pd.DataFrame, bool]:
        """Return (daily price frame, is_live). Falls back to generated demo data if Yahoo fails."""
        try:
            # Ticker.history is used instead of yf.download: it returns single-level columns
            # and does not share global state between concurrent requests.
            data = yf.Ticker(symbol).history(period="2y", interval="1d", auto_adjust=False)
            if data is None or data.empty:
                raise ValueError("No data returned")
            if isinstance(data.columns, pd.MultiIndex):
                data.columns = data.columns.get_level_values(0)
            data = data.dropna(subset=["Close"])
            if len(data) < MIN_LIVE_ROWS:
                raise ValueError(f"Only {len(data)} rows of history")
            return data.reset_index(), True
        except Exception as exc:
            print(f"Yahoo Finance unavailable for {symbol} ({exc}). Using demo data.")
            return self._build_demo_frame(symbol), False

    def _build_demo_frame(self, symbol: str) -> pd.DataFrame:
        """Synthetic, clearly-labelled sample data so the app still works offline."""
        # Seed per symbol so different tickers get different (but repeatable) demo series.
        rng = np.random.default_rng(zlib.crc32(symbol.encode("utf-8")))
        base_price = float(rng.uniform(40, 400))
        prices = [base_price]
        for _ in range(500):
            prices.append(prices[-1] * (1 + rng.normal(0.0005, 0.018)))
        # Oldest first, newest last: the analysis reads the latest price from the end.
        return pd.DataFrame({
            "Date": pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=len(prices)),
            "Close": prices,
            "Volume": rng.integers(100_000, 600_000, size=len(prices)),
        })

    def _build_news(self, symbol: str) -> List[Dict[str, str]]:
        # Placeholder headlines: there is no live news integration yet. The UI labels these as samples.
        headlines = [
            f"{symbol} shows renewed institutional interest after a stronger-than-expected trend.",
            f"Analysts remain constructive on {symbol} following supportive technicals and improving volumes.",
            f"{symbol} is attracting attention as market breadth improves and risk appetite returns.",
        ]
        return [{"title": title, "source": "Sample headline (not live news)"} for title in headlines]

    def _build_quarter_snapshot(self, symbol: str) -> Dict[str, object]:
        # Placeholder only: no fundamentals are fetched. Not shown in the UI.
        return {
            "label": "Placeholder quarter snapshot (no fundamentals data source yet)",
            "revenue_trend": None,
            "profitability": None,
            "summary": f"Fundamental data for {symbol} is not available in this prototype.",
        }

    def _calculate_rsi(self, prices: pd.Series, period: int = 14) -> float:
        delta = prices.diff()
        up = delta.clip(lower=0)
        down = -1 * delta.clip(upper=0)
        ma_up = up.rolling(window=period).mean()
        ma_down = down.rolling(window=period).mean()
        rs = ma_up / ma_down.replace(0, np.nan)
        rsi = 100 - (100 / (1 + rs))
        return float(rsi.fillna(50).iloc[-1])

    def _calculate_macd(self, prices: pd.Series) -> Tuple[float, float]:
        ema_12 = prices.ewm(span=12, adjust=False).mean()
        ema_26 = prices.ewm(span=26, adjust=False).mean()
        macd = ema_12 - ema_26
        signal = macd.ewm(span=9, adjust=False).mean()
        return float(macd.iloc[-1]), float(signal.iloc[-1])

    def _calculate_volume_change(self, volume: pd.Series) -> float:
        previous = float(volume.iloc[-2])
        return ((float(volume.iloc[-1]) / previous) - 1) * 100 if previous else 0.0
