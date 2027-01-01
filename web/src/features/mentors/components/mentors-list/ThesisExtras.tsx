import { Maximize2 } from '@lucide/solid';
import { createMemo, For, Show } from 'solid-js';

import type { Diploma } from '@/types';

import { useLanguage } from '@/lib/LanguageProvider';

import type { SectionId } from '../../section';

import { findExcerpt } from '../../highlight';
import { matchesThesisFields } from '../../selectors';
import {
  displayName,
  matchesNormalizedSearch,
  normalizeSearchText,
} from '../../utils';
import HighlightedText, {
  useSearchAbstracts,
  useSearchQuery,
} from '../HighlightedText';

type ThesisExtrasProps = {
  diploma: Diploma;
  onShowDetails: (trigger: HTMLElement) => void;
  section: SectionId;
};

// Where a search matched something the list doesn't show: the English title or
// the abstract.
const HiddenMatch = (props: { diploma: Diploma; section: SectionId }) => {
  const { t } = useLanguage();
  const query = useSearchQuery();
  const abstractReader = useSearchAbstracts();
  const match = createMemo(() => {
    const abstractOf = abstractReader();
    const normalized = normalizeSearchText(query());
    const { englishTitle, title } = props.diploma;
    if (normalized.length === 0 || matchesNormalizedSearch(title, normalized))
      return null;
    if (englishTitle && matchesNormalizedSearch(englishTitle, normalized))
      return { isAbstract: false, text: englishTitle };
    if (
      abstractOf === null ||
      matchesThesisFields(props.diploma, props.section, normalized)
    )
      return null;

    const excerpt = findExcerpt(abstractOf(props.diploma), query());
    return excerpt === null ? null : { isAbstract: true, text: excerpt };
  });

  return (
    <Show when={match()}>
      {(found) => (
        <div class="mt-1 text-xs leading-snug text-muted-foreground">
          <span class="font-medium">
            {found().isAbstract ? t().abstract : t().englishTitle}:
          </span>{' '}
          <HighlightedText text={found().text} />
        </div>
      )}
    </Show>
  );
};

// Committee members and a link to the full details, shown under a thesis title.
const ThesisExtras = (props: ThesisExtrasProps) => {
  const { language, t } = useLanguage();

  // For master's theses member1 is the committee chair (see api.ts).
  const members = () =>
    [props.diploma.member1, props.diploma.member2]
      .map((member) => member.trim())
      .filter((member) => member.length > 0);

  return (
    <>
      <HiddenMatch
        diploma={props.diploma}
        section={props.section}
      />
      <Show when={members().length > 0}>
        <div class="mt-1 text-xs leading-snug text-muted-foreground">
          <span class="font-medium">{t().committee}:</span>{' '}
          <For each={members()}>
            {(member, index) => (
              <>
                <Show when={index() > 0}>{', '}</Show>
                <HighlightedText text={displayName(member, language())} />
                <Show when={props.section === 'masters' && index() === 0}>
                  {` (${t().committeeChair})`}
                </Show>
              </>
            )}
          </For>
        </div>
      </Show>
      <button
        aria-haspopup="dialog"
        class="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-sm text-xs font-medium text-primary ring-offset-background hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        onClick={(event) => {
          props.onShowDetails(event.currentTarget);
        }}
        type="button"
      >
        {t().thesisDetails}
        <Maximize2
          aria-hidden="true"
          class="size-3.5"
        />
      </button>
    </>
  );
};

export default ThesisExtras;
