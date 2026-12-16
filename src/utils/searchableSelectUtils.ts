export interface SearchableOption {
  value: string;
  label: string;
  description?: string;
  id?: string;
}

/**
 * Normalizes text for case-, whitespace-, and hyphen-insensitive search comparisons
 * without modifying stored codes or labels.
 */
export const normalizeSearchText = (text: string | undefined | null): string => {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[\s-]+/g, "");
};

/**
 * Computes the 7-tier match priority rank for prioritized search (e.g. visa types).
 * Lower rank means higher priority. Returns null if the option does not match.
 *
 * 1. Exact value match
 * 2. Exact label match
 * 3. Prefix value match
 * 4. Prefix label match
 * 5. Partial value match
 * 6. Partial label match
 * 7. Partial description match
 */
export const getSearchableOptionMatchRank = (
  option: SearchableOption,
  normalizedSearch: string,
): number | null => {
  if (!normalizedSearch) return 0;

  const normValue = normalizeSearchText(option.value);
  const normLabel = normalizeSearchText(option.label);
  const normDesc = normalizeSearchText(option.description);

  if (normValue === normalizedSearch) return 1;
  if (normLabel === normalizedSearch) return 2;
  if (normValue.startsWith(normalizedSearch)) return 3;
  if (normLabel.startsWith(normalizedSearch)) return 4;
  if (normValue.includes(normalizedSearch)) return 5;
  if (normLabel.includes(normalizedSearch)) return 6;
  if (normDesc && normDesc.includes(normalizedSearch)) return 7;

  return null;
};

/**
 * Filters (and optionally priority-sorts) SearchableSelect options without mutating
 * the input array. Preserves original registration order on ties and empty queries.
 */
export const filterAndSortSearchableOptions = <T extends SearchableOption>(
  options: readonly T[],
  searchTerm: string,
  prioritizeMatches = false,
): T[] => {
  const normalizedSearch = normalizeSearchText(searchTerm);

  if (!normalizedSearch) {
    return [...options];
  }

  if (!prioritizeMatches) {
    return options.filter(
      (opt) =>
        normalizeSearchText(opt.label).includes(normalizedSearch) ||
        normalizeSearchText(opt.value).includes(normalizedSearch) ||
        normalizeSearchText(opt.description).includes(normalizedSearch),
    );
  }

  const ranked: Array<{ option: T; rank: number; index: number }> = [];

  for (let i = 0; i < options.length; i++) {
    const option = options[i];
    const rank = getSearchableOptionMatchRank(option, normalizedSearch);
    if (rank !== null) {
      ranked.push({ option, rank, index: i });
    }
  }

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);

  return ranked.map((entry) => entry.option);
};

/**
 * Resolves which option should be selected when pressing Enter while the dropdown is open.
 * - Uses highlightedIndex if explicitly highlighted within bounds
 * - Otherwise selects the top-ranked filtered option (index 0)
 * - Returns null when there are no matching options (preserving custom input)
 */
export const resolveEnterSelection = <T extends SearchableOption>(
  filteredOptions: readonly T[],
  highlightedIndex: number,
): T | null => {
  if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
    return filteredOptions[highlightedIndex];
  }
  if (filteredOptions.length > 0) {
    return filteredOptions[0];
  }
  return null;
};

export type SearchableEnterAction<T extends SearchableOption> =
  | { type: "select"; option: T }
  | { type: "custom"; value: string }
  | { type: "none" };

/**
 * Resolves the Enter key action when the dropdown is open.
 * - Selects highlighted or top-ranked option if available
 * - When commitOnSelect is true and no option matches, commits trimmed custom text if non-empty
 * - Never selects an unrelated option when filteredOptions is empty
 */
export const resolveEnterAction = <T extends SearchableOption>(
  filteredOptions: readonly T[],
  highlightedIndex: number,
  searchTerm: string,
  commitOnSelect: boolean,
): SearchableEnterAction<T> => {
  const selected = resolveEnterSelection(filteredOptions, highlightedIndex);
  if (selected) {
    return { type: "select", option: selected };
  }
  if (commitOnSelect) {
    const trimmed = searchTerm.trim();
    if (trimmed) {
      return { type: "custom", value: trimmed };
    }
  }
  return { type: "none" };
};

