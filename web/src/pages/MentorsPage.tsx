import { RefreshCw, TriangleAlert } from '@lucide/solid';
import { useLocation } from '@solidjs/router';
import { createEffect, Show, untrack } from 'solid-js';
import { toast } from 'solid-sonner';

import BackToTop from '@/components/BackToTop';
import { Footer } from '@/components/Footer';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { SearchQueryProvider } from '@/features/mentors/components/HighlightedText';
import ListSkeleton from '@/features/mentors/components/ListSkeleton';
import { YearProfileProvider } from '@/features/mentors/components/mentors-list/MentorYearProfile';
import { ThesisDetailsContext } from '@/features/mentors/components/mentors-list/thesis-details-context';
import ThesisDetailsDialog from '@/features/mentors/components/mentors-list/ThesisDetailsDialog';
import MentorsList from '@/features/mentors/components/MentorsList';
import MentorsPageHeader from '@/features/mentors/components/MentorsPageHeader';
import MentorsStatsCards from '@/features/mentors/components/MentorsStatsCards';
import MentorsToolbar from '@/features/mentors/components/MentorsToolbar';
import SectionSwitch from '@/features/mentors/components/SectionSwitch';
import YearChart from '@/features/mentors/components/YearChart';
import { useMentorsPageState } from '@/features/mentors/hooks/useMentorsPageState';
import { useThesisDetailsHistory } from '@/features/mentors/hooks/useThesisDetailsHistory';
import { type SectionConfig, type SectionId } from '@/features/mentors/section';
import { useLanguage } from '@/lib/LanguageProvider';
import { updatePageMetadata } from '@/lib/page-metadata';

type MentorsPageProps = {
  readonly config: SectionConfig;
};

const usePageMetadata = (section: () => SectionId) => {
  const { language } = useLanguage();
  createEffect(
    () => [language(), section()] as const,
    ([currentLanguage, currentSection]) => {
      updatePageMetadata(currentLanguage, currentSection, document);
    },
  );
};

const useMissingThesisNotice = (isMissing: () => boolean) => {
  const { t } = useLanguage();
  createEffect(isMissing, (missing) => {
    if (missing)
      toast.error(
        untrack(() => t().thesisNotFound),
        { duration: 8_000 },
      );
  });
};

