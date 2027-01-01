import type { JSX } from '@solidjs/web';

import { Dialog } from '@kobalte/core/dialog';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Link,
  Search,
  X,
} from '@lucide/solid';
import { createEffect, createMemo, For, Match, Show, Switch } from 'solid-js';
import { toast } from 'solid-sonner';

import type { Diploma } from '@/types';

import { Button } from '@/components/ui/button';
import { formatNumber, formatThesisDate } from '@/lib/format';
import { interpolate } from '@/lib/i18n';
import { useLanguage } from '@/lib/LanguageProvider';

import type { Abstracts, AbstractStatus } from '../../hooks/createAbstracts';
import type { SectionId, StatusInfo } from '../../section';

import { getThesisKey } from '../../thesis-key';
import { displayName } from '../../utils';
import AbstractsError from '../AbstractsError';
import HighlightedText from '../HighlightedText';
import DownloadButton from './DownloadButton';
import StatusBadge from './StatusBadge';

type ThesisDetailsDialogProps = {
  abstracts: Abstracts;
  diploma: Diploma | null;
  getFileUrl: (fileId: null | string) => null | string;
  getSearchAttemptId: () => string | undefined;
  getStatusInfo: (status: string) => StatusInfo;
  // Opens another thesis, or closes the dialog with null.
  // Closes the dialog and searches the list for a mentor or committee member.
  onSearchPerson: (name: string) => void;
  onSelect: (diploma: Diploma | null) => void;
  returnFocus: () => HTMLElement | undefined;
  section: SectionId;
  // The theses to step through with previous and next, in list order.
  siblings: readonly Diploma[];
};

const buildThesisLink = (diploma: Diploma) => {
  const params = new URLSearchParams({ thesis: getThesisKey(diploma) });
  return `${location.origin}${location.pathname}?${params.toString()}`;
};

const CopyThesisLinkButton = (props: { diploma: Diploma }) => {
  const { t } = useLanguage();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildThesisLink(props.diploma));
      toast.success(t().linkCopied);
    } catch {
      toast.error(t().linkCopyError);
    }
  };

  return (
    <Button
      class="h-8 px-2 text-muted-foreground"
      onClick={() => {
        void copy();
      }}
      size="sm"
      variant="ghost"
    >
      <Link
        aria-hidden="true"
        class="size-4"
      />
      {t().copyMentorLink}
    </Button>
  );
};

const DetailRow = (props: { children: JSX.Element; label: string }) => (
  <div class="grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
    <dt class="text-xs font-medium text-muted-foreground sm:pt-0.5">
      {props.label}
    </dt>
    <dd
      class="min-w-0 text-sm"
      style={{ 'overflow-wrap': 'anywhere' }}
    >
      {props.children}
    </dd>
  </div>
);

// The thesis document.
const DocumentRow = (props: {
  fileId: null | string;
  getFileUrl: (fileId: null | string) => null | string;
  getSearchAttemptId: () => string | undefined;
  section: SectionId;
}) => {
  const { t } = useLanguage();

  return (
    <DetailRow label={t().file}>
      <div class="-my-1.5 flex items-center gap-2">
        <DownloadButton
          class="-ml-1.5"
          getSearchAttemptId={props.getSearchAttemptId}
          section={props.section}
          url={props.getFileUrl(props.fileId)}
        />
        <span class="text-muted-foreground">
          {props.getFileUrl(props.fileId) === null
            ? t().fileMissing
            : t().download}
        </span>
      </div>
    </DetailRow>
  );
};

// A doctoral dissertation's page in the UKIM repository, when it has one.
const RepositoryRow = (props: { url: string | undefined }) => {
  const { t } = useLanguage();

  return (
    <Show when={props.url}>
      {(url) => (
        <DetailRow label={t().repository}>
          <a
            class="inline-flex items-center gap-1.5 rounded-sm text-primary underline-offset-2 ring-offset-background hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            href={url()}
            rel="noopener noreferrer"
            target="_blank"
          >
            {new URL(url()).host}
            <ExternalLink
              aria-hidden="true"
              class="size-3.5 shrink-0"
            />
          </a>
        </DetailRow>
      )}
    </Show>
  );
};

// A name that searches the list for everything the person worked on.
const PersonButton = (props: {
  name: string;
  onSearch: (name: string) => void;
}) => {
  const { language, t } = useLanguage();
  const label = () => displayName(props.name, language());
  const action = () => interpolate(t().searchPerson, { name: label() });
  return (
    <button
      aria-label={action()}
      class="group inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-left underline-offset-2 ring-offset-background hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      onClick={() => {
        props.onSearch(label());
      }}
      title={action()}
      type="button"
    >
      <HighlightedText text={label()} />
      <Search
        aria-hidden="true"
        class="size-3.5 shrink-0 text-muted-foreground/70 group-hover:text-primary"
      />
    </button>
  );
};

