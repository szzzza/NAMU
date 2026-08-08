import datetime
import time
import traceback
from google.cloud.firestore import firestore
from crawler.sites.base import BaseCrawler
from crawler.firestore import get_db
from crawler.logger import get_logger
from crawler.sites.work24.search import fetch_search_list, CrawlerBlockedException, CrawlerFetchException
from crawler.sites.work24.detail import fetch_detail
from crawler.sites.work24.parser import parse_detail
from crawler.sites.work24.utils import random_sleep, create_session

logger = get_logger(__name__)

class Work24Crawler(BaseCrawler):
    def __init__(self):
        self.db = get_db()
        self.collection = self.db.collection("jobs")
        self.session = create_session()

    def record_crawler_log(self, status: str, execution_time: float, blocked: bool, jobs_count: int, http_status: int = None, error_message: str = ""):
        """
        Saves execution status and metrics to Firestore log collections.
        """
        if self.db is None:
            logger.error("Firestore database connection is unavailable. Cannot write log.")
            return

        log_data = {
            "site": "work24",
            "timestamp": firestore.SERVER_TIMESTAMP,
            "status": status,
            "executionTime": execution_time,
            "blocked": blocked,
            "jobsCount": jobs_count,
            "httpStatus": http_status,
            "errorMessage": error_message
        }
        
        try:
            # 1. Store in the historical logs collection
            self.db.collection("crawler_logs").add(log_data)
            
            # 2. Update the single status document
            self.db.collection("crawler_status").document("work24").set(log_data)
            logger.info("Crawler execution logs and status successfully synchronized to Firestore.")
            
            # 3. Automatically delete logs older than 30 days (Log Retention)
            try:
                thirty_days_ago = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=30)
                old_logs = self.db.collection("crawler_logs").where("timestamp", "<", thirty_days_ago).stream()
                
                batch = self.db.batch()
                deleted_count = 0
                for log_doc in old_logs:
                    batch.delete(log_doc.reference)
                    deleted_count += 1
                    if deleted_count % 400 == 0:
                        batch.commit()
                        batch = self.db.batch()
                if deleted_count % 400 != 0:
                    batch.commit()
                if deleted_count > 0:
                    logger.info(f"Automatically deleted {deleted_count} crawler logs older than 30 days.")
            except Exception as cleanup_err:
                logger.error(f"Failed to run old crawler logs cleanup: {cleanup_err}")
                
        except Exception as e:
            logger.error(f"Failed to save crawler log to Firestore: {e}")

    def crawl(self, cleanup: bool = False):
        logger.info("Starting Work24 crawler execution...")
        start_time = time.time()
        
        jobs_count = 0
        blocked = False
        status = "success"
        http_status = 200
        error_message = ""
        
        try:
            # 1. Fetch search results
            search_results = fetch_search_list("외국인")
            logger.info(f"Successfully retrieved {len(search_results)} jobs from search results.")
            
            current_job_ids = set()
            new_jobs_added = 0
            existing_jobs_updated = 0
            
            for job in search_results:
                wanted_auth_no = job["wantedAuthNo"]
                doc_id = f"work24_{wanted_auth_no}"
                current_job_ids.add(doc_id)
                
                doc_ref = self.collection.document(doc_id)
                doc_snapshot = doc_ref.get()
                
                if doc_snapshot.exists:
                    # Update existing job to keep it fresh
                    logger.info(f"Updating existing job: {doc_id}")
                    doc_ref.update({
                        "updatedAt": firestore.SERVER_TIMESTAMP
                    })
                    existing_jobs_updated += 1
                else:
                    # Fetch detail for new job with respectful crawl delay (1-3 seconds)
                    logger.info(f"Fetching details for new job: {doc_id}")
                    detail_html = fetch_detail(job["detailUrl"], session=self.session)
                    
                    # Behave like a normal human visitor
                    random_sleep(1.0, 3.0)
                    
                    if detail_html:
                        parsed_data = parse_detail(detail_html)
                        
                        new_job_data = {
                            "site": "work24",
                            "wantedAuthNo": wanted_auth_no,
                            "title": job["title"],
                            "company": job["company"],
                            "location": parsed_data.get("location", ""),
                            "salary": parsed_data.get("salary", ""),
                            "employmentType": parsed_data.get("employmentType", ""),
                            "description": parsed_data.get("description", ""),
                            "workTime": parsed_data.get("workTime", ""),
                            "benefits": parsed_data.get("benefits", []),
                            "dormitory": parsed_data.get("dormitory", False),
                            "meal": parsed_data.get("meal", False),
                            "foreigner": parsed_data.get("foreigner", False),
                            "visa": parsed_data.get("visa", []),
                            "detailUrl": job["detailUrl"],
                            "updatedAt": firestore.SERVER_TIMESTAMP,
                            "createdAt": firestore.SERVER_TIMESTAMP,
                        }
                        
                        doc_ref.set(new_job_data)
                        logger.info(f"Created new job: {doc_id}")
                        new_jobs_added += 1
            
            jobs_count = len(search_results)
            logger.info(f"Processed jobs. New: {new_jobs_added}, Updated: {existing_jobs_updated}")
            
            # 2. Cleanup closed jobs if requested (Runs only when cleanup parameter is supplied)
            if cleanup:
                logger.info("Running cleanup for closed jobs...")
                all_work24_docs = self.collection.where(filter=firestore.FieldFilter("site", "==", "work24")).stream()
                
                deleted_count = 0
                for doc in all_work24_docs:
                    if doc.id not in current_job_ids:
                        # Delete job missing from current search results
                        self.collection.document(doc.id).delete()
                        deleted_count += 1
                        
                logger.info(f"Cleanup complete. Deleted {deleted_count} closed jobs.")
                
        except CrawlerBlockedException as e:
            logger.error(f"CRAWLER BLOCKED: {e}")
            blocked = True
            status = "failed"
            http_status = e.status_code or 403
            error_message = f"Blocked: {str(e)}"
        except CrawlerFetchException as e:
            logger.error(f"CRAWLER FETCH EXCEPTION: {e}")
            status = "failed"
            http_status = e.status_code or 500
            error_message = f"Fetch failure: {str(e)}"
        except Exception as e:
            logger.error(f"UNEXPECTED CRAWLER ERROR: {e}\n{traceback.format_exc()}")
            status = "failed"
            http_status = 500
            error_message = f"Unexpected error: {str(e)}"
            
        finally:
            execution_time = time.time() - start_time
            logger.info(f"Work24 crawler execution completed in {execution_time:.2f} seconds. Status: {status}")
            
            # Save logs to Firestore
            self.record_crawler_log(
                status=status,
                execution_time=execution_time,
                blocked=blocked,
                jobs_count=jobs_count,
                http_status=http_status,
                error_message=error_message
            )
            
            if status == "failed":
                # Raise to let GitHub Actions know there was an error if needed,
                # but let's make sure the script runs gracefully
                pass
