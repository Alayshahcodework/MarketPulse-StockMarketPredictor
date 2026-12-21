# Gunicorn loads this file automatically when started from backend/ (`gunicorn app:app`).
import os

# Render (and most hosts) provide PORT; fall back to 8000 for a local Linux/macOS run.
bind = f"0.0.0.0:{os.environ.get('PORT', '8000')}"

# One worker keeps memory low (pandas + scikit-learn per process); threads let it serve
# other requests while one is waiting on Yahoo Finance. Override with WEB_CONCURRENCY.
workers = int(os.environ.get("WEB_CONCURRENCY", "1"))
threads = int(os.environ.get("GUNICORN_THREADS", "4"))

# Yahoo Finance and the startup ticker-list download can be slow on a cold start.
timeout = 120