const ARROW_OFFSETS: Partial<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
};

// Plain left and right arrows step through the theses; Shift is left alone
// for selecting text.
const getArrowOffset = (event: KeyboardEvent) =>
  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
    ? undefined
    : ARROW_OFFSETS[event.key];

// Previous and next through the mentor's theses, with the current position.
const ThesisNavigation = (props: {
  index: number;
  onStep: (offset: number) => void;
  total: number;
}) => {
  const { language, t } = useLanguage();
  return (
    <div class="ml-auto flex items-center gap-1">
      <Button
        aria-label={t().previousThesis}
        class="size-8"
        disabled={props.index <= 0}
        onClick={() => {
          props.onStep(-1);
        }}
        size="icon"
        title={t().previousThesis}
        variant="ghost"
      >
        <ChevronLeft
          aria-hidden="true"
          class="size-4"
        />
      </Button>
      <span
        aria-live="polite"
        class="min-w-14 text-center text-xs text-muted-foreground tabular-nums"
      >
        {interpolate(t().thesisPosition, {
          index: formatNumber(props.index + 1, language()),
          total: formatNumber(props.total, language()),
        })}
      </span>
      <Button
        aria-label={t().nextThesis}
        class="size-8"
        disabled={props.index >= props.total - 1}
        onClick={() => {
          props.onStep(1);
        }}
        size="icon"
        title={t().nextThesis}
        variant="ghost"
      >
        <ChevronRight
          aria-hidden="true"
          class="size-4"
        />
      </Button>
    </div>
  );
};

const AbstractText = (props: {
  onRetry: () => void;
  status: AbstractStatus;
  text: string;
}) => {
  const { t } = useLanguage();
  return (
    <Switch>
      <Match when={props.status === 'ready'}>
        <p
          class="mt-2 text-sm leading-relaxed whitespace-pre-line text-foreground/90"
          style={{ 'overflow-wrap': 'anywhere' }}
        >
          <HighlightedText text={props.text} />
        </p>
      </Match>
      <Match when={props.status === 'error'}>
        <p class="mt-2">
          <AbstractsError onRetry={props.onRetry} />
        </p>
      </Match>
      <Match when={true}>
        <div
          aria-label={t().loading}
          class="mt-3 animate-pulse space-y-2"
          role="status"
        >
          <div class="h-3 rounded bg-muted" />
          <div class="h-3 rounded bg-muted" />
          <div class="h-3 w-2/3 rounded bg-muted" />
        </div>
      </Match>
    </Switch>
  );
};

const AbstractSection = (props: { abstracts: Abstracts; diploma: Diploma }) => {
  const { t } = useLanguage();
  const status = () => props.abstracts.abstractStatus(props.diploma);
  const text = () => props.abstracts.abstractOf(props.diploma).trim();
  // After a failure it waits for the reader to try again.
  createEffect(
    () => (status() === 'idle' ? props.diploma : null),
    (diploma) => {
      if (diploma !== null) props.abstracts.loadAbstract(diploma);
    },
  );
  return (
    <Show when={text().length > 0 || status() !== 'ready'}>
      <section class="mt-2 border-t pt-4">
        <h3 class="text-xs font-medium text-muted-foreground">
          {t().abstract}
        </h3>
        <AbstractText
          onRetry={() => {
            props.abstracts.loadAbstract(props.diploma);
          }}
          status={status()}
          text={text()}
        />
      </section>
    </Show>
  );
};