export default function MentorsPage(props: MentorsPageProps) {
  const { language, t } = useLanguage();
  const location = useLocation();
  const strings = () => t().sections[props.config.id];

  /* eslint-disable solid/reactivity -- Each section reads its config and initial URL state once per mount. */
  const state = useMentorsPageState(
    props.config,
    language,
    untrack(() => location.search),
  );
  /* eslint-enable solid/reactivity -- Re-enable after the one-time mount read. */

  const thesisDetails = useThesisDetailsHistory(state);

  usePageMetadata(() => props.config.id);
  useMissingThesisNotice(state.isThesisMissing);

  return (
    <div class="min-h-screen bg-background">
      <MentorsPageHeader />

      {/* Extra bottom room so the back-to-top button never covers the last row. */}
      <main class="container mx-auto pt-6 pb-20 sm:pt-8 sm:pb-24">
        <div class="mb-6">
          <SectionSwitch
            active={props.config.id}
            search={state.search()}
            searchAbstracts={state.searchAbstracts()}
          />
        </div>

        <MentorsStatsCards
          // Keep showing the previous numbers while a retry refetches.
          loading={state.diplomas.loading() && state.totalDiplomasCount() === 0}
          median={state.medianDiplomas()}
          section={props.config.id}
          topTenDiplomasCount={state.topTenDiplomasCount()}
          topTenMentorsShare={state.topTenMentorsShare()}
          totalDiplomas={state.totalDiplomasCount()}
          totalMentors={state.totalMentorsCount()}
        />
        <Show when={state.hasActiveFilters()}>
          <p class="-mt-4 mb-6 text-xs text-muted-foreground">
            {t().statsUnfiltered}
          </p>
        </Show>

        <YearChart
          loading={state.diplomas.loading() && state.totalDiplomasCount() === 0}
          onSelectYear={state.setYearFilter}
          section={props.config.id}
          selectedYear={state.yearFilter()}
          stats={state.yearStats()}
        />

        {/* clip, not hidden: hidden makes a scroll container, which would
            stop the table header from sticking to the viewport. */}
        <Card class="overflow-clip">
          <CardHeader class="px-4 sm:px-6">
            <CardTitle>{strings().cardTitle}</CardTitle>
            <CardDescription>{strings().cardDescription}</CardDescription>
          </CardHeader>
          <CardContent class="px-4 pb-6 sm:px-6">
            <MentorsToolbar
              abstractsFailed={state.abstractsFailed()}
              abstractsPending={state.abstractsPending()}
              filteredDiplomasCount={state.filteredDiplomasCount()}
              filteredMentorsCount={state.filteredSummaries().length}
              hasActiveFilters={state.hasActiveFilters()}
              lastUpdatedAt={state.lastUpdatedAt()}
              onClearFilters={state.clearFilters}
              onRetryAbstracts={state.abstracts.loadAllAbstracts}
              search={state.search()}
              searchAbstracts={state.searchAbstracts()}
              section={props.config.id}
              setSearch={state.setSearch}
              setSearchAbstracts={state.setSearchAbstracts}
              setStatusFilter={state.setStatusFilter}
              setYearFilter={state.setYearFilter}
              statusFilter={state.statusFilter()}
              statusOptions={state.statusOptions()}
              toneCounts={state.toneCounts()}
              totalDiplomasCount={state.totalDiplomasCount()}
              totalMentorsCount={state.totalMentorsCount()}
              yearFilter={state.yearFilter()}
              yearOptions={state.yearOptions()}
            />

            <Show
              when={
                state.diplomas.loading() && state.totalDiplomasCount() === 0
              }
            >
              <ListSkeleton />
            </Show>

            <Show when={state.isStale() && state.loadError() === null}>
              <div class="mb-4 flex flex-col items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 sm:flex-row sm:items-center dark:text-amber-200">
                <TriangleAlert
                  aria-hidden="true"
                  class="hidden size-4 shrink-0 sm:block"
                />
                <output class="flex-1">{t().staleWarning}</output>
                <Button
                  class="h-8 border-amber-500/40 bg-transparent text-current hover:bg-amber-500/15"
                  disabled={state.diplomas.loading()}
                  onClick={() => state.refetchDiplomas()}
                  size="sm"
                  variant="outline"
                >
                  <RefreshCw
                    aria-hidden="true"
                    class={`size-4 ${state.diplomas.loading() ? 'animate-spin' : ''}`}
                  />
                  {t().retry}
                </Button>
              </div>
            </Show>

            <Show when={state.loadError() !== null}>
              <div
                class="mb-4 flex flex-col items-start gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
                role="alert"
              >
                <span>{t().loadError}</span>
                <Button
                  class="border-destructive/30 text-foreground"
                  disabled={state.diplomas.loading()}
                  onClick={() => state.refetchDiplomas()}
                  size="sm"
                  variant="outline"
                >
                  <RefreshCw
                    aria-hidden="true"
                    class="h-4 w-4"
                  />
                  {t().retry}
                </Button>
              </div>
            </Show>

            <Show
              when={
                state.loadError() === null &&
                (!state.diplomas.loading() || state.totalDiplomasCount() > 0)
              }
            >
              <SearchQueryProvider
                abstracts={state.abstractReader()}
                query={state.search()}
              >
                <YearProfileProvider
                  committeeCounts={state.committeeCounts()}
                  getStatusTone={state.getStatusTone}
                  years={state.yearStats().years.map((entry) => entry.year)}
                >
                  <ThesisDetailsContext value={thesisDetails.open}>
                    <MentorsList
                      abstractsPending={state.abstractsPending()}
                      filteredSummaries={state.filteredSummaries()}
                      getCountShare={state.getCountShare}
                      getFileUrl={props.config.getFileUrl}
                      getSearchAttemptId={state.getSearchAttemptId}
                      getStatusInfo={state.getStatusInfo}
                      hasActiveFilters={state.hasActiveFilters()}
                      isExpanded={state.isExpanded}
                      onClearFilters={state.clearFilters}
                      onSort={state.handleSort}
                      onToggle={state.toggleExpanded}
                      section={props.config.id}
                      sortDirection={state.sortDirection()}
                      sortField={state.sortField()}
                      tableCountHeader={strings().tableCountHeader}
                    />
                  </ThesisDetailsContext>
                </YearProfileProvider>
                <ThesisDetailsDialog
                  abstracts={state.abstracts}
                  diploma={state.selectedThesis()}
                  getFileUrl={props.config.getFileUrl}
                  getSearchAttemptId={state.getSearchAttemptId}
                  getStatusInfo={state.getStatusInfo}
                  onSearchPerson={thesisDetails.searchPerson}
                  onSelect={thesisDetails.select}
                  returnFocus={thesisDetails.returnFocus}
                  section={props.config.id}
                  siblings={state.thesisSiblings()}
                />
              </SearchQueryProvider>
            </Show>
          </CardContent>
        </Card>
      </main>
      <Footer />

      <BackToTop />
    </div>
  );
}
