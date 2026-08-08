import os
from dotenv import load_dotenv

load_dotenv()

FIREBASE_CREDENTIALS_JSON = os.getenv("FIREBASE_CREDENTIALS_JSON")
