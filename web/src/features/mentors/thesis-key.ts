import type { Diploma } from '@/types';

const FNV_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

// The catalogs carry no thesis id, so links name a thesis by a short hash of
// its student, title and mentor (32-bit FNV-1a), which survive the hourly
// refresh. Dates are left out: presentations get rescheduled.
const hashKey = (parts: readonly string[]) => {
  const source = parts.join('\n');
  let hash = FNV_OFFSET_BASIS;
  for (const char of source) {
    // eslint-disable-next-line no-bitwise -- FNV-1a mixes with XOR.
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), FNV_PRIME);
  }

  // eslint-disable-next-line no-bitwise -- Read the hash as unsigned.
  return (hash >>> 0).toString(36);
};

type KeyParts = Pick<Diploma, 'matchedIndex' | 'mentor' | 'student' | 'title'>;

const STUDENT_INDEX_REGEX = /^\s*\d+ - /u;

const nameOf = ({ student }: KeyParts) =>
  student.replace(STUDENT_INDEX_REGEX, '');

// A matched index number can be corrected or missing for a while, so links
// leave it out.
const partsOf = (diploma: KeyParts) =>
  [
    diploma.matchedIndex === undefined ? diploma.student : nameOf(diploma),
    diploma.title,
    diploma.mentor,
  ].map((part) => part.trim());

// Runs of spaces count as one, so other FINKI Hub services, which tidy the
// spacing, can link a thesis too.
export const getThesisKey = (diploma: KeyParts) =>
  hashKey(partsOf(diploma).map((part) => part.replaceAll(/\s+/gu, ' ')));

// Links shared before the spacing was tidied keep working.
const getLegacyThesisKey = (diploma: KeyParts) => hashKey(partsOf(diploma));

// Links shared while FINKI listed a student without the index number keep
// working once the number is back.
const getNameOnlyThesisKey = (diploma: KeyParts) =>
  getThesisKey({ ...diploma, student: nameOf(diploma) });

export const findThesisByKey = (
  diplomas: readonly Diploma[],
  key: string,
): Diploma | undefined =>
  key.length === 0
    ? undefined
    : (diplomas.find(
        (diploma) =>
          getThesisKey(diploma) === key || getLegacyThesisKey(diploma) === key,
      ) ?? diplomas.find((diploma) => getNameOnlyThesisKey(diploma) === key));
