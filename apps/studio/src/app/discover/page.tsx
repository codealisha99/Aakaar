import type { Metadata } from 'next';
import { RequireSession } from '../../components/account/RequireSession';
import { QuestionnaireExperience } from '../../components/QuestionnaireExperience';
import { LocaleProvider } from '../../lib/i18n';

export const metadata: Metadata = {
  title: 'Tell us about your business — Aakaar',
  description: 'Eleven calm questions, in English or Hindi. Type or speak, share your photos, and Aakaar builds your website.',
};

export default function DiscoverPage() {
  return (
    <RequireSession>
      <LocaleProvider>
        <QuestionnaireExperience />
      </LocaleProvider>
    </RequireSession>
  );
}
