import { Download, ExternalLink, LoaderCircle } from '@lucide/solid';
import { createSignal, Show } from 'solid-js';
import { toast } from 'solid-sonner';

import { cn } from '@/lib/cn.ts';
import { useLanguage } from '@/lib/LanguageProvider';

import { linksDocuments } from '../../section';
import {
  type DownloadTelemetryProps,
  performDownload,
  recordDocumentLink,
} from './downloadExecution';

const buttonClass =
  'inline-flex items-center justify-center rounded-md p-1.5 ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

const DownloadButton = (
  props: DownloadTelemetryProps & {
    class?: string;
    url: null | string;
  },
) => {
  const { t } = useLanguage();
  const [isLoading, setIsLoading] = createSignal(false);

  const handleDownload = async () => {
    if (props.url === null || isLoading()) {
      return;
    }

    setIsLoading(true);

    try {
      await performDownload(props.url, props, {
        notifyError: () => toast.error(t().downloadError),
        notifyNotFound: () => toast.error(t().downloadNotFound),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const fetchButton = () => (
    <button
      aria-disabled={isLoading() ? 'true' : 'false'}
      aria-label={props.url === null ? t().fileMissing : t().download}
      class={cn(
        buttonClass,
        'disabled:opacity-30 disabled:cursor-default',
        isLoading() ? 'opacity-70 cursor-default' : 'cursor-pointer',
        !isLoading() && props.url !== null && 'hover:bg-muted',
        props.class,
      )}
      disabled={props.url === null}
      onClick={handleDownload}
      title={props.url === null ? t().fileMissing : t().download}
      type="button"
    >
      <Show
        fallback={<Download class="h-4 w-4 transition-colors" />}
        when={isLoading()}
      >
        <LoaderCircle class="h-4 w-4 animate-spin transition-colors" />
      </Show>
    </button>
  );

  // A document elsewhere opens there, in a new tab (see linksDocuments).
  const link = () =>
    props.url !== null && linksDocuments(props.section) ? props.url : null;

  return (
    <Show
      fallback={fetchButton()}
      when={link()}
    >
      {(href) => (
        <a
          aria-label={t().download}
          class={cn(buttonClass, 'cursor-pointer hover:bg-muted', props.class)}
          href={href()}
          onClick={() => {
            recordDocumentLink(props);
          }}
          rel="noopener noreferrer"
          target="_blank"
          title={t().download}
        >
          <ExternalLink class="h-4 w-4 transition-colors" />
        </a>
      )}
    </Show>
  );
};

export default DownloadButton;
