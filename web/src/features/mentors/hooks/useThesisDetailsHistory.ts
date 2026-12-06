import { useLocation, useNavigate } from '@solidjs/router';
import { createEffect } from 'solid-js';

import type { Diploma } from '@/types';

import { getThesisKey } from '../thesis-key';

type ThesisState = {
  openThesis: (thesis: Diploma | null) => void;
  selectThesisKey: (key: string) => void;
  setSearch: (search: string) => void;
};

// Opening a thesis from the list adds a history entry, so the browser's Back
// (a phone's back gesture above all) closes the dialog instead of the page.
// Stepping to another thesis replaces the entry; closing goes back.
export const useThesisDetailsHistory = (state: ThesisState) => {
  const location = useLocation();
  const navigate = useNavigate();
  // Whether the open dialog sits on an entry this page pushed; a dialog opened
  // from a link has nothing of ours to go back to.
  let pushed = false;
  // The dialog has no Kobalte trigger, so it hands focus back to the opener.
  let opener: HTMLElement | undefined;

  // Back and forward open and close the dialog. Filter changes rewrite the
  // URL without the router, so only real navigations reach here.
  createEffect(
    () => new URLSearchParams(location.search).get('thesis') ?? '',
    (key) => {
      if (key === '') pushed = false;
      state.selectThesisKey(key);
    },
  );

  const close = (after?: () => void) => {
    if (!pushed) {
      state.openThesis(null);
      after?.();
      return;
    }

    pushed = false;
    if (after) {
      // Run once the router has settled on the entry below, so whatever
      // `after` writes to the URL lands there.
      addEventListener(
        'popstate',
        () => {
          queueMicrotask(after);
        },
        { once: true },
      );
    }

    history.back();
  };

  return {
    close,
    open: (thesis: Diploma, trigger: HTMLElement) => {
      opener = trigger;
      const params = new URLSearchParams(globalThis.location.search);
      params.set('thesis', getThesisKey(thesis));
      if (!pushed) {
        pushed = true;
        navigate(`${globalThis.location.pathname}?${params.toString()}`, {
          scroll: false,
        });
      }

      state.openThesis(thesis);
    },
    returnFocus: () => opener,
    // Searching for a person closes the dialog to show the matching theses.
    searchPerson: (name: string) => {
      close(() => {
        state.setSearch(name);
      });
    },
    select: (thesis: Diploma | null) => {
      if (thesis === null) close();
      else state.openThesis(thesis);
    },
  };
};
