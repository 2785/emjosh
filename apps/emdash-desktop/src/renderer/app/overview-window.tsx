import { Tooltip } from '@emdash/ui/react/primitives';
import { QueryClientProvider } from '@tanstack/react-query';
import { OverviewScreen } from '@core/features/workbench/browser/overview/overview-screen';
import { getHostClient } from '@core/primitives/desktop-host/browser/host-client';
import { queryClient } from '@core/primitives/query/browser/query-client';
import { FeatureFlagProvider } from '../lib/providers/feature-flag-override-context';
import { ThemeProvider } from '../lib/providers/theme-provider';

/**
 * The window that shows only the overview. It runs the same stores as the app but none of its
 * navigation: opening a workspace asks the main window to go there.
 */
export function OverviewWindowApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <FeatureFlagProvider>
        <Tooltip.Provider delay={300}>
          <ThemeProvider>
            <OverviewScreen
              onOpenTask={(projectId, taskId) =>
                void getHostClient().then((client) =>
                  client.openTaskInMainWindow({ projectId, taskId })
                )
              }
            />
          </ThemeProvider>
        </Tooltip.Provider>
      </FeatureFlagProvider>
    </QueryClientProvider>
  );
}
