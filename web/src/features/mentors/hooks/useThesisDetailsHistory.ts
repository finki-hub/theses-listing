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
  // Runs once a close that went back has landed on the entry below.
  let afterClose: (() => void) | undefined;
  // The dialog has no Kobalte trigger, so it hands focus back to the opener.
  let opener: HTMLElement | undefined;

  // Back and forward open and close the dialog. Filter changes rewrite the
  // URL without the router, so only real navigations reach here.
  createEffect(
    () => new URLSearchParams(location.search).get('thesis') ?? '',
    (key) => {
      state.selectThesisKey(key);
      if (key !== '') return;
      pushed = false;
      const after = afterClose;
      afterClose = undefined;
      after?.();
    },
  );

  const close = (after?: () => void) => {
    if (!pushed) {
      state.openThesis(null);
      after?.();
      return;
    }

    // The router's location change runs it, so whatever `after` writes to
    // the URL lands on the entry below.
    afterClose = after;
    history.back();
  };

  return {
    close,
    open: (thesis: Diploma, trigger: HTMLElement) => {
      opener = trigger;
      afterClose = undefined;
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
