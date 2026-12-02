import { useToast } from '@emdash/ui/react/primitives';
import { useQueryClient } from '@tanstack/react-query';
import { Gitlab, Terminal } from 'lucide-react';
import { useState } from 'react';
import { getIntegrationsClient } from '@core/features/integrations/api/browser/client';
import type { IntegrationAuthUiProps } from '@core/features/integrations/api/browser/integration-auth-ui';
import { invalidateProviderAccountState } from '@core/features/integrations/api/browser/use-provider-accounts';
import { PRODUCT_NAME } from '@core/primitives/app-identity/api/app-identity';
import { StandardIntegrationAuth } from '../contributions/browser/standard-integration-auth';

export function GitLabIntegrationAuth(props: IntegrationAuthUiProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const importFromCli = async () => {
    setError(undefined);
    setLoading(true);
    try {
      const result = await (
        await getIntegrationsClient()
      ).importCliAccounts({ integrationId: 'gitlab' });
      if (!result.success) {
        setError(result.error);
        return;
      }
      await invalidateProviderAccountState(queryClient);
      toast('GitLab CLI accounts imported', {
        description:
          result.importedAccountIds.length === 1
            ? `1 account is available in ${PRODUCT_NAME}.`
            : `${result.importedAccountIds.length} accounts are available in ${PRODUCT_NAME}.`,
      });
      props.onSuccess();
    } finally {
      setLoading(false);
    }
  };

  return (
    <StandardIntegrationAuth
      {...props}
      oauthIcon={Gitlab}
      extraMethods={[
        {
          id: 'cli',
          icon: Terminal,
          title: 'Import from glab',
          description: 'Use the GitLab accounts already logged in with the glab CLI',
          loadingLabel: 'Checking glab',
          loading,
          onSelect: () => void importFromCli(),
          error,
        },
      ]}
    />
  );
}
