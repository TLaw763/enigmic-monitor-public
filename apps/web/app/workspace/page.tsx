import { WorkspaceSettings } from "@/components/workspace-settings";

export default function WorkspacePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Workspace</h1>
        <p className="text-muted-foreground">
          Manage members, invites, and per-site access.
        </p>
      </div>
      <WorkspaceSettings />
    </div>
  );
}
