# Job Crawler

This is a Python-based scalable web crawler for the NAMU project. It scrapes job postings from various platforms (e.g., Work24) and saves them directly to Firestore.

## Features
- Scalable site adapter architecture (`crawler/sites/`)
- AI-based job description analysis (Dormitory, Meals, Foreigner, Visa)
- Efficient duplicate handling (Only fetch details for new jobs)
- Cleanup mode to remove expired/closed jobs
- Automated execution via GitHub Actions

## Installation

```bash
cd crawler
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
```

## Configuration

Copy `.env.example` to `.env` and fill in your Firebase credentials JSON:

```bash
cp .env.example .env
```

`.env` content should look like:
```dotenv
FIREBASE_CREDENTIALS_JSON='{"type": "service_account", "project_id": "...", ...}'
```

## Usage

Run the crawler for Work24:
```bash
python main.py --site work24
```

Run with cleanup (removes jobs that are no longer in the search list):
```bash
python main.py --site work24 --cleanup
```

## Extending to New Sites

1. Create a new directory under `crawler/sites/` (e.g., `jobploy`).
2. Implement your crawler class inheriting from `BaseCrawler` in `crawler/sites/base.py`.
3. Add the integration to `main.py`.
