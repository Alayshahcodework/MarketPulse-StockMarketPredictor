import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL, getAnalysis, getHealth, searchSymbols } from './api.js';

const QUICK_PICKS = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN'];
const DEFAULT_SYMBOL = 'AAPL';

const MA_LABELS = {
  '5D': '5-day',
  '20D': '20-day',
  '1M': '1-month (30d)',
  '1Y': '1-year (252d)',
};

function formatPrice(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const maxDigits = Math.abs(value) < 1 ? 4 : 2;
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: maxDigits });
}

function formatSigned(value, suffix = '') {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}${suffix}`;
}

function trend(value) {
  if (value > 0) return 'up';
  if (value < 0) return 'down';
  return 'flat';
}

function useDelayedFlag(active, delayMs) {
  const [flag, setFlag] = useState(false);
  useEffect(() => {
    if (!active) {
      setFlag(false);
      return undefined;
    }
    const timer = setTimeout(() => setFlag(true), delayMs);
    return () => clearTimeout(timer);
  }, [active, delayMs]);
  return flag;
}

function StatusPill({ status }) {
  const labels = { checking: 'Connecting…', online: 'API online', offline: 'API offline' };
  return (
    <span className={`status-pill ${status}`}>
      <span className="dot" />
      {labels[status]}
    </span>
  );
}

function SearchBox({ onSelect }) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      setSearching(false);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      searchSymbols(trimmed, { signal: controller.signal })
        .then((results) => {
          setSuggestions(results);
          setActive(-1);
        })
        .catch((err) => {
          if (err.name !== 'AbortError') setSuggestions([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function choose(symbol) {
    const clean = symbol.trim().toUpperCase();
    if (!clean) return;
    setQuery(clean);
    setOpen(false);
    setActive(-1);
    onSelect(clean);
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, suggestions.length - 1));
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, -1));
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (open && active >= 0 && suggestions[active]) {
      choose(suggestions[active].symbol);
    } else {
      choose(query);
    }
  }

  const showList = open && query.trim() && (suggestions.length > 0 || !searching);

  return (
    <section className="card search-card">
      <form className="search" onSubmit={handleSubmit} role="search">
        <div className="search-field">
          <input
            type="text"
            value={query}
            placeholder="Search a ticker or company, e.g. AAPL or Microsoft"
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={handleKeyDown}
            role="combobox"
            aria-label="Stock symbol or company name"
            aria-expanded={Boolean(showList)}
            aria-controls="symbol-suggestions"
            aria-activedescendant={active >= 0 ? `suggestion-${active}` : undefined}
            autoComplete="off"
            spellCheck="false"
          />
          {searching && <span className="spinner small" aria-hidden="true" />}
          {showList && (
            <ul className="suggestions" id="symbol-suggestions" role="listbox">
              {suggestions.length === 0 ? (
                <li className="suggestion empty">No matches. Press Enter to try “{query.trim().toUpperCase()}” anyway.</li>
              ) : (
                suggestions.map((item, index) => (
                  <li
                    key={item.symbol}
                    id={`suggestion-${index}`}
                    role="option"
                    aria-selected={index === active}
                    className={`suggestion ${index === active ? 'active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(item.symbol)}
                    onMouseEnter={() => setActive(index)}
                  >
                    <span className="suggestion-symbol">{item.symbol}</span>
                    <span className="suggestion-name">{item.name}</span>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        <button type="submit" className="primary">Analyze</button>
      </form>
      <div className="quick-picks">
        <span className="muted">Try:</span>
        {QUICK_PICKS.map((symbol) => (
          <button key={symbol} type="button" className="chip" onClick={() => choose(symbol)}>
            {symbol}
          </button>
        ))}
      </div>
    </section>
  );
}

function Overview({ data }) {
  const change = data.price - data.previous_close;
  const changePct = data.previous_close ? (change / data.previous_close) * 100 : 0;
  const isLive = data.data_source === 'live';
  return (
    <section className="card overview">
      <div className="card-head">
        <div>
          <h2 className="symbol">{data.symbol}</h2>
          <p className="company">{data.company}</p>
        </div>
        <span className={`source-badge ${isLive ? 'live' : 'demo'}`}>{isLive ? 'Live data' : 'Sample data'}</span>
      </div>
      <div className="price-row">
        <span className="price">{formatPrice(data.price)}</span>
        <span className={`change ${trend(change)}`}>
          {formatSigned(change)} ({formatSigned(changePct, '%')})
        </span>
      </div>
      <p className="muted small">
        Previous close {formatPrice(data.previous_close)} · {data.live_status}
      </p>
    </section>
  );
}

function PredictionCard({ prediction, explanation }) {
  const bullish = prediction.direction === 'bullish';
  const confidence = Math.min(100, Math.max(0, prediction.confidence));
  return (
    <section className="card prediction">
      <div className="card-head">
        <h2>Outlook</h2>
        <span className="tag">Heuristic score</span>
      </div>
      <div className={`direction ${bullish ? 'up' : 'down'}`}>{bullish ? '▲ Bullish' : '▼ Bearish'}</div>
      <div
        className="meter"
        role="meter"
        aria-label="Confidence"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={confidence}
      >
        <div className={`meter-fill ${bullish ? 'up' : 'down'}`} style={{ width: `${confidence}%` }} />
      </div>
      <p className="muted small">
        Confidence {confidence.toFixed(1)}% · score {prediction.probability.toFixed(3)} (0.500 = neutral)
      </p>
      <p className="explanation">{explanation}</p>
      <p className="disclaimer">
        A lightweight, logistic-regression-style score built from a few technical indicators. It is not a
        trained or validated forecaster. “Confidence” only measures how far the score is from neutral, not the
        chance the call is right. Not financial advice.
      </p>
    </section>
  );
}

