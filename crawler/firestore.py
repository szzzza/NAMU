import json
import firebase_admin
from firebase_admin import credentials, firestore
from crawler.config import FIREBASE_CREDENTIALS_JSON
from crawler.logger import get_logger

logger = get_logger(__name__)

db = None

def init_firestore():
    global db
    if db is not None:
        return db
        
    try:
        if FIREBASE_CREDENTIALS_JSON:
            cert_dict = json.loads(FIREBASE_CREDENTIALS_JSON)
            cred = credentials.Certificate(cert_dict)
        else:
            cred = credentials.ApplicationDefault()
            
        if not firebase_admin._apps:
            firebase_admin.initialize_app(cred)
            
        db = firestore.client()
        logger.info("Firestore initialized successfully.")
        return db
    except Exception as e:
        logger.error(f"Failed to initialize Firestore: {e}")
        raise e

def get_db():
    global db
    if db is None:
        return init_firestore()
    return db
