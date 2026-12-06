import { Maximize2 } from '@lucide/solid';
import { For, Show } from 'solid-js';

import type { Diploma } from '@/types';

import { useLanguage } from '@/lib/LanguageProvider';

import type { SectionId } from '../../section';

import { displayName } from '../../utils';
import HighlightedText from '../HighlightedText';

type ThesisExtrasProps = {
  diploma: Diploma;
  onShowDetails: (trigger: HTMLElement) => void;
  section: SectionId;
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
