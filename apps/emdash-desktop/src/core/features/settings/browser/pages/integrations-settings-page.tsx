import { PageLayout } from '@emdash/ui/react/patterns';
import { EventSourcesCard } from '@core/features/event-sources/contributions/browser/event-sources-card';
import { IS_PERSONAL } from '@core/primitives/app-identity/api/app-identity';
import IntegrationsCard from '../components/IntegrationsCard';

export function IntegrationsSettingsPage() {
  return (
    <div className="space-y-8">
      <PageLayout.Header
        sticky
        title="Integrations"
        description="Connect external services and tools."
      />
      <IntegrationsCard />
      {IS_PERSONAL && <EventSourcesCard />}
    </div>
  );
}
