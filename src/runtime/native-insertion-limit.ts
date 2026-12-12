// Use the ordinary working-size row limit until Work's capacity reading arrives.
export const DEFAULT_NATIVE_INSERTION_ROW_LIMIT = 10_000;

export function nativeInsertionLimitReached(storedRows: number, maximum: number): boolean {
  return storedRows >= maximum;
}

export function nativeInsertionFits(storedRows: number, addedRows: number, maximum: number): boolean {
  return !nativeInsertionLimitReached(storedRows, maximum) && storedRows + addedRows <= maximum;
}
