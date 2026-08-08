import argparse
import sys
import os

# Add parent dir to path so we can run from anywhere
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from crawler.sites.work24.crawler import Work24Crawler
from crawler.logger import get_logger

logger = get_logger(__name__)

def main():
    parser = argparse.ArgumentParser(description="Run Job Crawlers")
    parser.add_argument("--cleanup", action="store_true", help="Run cleanup for closed jobs")
    parser.add_argument("--site", type=str, default="work24", help="Site to crawl (default: work24)")
    args = parser.parse_args()

    logger.info(f"Starting crawler for site: {args.site}")
    
    if args.site == "work24":
        crawler = Work24Crawler()
        crawler.crawl(cleanup=args.cleanup)
    else:
        logger.error(f"Unknown site: {args.site}")
        sys.exit(1)

if __name__ == "__main__":
    main()
