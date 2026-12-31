// A page change at FINKI can leave the parsers with blank fields or only part
// of the list, without any error. Such a list must not replace the last good one.

// Today no thesis lacks a required field, so this only leaves room for a few
// careless entries.
const MAX_INCOMPLETE_SHARE = 0.05;
const MIN_KEPT_SHARE = 0.9;
// A list that stays shorter for this long is taken as real, such as after a
// cleanup at FINKI.
const SHRINK_GRACE_MS = 7 * 24 * 60 * 60 * 1_000;

export type SavedCatalog = {
  readonly ageMs: number;
  readonly count: number;
};

type RejectionReason = 'incomplete_result' | 'shrunken_result';

export class CatalogRejectedError extends Error {
  public readonly affected: number;
  public readonly reason: RejectionReason;
  public readonly total: number;

  public constructor(
    details: Pick<CatalogRejectedError, 'affected' | 'reason' | 'total'>,
    options?: ErrorOptions,
  ) {
    super('Upstream service returned an incomplete list', options);
    this.name = 'CatalogRejectedError';
    this.affected = details.affected;
    this.reason = details.reason;
    this.total = details.total;
  }
}

const isBlank = (value: unknown): boolean => value === '' || value === null;

// Some theses have no document or abstract, but never all of them.
const hasLostField = (items: readonly object[]): boolean =>
  Object.keys(items[0] ?? {}).some((field) =>
    items.every((item) => isBlank(Reflect.get(item, field))),
  );

export const assertComplete = <Item extends object>(
  items: readonly Item[],
  requiredFields: ReadonlyArray<keyof Item>,
): void => {
  const incomplete = items.filter((item) =>
    requiredFields.some((field) => isBlank(item[field])),
  ).length;

  const hasLost = hasLostField(items);

  if (hasLost || incomplete > items.length * MAX_INCOMPLETE_SHARE) {
    throw new CatalogRejectedError({
      affected: hasLost ? items.length : incomplete,
      reason: 'incomplete_result',
      total: items.length,
    });
  }
};

export const assertNotShrunken = (
  count: number,
  saved: SavedCatalog | undefined,
): void => {
  if (
    saved !== undefined &&
    saved.ageMs < SHRINK_GRACE_MS &&
    count < saved.count * MIN_KEPT_SHARE
  ) {
    throw new CatalogRejectedError({
      affected: saved.count - count,
      reason: 'shrunken_result',
      total: saved.count,
    });
  }
};
