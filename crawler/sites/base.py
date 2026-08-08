from abc import ABC, abstractmethod

class BaseCrawler(ABC):
    @abstractmethod
    def crawl(self, cleanup: bool = False):
        pass
