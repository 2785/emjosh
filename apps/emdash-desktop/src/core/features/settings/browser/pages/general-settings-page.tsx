import { PageLayout, SettingsSection } from '@emdash/ui/react/patterns';
import { RemoteControlCard } from '@core/features/settings/browser/components/RemoteControlCard';
import { IS_PERSONAL } from '@core/primitives/app-identity/api/app-identity';
import { AccountTab } from '../components/AccountTab';
import { AgentConnectionRow } from '../components/AgentConnectionRow';
import { FollowUpModeRow } from '../components/FollowUpModeRow';
import NotificationSettingsCard from '../components/NotificationSettingsCard';
import { PeerComputersCard } from '../components/PeerComputersCard';
import { ResumeInterruptedTurnsRow } from '../components/ResumeInterruptedTurnsRow';
import {
  AutoGenerateTaskNamesRow,
  AutoTrustWorktreesRow,
  CreateBranchAndWorktreeRow,
  CreateWithEnterRow,
  DeleteBranchByDefaultRow,
  EnableTmuxRow,
  IncludeIssueContextByDefaultRow,
  PreserveTaskNameCapitalizationRow,
} from '../components/TaskSettingsRows';
import TelemetryCard from '../components/TelemetryCard';
import { UpdateCard } from '../components/UpdateCard';

export function GeneralSettingsPage() {
  return (
    <div className="space-y-8 pb-10">
      <PageLayout.Header
        sticky
        draggable
        title="General"
        description={
          IS_PERSONAL
            ? 'Manage notifications and task preferences.'
            : 'Manage your account, app updates, and task preferences.'
        }
      />
      {/* Emjosh has no Emdash account, telemetry, or official updates. */}
      {!IS_PERSONAL && (
        <>
          <SettingsSection>
            <AccountTab />
          </SettingsSection>
          <SettingsSection title="App">
            <UpdateCard />
            <TelemetryCard />
          </SettingsSection>
        </>
      )}
      <SettingsSection title="Notifications" bare>
        <NotificationSettingsCard />
      </SettingsSection>
      {IS_PERSONAL && (
        <SettingsSection title="Remote control" bare>
          <RemoteControlCard />
        </SettingsSection>
      )}
      {IS_PERSONAL && (
        <SettingsSection title="Other computers" bare>
          <PeerComputersCard />
        </SettingsSection>
      )}
      <SettingsSection title="Preferences">
        <AutoGenerateTaskNamesRow />
        <AutoTrustWorktreesRow />
        <CreateBranchAndWorktreeRow />
        <DeleteBranchByDefaultRow />
        <PreserveTaskNameCapitalizationRow />
        <CreateWithEnterRow />
        <IncludeIssueContextByDefaultRow />
        <EnableTmuxRow />
        <FollowUpModeRow />
        <ResumeInterruptedTurnsRow />
        <AgentConnectionRow />
      </SettingsSection>
    </div>
  );
}
