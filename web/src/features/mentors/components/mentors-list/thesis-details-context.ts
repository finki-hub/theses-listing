import { createContext, useContext } from 'solid-js';

import type { Diploma } from '@/types';

// Opens the page's thesis details dialog; the trigger gets focus back on close.
type OpenThesisDetails = (diploma: Diploma, trigger: HTMLElement) => void;

export const ThesisDetailsContext = createContext<OpenThesisDetails>(() => {});

export const useOpenThesisDetails = () => useContext(ThesisDetailsContext);
