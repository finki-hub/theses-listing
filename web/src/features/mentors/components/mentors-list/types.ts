import type { Diploma } from '@/types';

import type { SectionId, StatusInfo } from '../../section';
import type {
  FilteredMentorSummary,
  SortDirection,
  SortField,
} from '../../types';

export type DiplomaCountBadgeProps = {
  filteredCount: number;
  hasActiveFilters: boolean;
  // Total count relative to the busiest mentor, from 0 to 1.
  share: number;
  totalCount: number;
};

export type DiplomaDetailsTableProps = {
  // The mentor's full record, for the per-year profile.
  allDiplomas: Diploma[];
  diplomas: Diploma[];
  getFileUrl: (fileId: null | string) => null | string;
  getSearchAttemptId: () => string | undefined;
  getStatusInfo: (status: string) => StatusInfo;
  mentor: string;
  section: SectionId;
};

export type MentorListItemProps = {
  expanded: boolean;
  getCountShare: (count: number) => number;
  getFileUrl: (fileId: null | string) => null | string;
  getSearchAttemptId: () => string | undefined;
  getStatusInfo: (status: string) => StatusInfo;
  hasActiveFilters: boolean;
  index: number;
  onToggle: () => void;
  section: SectionId;
  // Rank numbers only mean something when sorted by count.
  showRank: boolean;
  summary: FilteredMentorSummary;
};

export type MentorsListProps = {
  abstractsPending: boolean;
  filteredSummaries: FilteredMentorSummary[];
  getCountShare: (count: number) => number;
  getFileUrl: (fileId: null | string) => null | string;
  getSearchAttemptId: () => string | undefined;
  getStatusInfo: (status: string) => StatusInfo;
  hasActiveFilters: boolean;
  isExpanded: (mentor: string) => boolean;
  onClearFilters: () => void;
  onSort: (field: SortField) => void;
  onToggle: (mentor: string) => void;
  section: SectionId;
  sortDirection: SortDirection;
  sortField: SortField;
  tableCountHeader: string;
};

export type MentorTableHeaderProps = SortControlsProps & {
  countHeaderLabel: string;
  showRank: boolean;
};

export type SortControlsProps = {
  onSort: (field: SortField) => void;
  // Off where theses are never in progress (see tracksProgress).
  showInProgress: boolean;
  sortDirection: SortDirection;
  sortField: SortField;
};

export type SortIconProps = {
  currentDirection: SortDirection;
  currentField: SortField;
  field: SortField;
};
