from crawler.sites.work24.utils import create_session
from crawler.logger import get_logger
from crawler.sites.work24.search import check_for_block, CrawlerBlockedException, CrawlerFetchException

logger = get_logger(__name__)

def fetch_detail(url: str, session=None) -> str:
    """
    Fetches the detail page HTML for a given job URL.
    """
    if not session:
        session = create_session()
        
    try:
        res = session.get(url, timeout=12)
        
        # Check for block on detail response
        check_for_block(res.text, res.status_code)
        
        res.raise_for_status()
        return res.text
    except CrawlerBlockedException as e:
        raise e
    except Exception as e:
        status_code = getattr(e, "response", None) and e.response.status_code
        raise CrawlerFetchException(f"Failed to fetch detail for {url}: {str(e)}", status_code=status_code)
