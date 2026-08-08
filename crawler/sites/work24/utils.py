import time
import random
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from crawler.logger import get_logger

logger = get_logger(__name__)

def create_session() -> requests.Session:
    """
    Creates a requests Session with retry and timeout logic.
    """
    session = requests.Session()
    retry = Retry(
        total=3,
        read=3,
        connect=3,
        backoff_factor=0.3,
        status_forcelist=(500, 502, 504)
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount('http://', adapter)
    session.mount('https://', adapter)
    
    session.headers.update({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
    })
    return session

def random_sleep(min_sec: float = 1.0, max_sec: float = 2.0):
    time.sleep(random.uniform(min_sec, max_sec))
