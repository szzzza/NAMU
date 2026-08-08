import re
from typing import Dict, List

def analyze_description(description: str) -> Dict:
    """
    Analyzes the description text and extracts related keywords.
    """
    desc = description.lower()
    
    # Dormitory
    dormitory = bool(re.search(r'기숙사|숙소|숙식', desc))
    
    # Meal
    meal = bool(re.search(r'식사제공|식사 제공|식대|숙식|중식|석식|조식', desc))
    
    # Foreigner
    foreigner = bool(re.search(r'외국인 가능|외국인 채용|외국인근로자|외국인 근로자|외국인우대|외국인 우대|f-2|f-4|f-5|f-6|h-2|e-9|e-7', desc))
    
    # Visa
    visa_keywords = ['e-7-4r', 'f-3-3r', 'h-2', 'f-4', 'f-5', 'f-6', 'e-9', 'f-2', 'e-7']
    found_visas = []
    for v in visa_keywords:
        if v in desc or v.replace('-', '') in desc.replace('-', ''):
            found_visas.append(v.upper())
            foreigner = True
            
    if '비자' in desc and not found_visas:
        found_visas.append('비자지원')
        
    return {
        'dormitory': dormitory,
        'meal': meal,
        'foreigner': foreigner,
        'visa': list(set(found_visas))
    }
