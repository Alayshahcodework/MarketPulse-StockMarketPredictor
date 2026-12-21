import os
import re

from flask import Flask, jsonify, request
from flask_cors import CORS

from services.model_service import LogisticRegressionPredictor
from services.news_service import NewsSentimentService
from services.stock_service import StockAnalysisService

# Origins that are always allowed so local development works out of the box.
DEV_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]

# Ticker symbols: letters, digits and a few separators used by Yahoo (BRK-B, BRK.B, ^GSPC).
SYMBOL_PATTERN = re.compile(r"^[A-Z0-9.\-^=]{1,15}$")


def allowed_origins() -> list:
    """FRONTEND_URL may hold one URL or a comma-separated list (e.g. production + preview)."""
    configured = os.environ.get("FRONTEND_URL", "")
    origins = [origin.strip().rstrip("/") for origin in configured.split(",") if origin.strip()]
    return origins + DEV_ORIGINS


app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": allowed_origins()}})

stock_service = StockAnalysisService()
model_service = LogisticRegressionPredictor()
news_service = NewsSentimentService()


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "service": "stock-market-predictor"})


@app.get("/api/search")
def search_stocks():
    query = (request.args.get("query", "") or "").strip().lower()
    results = stock_service.search_symbols(query)
    return jsonify({"results": results})


@app.get("/api/analysis")
def analyze_stock():
    symbol = (request.args.get("symbol", "AAPL") or "AAPL").upper().strip()
    if not SYMBOL_PATTERN.match(symbol):
        return jsonify({"error": f"'{symbol}' is not a valid ticker symbol."}), 400

    try:
        ma_window = int(request.args.get("ma_window", 20))
    except ValueError:
        return jsonify({"error": "ma_window must be a whole number."}), 400
    ma_window = max(2, min(ma_window, 252))

    analysis = stock_service.analyze_symbol(symbol=symbol, ma_window=ma_window)
    prediction = model_service.predict_signal(analysis["features"])
    sentiment = news_service.analyze(symbol=symbol, headlines=analysis.get("news", []))
    indicators = analysis["indicators"]

    explanation = (
        f"The heuristic score for {analysis['company']} leans {prediction['direction']} "
        f"({prediction['confidence']:.0f}% signal strength). Inputs: RSI {indicators['rsi']:.1f}, "
        f"MACD {indicators['macd']:.2f}, volume change {indicators['volume_change']:.1f}%, "
        f"last-day move {indicators['momentum']:.2f}%. This is a rule-based score, not a trained forecast."
    )

    return jsonify(
        {
            "symbol": symbol,
            "company": analysis["company"],
            "price": analysis["price"],
            "previous_close": analysis["previous_close"],
            "moving_averages": analysis["moving_averages"],
            "indicators": indicators,
            "sentiment": sentiment,
            "news": analysis.get("news", []),
            "quarter_snapshot": analysis.get("quarter_snapshot", {}),
            "prediction": prediction,
            "explanation": explanation,
            "data_source": analysis["data_source"],
            "live_status": analysis["live_status"],
        }
    )


if __name__ == "__main__":
    # Local development entry point. In production, run `gunicorn app:app` instead.
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    # Never expose the interactive debugger beyond this machine.
    host = "127.0.0.1" if debug else "0.0.0.0"
    app.run(host=host, port=port, debug=debug)
