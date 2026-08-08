from bs4 import BeautifulSoup
from typing import Dict
from crawler.sites.work24.analyzer import analyze_description

def parse_detail(html: str) -> Dict:
    """
    Parses the detail page HTML and extracts job details.
    """
    soup = BeautifulSoup(html, "html.parser")
    
    def extract_th_td(keyword):
        for th in soup.select("th"):
            if keyword.replace(" ", "") in th.text.replace(" ", ""):
                td = th.find_next_sibling("td")
                if td:
                    return td.text.strip().replace("\n", " ")
        return ""

    # Extract Job Description
    job_desc = ""
    strong_desc = soup.find("strong", string=lambda s: s and "직무내용" in s)
    if strong_desc:
        div_parent = strong_desc.find_parent("div")
        if div_parent:
            job_desc = div_parent.text.replace("직무내용", "").strip()

    salary = extract_th_td("임금조건")
    employment_type = extract_th_td("고용형태")
    work_time = extract_th_td("상세근무시간") or extract_th_td("근무시간")
    benefits_text = extract_th_td("기타복리후생") or extract_th_td("복리후생")
    preferences = extract_th_td("우대조건") + " " + extract_th_td("기타우대사항")
    apply_method = extract_th_td("접수방법")
    
    # Location
    location = extract_th_td("근무예정지")
    
    # Combine everything for analysis
    full_text = f"{job_desc} {salary} {employment_type} {work_time} {benefits_text} {preferences} {apply_method}"
    analysis = analyze_description(full_text)
    
    return {
        "description": job_desc,
        "salary": salary,
        "employmentType": employment_type,
        "workTime": work_time,
        "benefits": [b.strip() for b in benefits_text.split(",") if b.strip()] if benefits_text else [],
        "preferences": preferences.strip(),
        "applyMethod": apply_method,
        "location": location,
        "dormitory": analysis["dormitory"],
        "meal": analysis["meal"],
        "foreigner": analysis["foreigner"],
        "visa": analysis["visa"],
    }
