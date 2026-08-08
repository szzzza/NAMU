from typing import List, Dict
import re
from bs4 import BeautifulSoup
from crawler.sites.work24.utils import create_session, random_sleep
from crawler.logger import get_logger

logger = get_logger(__name__)

class CrawlerException(Exception):
    """Base exception for crawler errors."""
    pass

class CrawlerBlockedException(CrawlerException):
    """Raised when the crawler is detected as blocked."""
    def __init__(self, message: str, status_code: int = None):
        super().__init__(message)
        self.status_code = status_code

class CrawlerFetchException(CrawlerException):
    """Raised when there is a general fetching error (like timeout, dns, etc)."""
    def __init__(self, message: str, status_code: int = None):
        super().__init__(message)
        self.status_code = status_code

def check_for_block(html_text: str, status_code: int):
    """
    Analyzes the response body and status code to detect crawler blocks.
    """
    # 1. HTTP status codes
    if status_code in [403, 429]:
        raise CrawlerBlockedException(f"Blocked by HTTP status {status_code}", status_code=status_code)
    
    # 2. Check for NetFunnel / Queue pages
    if "netfunnel" in html_text.lower() or "넷퍼넬" in html_text:
        raise CrawlerBlockedException("Blocked by NetFunnel queue or rate limiting page", status_code=status_code)
        
    # 3. Check for general IP ban or access denied patterns
    if "access denied" in html_text.lower() or "forbidden" in html_text.lower() or "접근 제한" in html_text or "ip 차단" in html_text:
        raise CrawlerBlockedException("Blocked by Access Denied or IP Ban page", status_code=status_code)
        
    # 4. Check for redirection to login screen
    if "로그인" in html_text and ("login" in html_text.lower()) and ("아이디" in html_text or "비밀번호" in html_text or "recaptcha" in html_text.lower()):
        # Check if the page lacks main search elements but has login components
        if "retriveDtlEmpSrchList" not in html_text and "tbl_basic" not in html_text:
            raise CrawlerBlockedException("Blocked by unexpected login page redirection", status_code=status_code)

def fetch_search_list(keyword: str = "외국인") -> List[Dict]:
    """
    Fetches the list of job postings from Work24.
    """
    session = create_session()
    url = "https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchListInPost.do"
    
    jobs = []
    page = 1
    max_pages = 5  # Limit to 5 pages for safety/speed
    
    while page <= max_pages:
        logger.info(f"Fetching Work24 search list page {page}")
        data = {
            "resultCnt": "50",
            "currentPageNo": str(page),
            "keyword": keyword,
            "srcKeyword": keyword,
            "pageIndex": str(page)
        }
        try:
            res = session.post(url, data=data, timeout=12)
            
            # Check for block on every response
            check_for_block(res.text, res.status_code)
            
            res.raise_for_status()
            
            soup = BeautifulSoup(res.text, "html.parser")
            rows = soup.select("tbody tr")
            if not rows:
                if page == 1:
                    # Verify if it is genuinely empty or a subtle block
                    if "조회된 결과가 없습니다" in res.text or "데이터가 없습니다" in res.text:
                        logger.info("Genuine empty search result on page 1.")
                        break
                    else:
                        raise CrawlerBlockedException("Zero jobs found on page 1 without a valid empty state message (possible block)", status_code=res.status_code)
                break
                
            for row in rows:
                td_left = row.select_one("td.al_left")
                if not td_left:
                    continue
                
                a_tag = td_left.select_one("a[data-emp-detail]")
                if not a_tag:
                    continue
                    
                href = a_tag.get("href", "")
                title = a_tag.text.strip()
                company_elem = td_left.select_one(".cp_name")
                company = company_elem.text.strip() if company_elem else ""
                
                # Extract wantedAuthNo from href
                match = re.search(r'wantedAuthNo=([A-Z0-9]+)', href)
                if not match:
                    continue
                wanted_auth_no = match.group(1)
                
                jobs.append({
                    "wantedAuthNo": wanted_auth_no,
                    "title": title,
                    "company": company,
                    "detailUrl": f"https://www.work24.go.kr{href}" if href.startswith("/") else href
                })
            
            page += 1
            random_sleep(1.0, 2.0)
            
        except CrawlerBlockedException as e:
            # Re-raise blocked exceptions to be handled in the crawler
            raise e
        except Exception as e:
            # Wrap standard connection/HTTP/timeout errors
            status_code = getattr(e, "response", None) and e.response.status_code
            raise CrawlerFetchException(f"Error fetching search list page {page}: {str(e)}", status_code=status_code)
            
    return jobs
