import type { Diploma } from '@/types';

const FNV_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

// The catalogs carry no thesis id, so links name a thesis by a short hash of
// its student and title (32-bit FNV-1a), which survive the hourly refresh.
export const getThesisKey = (diploma: Pick<Diploma, 'student' | 'title'>) => {
  const source = `${diploma.student.trim()}\n${diploma.title.trim()}`;
  let hash = FNV_OFFSET_BASIS;
  for (const char of source) {
    // eslint-disable-next-line no-bitwise -- FNV-1a mixes with XOR.
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), FNV_PRIME);
  }

  // eslint-disable-next-line no-bitwise -- Read the hash as unsigned.
  return (hash >>> 0).toString(36);
};

export const findThesisByKey = (
  diplomas: readonly Diploma[],
  key: string,
): Diploma | undefined =>
  key.length === 0
    ? undefined
    : diplomas.find((diploma) => getThesisKey(diploma) === key);
