# MarketPulse Predictor

MarketPulse Predictor is a full-stack stock analysis prototype: a Flask API that computes technical indicators from Yahoo Finance data, and a React + Vite dashboard that shows them alongside a simple bullish/bearish outlook.

The outlook comes from a lightweight, logistic-regression-style **heuristic score**. It is not a trained or validated forecaster (see [How the prediction works](#how-the-prediction-works)). This is a learning project, not financial advice.

## Demo

> If Yahoo Finance is unavailable (network issues, rate limiting, or an unknown symbol), the API falls back to **generated sample data** so the app keeps working. The dashboard shows a "Sample data" badge and a warning banner whenever this happens, so sample numbers are never presented as real prices. The news headlines are always placeholders for now.

## Features

- Stock search with suggestions from the NASDAQ/NYSE/AMEX listings (keyboard navigable)
- Moving averages: 5-day, 20-day, 1-month (30 trading days), 1-year (252 trading days)
- RSI (14), MACD (12, 26, 9) with signal line, volume change, and last-day price momentum
- Bullish/bearish outlook with a confidence value and a plain-language explanation
- News summary panel: keyword-based tone over **sample** headlines (no live news feed yet)
- Loading, error, cold-start and sample-data states

## Project Structure

```text
.
├── render.yaml               # Render Blueprint for the backend
├── backend/
│   ├── app.py                # Flask app and API routes
│   ├── gunicorn.conf.py      # Production server settings (auto-loaded by gunicorn)
│   ├── requirements.txt
│   ├── training_Data.py      # Experimental offline training script (not used by the API)
│   └── services/
│       ├── __init__.py
│       ├── model_service.py  # Heuristic outlook score
│       ├── news_service.py   # Keyword tone of headlines
│       └── stock_service.py  # Price data, indicators, demo fallback, ticker search
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── api.js            # API client (reads VITE_API_URL)
        ├── main.jsx
        └── styles.css
```

## Tech Stack

- **Backend:** Python 3.12+ (tested on 3.14), Flask, Flask-CORS, gunicorn, pandas, numpy, scikit-learn, yfinance
- **Frontend:** React 18, Vite 5, plain CSS

## Local Setup

### 1. Clone

```bash
git clone https://github.com/Alayshahcodework/MarketPulse-StockMarketPredictor.git
cd MarketPulse-StockMarketPredictor
```

### 2. Backend

```bash
cd backend
python -m venv .venv

# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
python app.py
```

The API runs at http://127.0.0.1:5000. On Windows you can use `py app.py` if `python` is not on your PATH. Set `FLASK_DEBUG=1` for auto-reload and the debugger (local only).

### 3. Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

The app runs at http://localhost:5173 and calls the API at `http://127.0.0.1:5000` by default. To point it somewhere else, copy `.env.example` to `.env.local` and change `VITE_API_URL`.

To check a production build locally: `npm run build` (output in `frontend/dist`).

## Environment Variables

### Backend (`backend/`)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `FRONTEND_URL` | In production | none | Origin(s) allowed by CORS, e.g. `https://your-app.vercel.app`. Comma-separate several. No trailing slash needed. `http://localhost:5173` and `http://127.0.0.1:5173` are always allowed for development. |
| `PORT` | No | `5000` (`python app.py`), `8000` (gunicorn) | Port to listen on. Render sets this automatically. |
| `FLASK_DEBUG` | No | `0` | `1` enables the Flask debugger and reloader. Local development only. |
| `PYTHON_VERSION` | Render only | set in `render.yaml` | Python version Render installs (`3.14.7`). |
| `WEB_CONCURRENCY`, `GUNICORN_THREADS` | No | `1`, `4` | Gunicorn workers and threads per worker. |

### Frontend (`frontend/`)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `VITE_API_URL` | In production | `http://127.0.0.1:5000` | Base URL of the Flask API, e.g. `https://marketpulse-api.onrender.com`. Read at **build time**, so redeploy the frontend after changing it. |

Never put secrets in `VITE_*` variables: they are embedded in the public JavaScript bundle. `.env` files are git-ignored; only `.env.example` is committed.

## Deployment

Deploy the backend first so you have its URL for the frontend.

### 1. Backend on Render

**Option A: Blueprint (uses `render.yaml`)**

1. In the Render dashboard choose **New > Blueprint** and select this repository.
2. When prompted for `FRONTEND_URL`, enter your Vercel URL (or leave it for now and set it after step 2 below).
3. Deploy, then note the service URL, e.g. `https://marketpulse-api.onrender.com`.

**Option B: Manual web service**

| Setting | Value |
| --- | --- |
| Runtime | Python 3 |
| Root Directory | `backend` |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `gunicorn app:app` |
| Health Check Path | `/api/health` |
| Environment | `PYTHON_VERSION=3.14.7`, `FRONTEND_URL=https://your-app.vercel.app` |

Check it with `https://<your-service>.onrender.com/api/health`.

### 2. Frontend on Vercel

| Setting | Value |
| --- | --- |
| Framework Preset | Vite |
| Root Directory | `frontend` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | `npm install` (default) |
| Environment Variable | `VITE_API_URL=https://<your-service>.onrender.com` |

### 3. Connect them

Set `FRONTEND_URL` on Render to your Vercel production URL (for example `https://marketpulse.vercel.app`) and let it redeploy. Without this, the browser blocks API calls with a CORS error. Vercel preview deployments use different URLs; add them comma-separated if you need them.

**Notes on the free tiers:** a free Render service sleeps when idle, so the first request after a while can take up to a minute (the UI shows a notice). Yahoo Finance sometimes rate-limits cloud servers; when that happens you will see the sample-data banner instead of live prices.

## API Endpoints

### Health check

```http
GET /api/health
```

```json
{ "status": "ok", "service": "stock-market-predictor" }
```

### Stock search suggestions

```http
GET /api/search?query=apple
```

Returns up to 8 `{ "symbol", "name" }` matches, exact and prefix symbol matches first.

### Stock analysis

```http
GET /api/analysis?symbol=AAPL
```

Optional `ma_window` (2 to 252, default 20) sets the window for the `ma_spread` feature. The response includes `price`, `previous_close`, `moving_averages`, `indicators` (`rsi`, `macd`, `signal`, `volume_change`, `momentum`), `prediction` (`direction`, `confidence`, `probability`, `method`), `explanation`, `sentiment`, `news`, and `data_source` (`"live"` or `"demo"`). Invalid symbols or parameters return HTTP 400 with an `error` message. A moving average is `null` when there is not enough history to compute it.

## How the Prediction Works

The API computes a handful of technical features from recent daily prices and turns them into a score with a fixed, hand-written formula:

```text
score       = 1-day return + (RSI - 50) / 100 + 1-day % change / 100
probability = 0.5 + clamp(score / 10, -0.45, 0.45)
direction   = bullish if probability >= 0.5, else bearish
confidence  = |probability - 0.5| x 200
```

It is called "logistic-regression-style" because it maps features to a probability-like number around 0.5, but **no model is trained or validated at runtime**. `model_service.py` creates a scikit-learn `LogisticRegression` but never fits it, so the formula above is always used. "Confidence" only measures how far the score is from neutral. It is not the chance that the call is right, and values are usually small.

`backend/training_Data.py` is an experimental script that trains a real logistic regression on the same features for 10 large-cap stocks and saves `trained_model.pkl`. The API does not load that file. In a test run (December 2026) it scored about 50% accuracy on held-out data, no better than always guessing the more common outcome, which is a good reminder that these indicators alone have little next-day predictive power.

## Future Improvements

- Live news headlines and a real sentiment model
- Load and properly evaluate a trained model instead of the heuristic
- Interactive price charts
- Fundamentals data for the quarter snapshot (currently a placeholder, not shown in the UI)
- Upgrade Vite to 6.4.6 or later (current Vite 5 has advisories that affect the dev server only)
- User accounts and saved watchlists

## License

This project is provided as a learning and prototyping project.