// Everything known about one thesis, in a modal over the list.
const ThesisDetailsDialog = (props: ThesisDetailsDialogProps) => {
  const { language, t } = useLanguage();
  let body: HTMLDivElement | undefined;
  // Keeps the last thesis on screen while the dialog animates closed.
  const shown = createMemo<Diploma | null>(
    (previous) => props.diploma ?? previous ?? null,
  );

  const position = () =>
    props.diploma === null ? -1 : props.siblings.indexOf(props.diploma);
  const sibling = (offset: number) =>
    props.siblings[position() + offset] ?? null;
  const step = (offset: number) => {
    const next = sibling(offset);
    if (next !== null) props.onSelect(next);
  };

  // A new thesis starts from its top.
  createEffect(
    () => props.diploma,
    () => {
      body?.scrollTo({ top: 0 });
    },
  );

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) props.onSelect(null);
      }}
      open={props.diploma !== null}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="fixed inset-0 z-50 bg-black/50 data-expanded:animate-in data-expanded:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <Show when={shown()}>
            {(diploma) => {
              // For master's theses member1 is the committee chair (see api.ts).
              const members = () =>
                [diploma().member1, diploma().member2]
                  .map((member) => member.trim())
                  .filter((member) => member.length > 0);

              return (
                <Dialog.Content
                  class="flex max-h-[90dvh] w-full max-w-[42rem] flex-col rounded-t-2xl border bg-card text-card-foreground shadow-lg outline-none data-expanded:animate-in data-expanded:fade-in-0 data-expanded:slide-in-from-bottom-4 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-bottom-4 sm:rounded-2xl sm:data-expanded:zoom-in-95 sm:data-expanded:slide-in-from-bottom-0 sm:data-closed:zoom-out-95 sm:data-closed:slide-out-to-bottom-0"
                  onCloseAutoFocus={(event) => {
                    const target = props.returnFocus();
                    if (!target?.isConnected) {
                      return;
                    }

                    event.preventDefault();
                    target.focus();
                  }}
                  onKeyDown={(event) => {
                    const offset = getArrowOffset(event);
                    if (offset !== undefined) step(offset);
                  }}
                >
                  <div class="flex items-start gap-3 border-b px-5 pt-5 pb-4 sm:px-6">
                    <div class="min-w-0 flex-1">
                      <p class="text-xs font-medium text-muted-foreground">
                        {t().sections[props.section].tab}
                      </p>
                      <Dialog.Title
                        class="mt-1 text-lg leading-snug font-semibold"
                        style={{ 'overflow-wrap': 'anywhere' }}
                      >
                        <HighlightedText text={diploma().title} />
                      </Dialog.Title>
                    </div>
                    <Dialog.CloseButton
                      aria-label={t().close}
                      class="-mt-1 -mr-2 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground ring-offset-background transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      title={t().close}
                    >
                      <X
                        aria-hidden="true"
                        class="size-4"
                      />
                    </Dialog.CloseButton>
                  </div>

                  <div
                    class="overflow-y-auto px-5 pb-5 sm:px-6"
                    ref={(element) => {
                      body = element;
                    }}
                  >
                    <dl class="divide-y divide-border/60">
                      <Show when={diploma().englishTitle}>
                        {(englishTitle) => (
                          <DetailRow label={t().englishTitle}>
                            <HighlightedText text={englishTitle()} />
                          </DetailRow>
                        )}
                      </Show>
                      <DetailRow label={t().student}>
                        <HighlightedText
                          text={displayName(diploma().student, language())}
                        />
                      </DetailRow>
                      <DetailRow label={t().mentor}>
                        <PersonButton
                          name={diploma().mentor}
                          onSearch={props.onSearchPerson}
                        />
                      </DetailRow>
                      <Show when={members().length > 0}>
                        <DetailRow label={t().committee}>
                          <ul class="space-y-0.5">
                            <For each={members()}>
                              {(member, index) => (
                                <li>
                                  <PersonButton
                                    name={member}
                                    onSearch={props.onSearchPerson}
                                  />
                                  <Show
                                    when={
                                      props.section === 'masters' &&
                                      index() === 0
                                    }
                                  >
                                    <span class="text-muted-foreground">
                                      {` (${t().committeeChair})`}
                                    </span>
                                  </Show>
                                </li>
                              )}
                            </For>
                          </ul>
                        </DetailRow>
                      </Show>
                      <DetailRow label={t().status}>
                        <StatusBadge
                          info={props.getStatusInfo(diploma().status)}
                          section={props.section}
                          status={diploma().status}
                        />
                      </DetailRow>
                      <DetailRow label={t().sections[props.section].dateLabel}>
                        <span class="tabular-nums">
                          <Show
                            fallback={'\u{2014}'}
                            when={diploma().dateOfSubmission.trim()}
                          >
                            {formatThesisDate(
                              diploma().dateOfSubmission,
                              language(),
                            )}
                          </Show>
                        </span>
                      </DetailRow>
                      <DocumentRow
                        fileId={diploma().fileId}
                        getFileUrl={props.getFileUrl}
                        getSearchAttemptId={props.getSearchAttemptId}
                        section={props.section}
                      />
                      <RepositoryRow url={diploma().repositoryUrl} />
                    </dl>

                    <AbstractSection
                      abstracts={props.abstracts}
                      diploma={diploma()}
                    />
                  </div>

                  <div class="flex items-center gap-2 border-t px-3 py-2 sm:px-4">
                    <CopyThesisLinkButton diploma={diploma()} />
                    <Show when={props.siblings.length > 1}>
                      <ThesisNavigation
                        index={position()}
                        onStep={step}
                        total={props.siblings.length}
                      />
                    </Show>
                  </div>
                </Dialog.Content>
              );
            }}
          </Show>
        </div>
      </Dialog.Portal>
    </Dialog>
  );
};

export default ThesisDetailsDialog;
