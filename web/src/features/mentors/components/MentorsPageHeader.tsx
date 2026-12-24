import { siGithub } from 'simple-icons';

import { LanguageSelect } from '@/components/LanguageSelect';
import ThemeToggle from '@/components/ThemeToggle';
import { buttonVariants } from '@/components/ui/button';
import { useLanguage } from '@/lib/LanguageProvider';

const GitHubIcon = () => (
  <svg
    aria-hidden="true"
    class="h-5 w-5"
    fill="currentColor"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d={siGithub.path} />
  </svg>
);

export default function MentorsPageHeader() {
  const { language, setLanguage, t } = useLanguage();
  return (
    <header class="border-b">
      <div class="container mx-auto flex min-h-16 items-center gap-3 py-2 sm:h-16 sm:py-0">
        <a
          class="shrink-0"
          href="https://finki-hub.com"
        >
          <img
            alt={t().brand}
            class="block size-10 object-contain sm:size-12"
            height="48"
            src="/logo-header.webp"
            width="48"
          />
        </a>
        <h1 class="min-w-0 flex-1 wrap-break-word text-base font-bold leading-tight tracking-tight sm:text-xl">
          {t().appTitle}
        </h1>
        <div class="ml-auto flex shrink-0 items-center gap-2">
          <a
            aria-label={t().github}
            class={buttonVariants({
              class: 'max-[360px]:hidden',
              size: 'icon',
              variant: 'outline',
            })}
            href="https://github.com/finki-hub/theses-listing"
            rel="noopener noreferrer"
            target="_blank"
            title={t().github}
          >
            <GitHubIcon />
          </a>
          <LanguageSelect
            label={t().language}
            language={language()}
            setLanguage={setLanguage}
          />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
