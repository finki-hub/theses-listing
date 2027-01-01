import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';

import type { Abstract, Diploma } from '@/types';

import type { SectionConfig } from '../section';

import { getSubmissionYear } from '../utils';

export type AbstractStatus = 'error' | 'idle' | 'loading' | 'ready';

const ALL = 'all';
const UNDATED = 'undated';
const NO_ABSTRACTS: ReadonlyMap<string, string> = new Map();

// The list and the abstracts come from the same catalog, so these match
// exactly. The date tells apart a thesis a student submitted twice.
const thesisId = (thesis: Omit<Abstract, 'description'>) =>
  [thesis.dateOfSubmission, thesis.student, thesis.title, thesis.mentor].join(
    '\n',
  );

const yearOf = (diploma: Diploma) =>
  getSubmissionYear(diploma.dateOfSubmission) ?? UNDATED;

// The abstracts are most of a catalog's size, so a section may list its theses
// without them. They load when needed: a year's for the details of a thesis,
// all of them for a search.
export const createAbstracts = (options: {
  diplomas: Accessor<Diploma[] | undefined>;
  fetchAbstracts: SectionConfig['fetchAbstracts'];
  listUpdatedAt: Accessor<null | string>;
}) => {
  type AbstractPart = {
    readonly byThesis: ReadonlyMap<string, string>;
    readonly status: AbstractStatus;
  };
  let generation = 0;
  const [parts, setParts] = createSignal<ReadonlyMap<string, AbstractPart>>(
    new Map(),
  );

  const setPart = (name: string, part: AbstractPart) => {
    setParts((previous) => new Map(previous).set(name, part));
  };

  const load = async (name: string) => {
    const status = untrack(parts).get(name)?.status;
    if (
      status === 'loading' ||
      status === 'ready' ||
      options.fetchAbstracts === undefined
    )
      return;

    const loadGeneration = generation;
    setPart(name, { byThesis: NO_ABSTRACTS, status: 'loading' });
    let part: AbstractPart;
    try {
      const abstracts = await options.fetchAbstracts({
        listUpdatedAt: untrack(options.listUpdatedAt),
        ...(name !== ALL && { year: name }),
      });
      part = {
        byThesis: new Map(
          abstracts.map((abstract) => [
            thesisId(abstract),
            abstract.description,
          ]),
        ),
        status: 'ready',
      };
    } catch {
      part = { byThesis: NO_ABSTRACTS, status: 'error' };
    }

    if (loadGeneration === generation) setPart(name, part);
  };

  // A reloaded list may have other theses than the abstracts at hand.
  createEffect(options.diplomas, () => {
    generation += 1;
    setParts(new Map());
  });

  const abstractOf = (diploma: Diploma): string => {
    if (diploma.description !== undefined) return diploma.description;
    const id = thesisId(diploma);
    return (
      parts().get(ALL)?.byThesis.get(id) ??
      parts().get(yearOf(diploma))?.byThesis.get(id) ??
      ''
    );
  };

  const abstractStatus = (diploma: Diploma): AbstractStatus =>
    diploma.description !== undefined || parts().get(ALL)?.status === 'ready'
      ? 'ready'
      : (parts().get(yearOf(diploma))?.status ?? 'idle');

  const allAbstractsStatus = (): AbstractStatus =>
    options.diplomas()?.every(({ description }) => description !== undefined)
      ? 'ready'
      : (parts().get(ALL)?.status ?? 'idle');

  return {
    abstractOf,
    abstractStatus,
    allAbstractsStatus,
    loadAbstract: (diploma: Diploma) => {
      void load(yearOf(diploma));
    },
    loadAllAbstracts: () => {
      void load(ALL);
    },
  };
};

export type Abstracts = ReturnType<typeof createAbstracts>;