function MovingAverages({ items, price }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>Moving averages</h2>
      </div>
      <div className="tiles">
        {items.map((item) => {
          const hasValue = item.value !== null && item.value !== undefined;
          const diffPct = hasValue && item.value ? ((price - item.value) / item.value) * 100 : null;
          return (
            <div className="tile" key={item.label}>
              <span className="tile-label">{MA_LABELS[item.label] || item.label}</span>
              <span className="tile-value">{hasValue ? formatPrice(item.value) : 'n/a'}</span>
              <span className={`tile-note ${diffPct === null ? '' : trend(diffPct)}`}>
                {diffPct === null
                  ? 'Not enough history'
                  : `Price ${Math.abs(diffPct).toFixed(1)}% ${diffPct >= 0 ? 'above' : 'below'}`}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Indicators({ indicators }) {
  const { rsi, macd, signal, volume_change: volumeChange, momentum } = indicators;
  const rsiZone = rsi >= 70 ? 'Overbought' : rsi <= 30 ? 'Oversold' : 'Neutral';
  const macdGap = macd - signal;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Momentum &amp; volume</h2>
      </div>
      <div className="tiles">
        <div className="tile">
          <span className="tile-label">RSI (14)</span>
          <span className="tile-value">{rsi.toFixed(1)}</span>
          <div className="rsi-bar" aria-hidden="true">
            <div className="rsi-zone low" />
            <div className="rsi-zone high" />
            <div className="rsi-marker" style={{ left: `${Math.min(100, Math.max(0, rsi))}%` }} />
          </div>
          <span className="tile-note">{rsiZone}</span>
        </div>
        <div className="tile">
          <span className="tile-label">MACD (12, 26, 9)</span>
          <span className="tile-value">{formatSigned(macd)}</span>
          <span className={`tile-note ${trend(macdGap)}`}>
            {macdGap >= 0 ? 'Above' : 'Below'} signal line ({formatSigned(signal)})
          </span>
        </div>
        <div className="tile">
          <span className="tile-label">Volume change</span>
          <span className={`tile-value ${trend(volumeChange)}`}>{formatSigned(volumeChange, '%')}</span>
          <span className="tile-note">vs previous session</span>
        </div>
        <div className="tile">
          <span className="tile-label">Momentum</span>
          <span className={`tile-value ${trend(momentum)}`}>{formatSigned(momentum, '%')}</span>
          <span className="tile-note">last-day price move</span>
        </div>
      </div>
    </section>
  );
}

function NewsPanel({ sentiment, news }) {
  const tone = (sentiment?.tone || 'Neutral').toLowerCase();
  return (
    <section className="card">
      <div className="card-head">
        <h2>News summary</h2>
        <span className={`tone ${tone}`}>{sentiment?.tone || 'Neutral'}</span>
      </div>
      <p className="notice small">
        Sample headlines: there is no live news feed yet, so these are placeholders and the tone comes from a
        simple keyword scan of them.
      </p>
      <p>{sentiment?.summary}</p>
      <ul className="news-list">
        {news.map((item) => (
          <li key={item.title}>
            <span>{item.title}</span>
            <span className="muted small">{item.source}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LoadingState({ slow }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      <div>
        <p>Fetching prices and computing indicators…</p>
        {slow && (
          <p className="muted small">
            Still working. A free-tier backend can take up to a minute to wake up after being idle.
          </p>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [apiStatus, setApiStatus] = useState('checking');
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const controllerRef = useRef(null);
  const slow = useDelayedFlag(loading, 5000);

  useEffect(() => {
    const controller = new AbortController();
    getHealth({ signal: controller.signal })
      .then(() => setApiStatus('online'))
      .catch((err) => {
        if (err.name !== 'AbortError') setApiStatus('offline');
      });
    return () => controller.abort();
  }, []);

  const analyze = useCallback((symbol) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    getAnalysis(symbol, { signal: controller.signal })
      .then((data) => {
        setAnalysis(data);
        setApiStatus('online');
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (controllerRef.current === controller) setLoading(false);
      });
  }, []);

  useEffect(() => {
    analyze(DEFAULT_SYMBOL);
    return () => controllerRef.current?.abort();
  }, [analyze]);

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="logo" aria-hidden="true">◆</span>
          <div>
            <h1>MarketPulse Predictor</h1>
            <p className="muted small">Technical indicators and a simple heuristic outlook for US stocks</p>
          </div>
        </div>
        <StatusPill status={apiStatus} />
      </header>

      <main className="container">
        <SearchBox onSelect={analyze} />

        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}

        {analysis?.data_source === 'demo' && !loading && (
          <div className="alert warning" role="status">
            Showing sample data for {analysis.symbol}: Yahoo Finance was unavailable or had no data for this
            symbol, so prices and indicators below are generated, not real.
          </div>
        )}

        {loading && <LoadingState slow={slow} />}

        {analysis && (
          <div className={`results ${loading ? 'is-loading' : ''}`}>
            <div className="grid two">
              <Overview data={analysis} />
              <PredictionCard prediction={analysis.prediction} explanation={analysis.explanation} />
            </div>
            <MovingAverages items={analysis.moving_averages} price={analysis.price} />
            <Indicators indicators={analysis.indicators} />
            <NewsPanel sentiment={analysis.sentiment} news={analysis.news || []} />
          </div>
        )}
      </main>

      <footer className="footer muted small">
        <p>
          Prices from Yahoo Finance via yfinance, with a sample-data fallback when it is unavailable. Educational
          prototype, not financial advice.
        </p>
        <p>API: {API_URL}</p>
      </footer>
    </div>
  );
}
