import { IS_PERSONAL } from '@core/primitives/app-identity/api/app-identity';
import type { HostSettings } from '@core/primitives/app-settings/api';
import { defineSettingsContribution } from '@core/primitives/settings/api';
import { hostSettingsSchemaContribution } from '../contributions/settings';

// The schema is contributed from the shared contributions surface; the
// defaults read process.env, so the full contribution is assembled here and
// aggregated by the node settings manifest.
export const hostSettingsContribution = defineSettingsContribution<'remoteMachine', HostSettings>({
  ...hostSettingsSchemaContribution,
  defaults: () => ({
    // Emjosh serves its own builds from the `workspace-server-dist` branch (see
    // apps/workspace-server/scripts/publish-branch.sh); Emdash serves its own.
    installBaseUrl:
      process.env['EMDASH_WORKSPACE_SERVER_ARTIFACTS_URL'] ??
      (IS_PERSONAL
        ? 'https://raw.githubusercontent.com/2785/emjosh/workspace-server-dist/workspace-server'
        : 'https://releases.emdash.sh/workspace-server'),
  }),
});
