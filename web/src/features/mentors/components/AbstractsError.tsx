import { useLanguage } from '@/lib/LanguageProvider';

const AbstractsError = (props: { onRetry: () => void }) => {
  const { t } = useLanguage();
  return (
    <span
      class="text-sm text-destructive"
      role="alert"
    >
      {t().abstractsError}{' '}
      <button
        class="cursor-pointer rounded-sm font-medium underline ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        onClick={() => {
          props.onRetry();
        }}
        type="button"
      >
        {t().retry}
      </button>
    </span>
  );
};

export default AbstractsError;
