import * as React from "react";
import { cn } from "@/lib/utils";

export interface GroupOption {
  id: string;
  name: string;
}

interface GroupSelectProps extends Omit<
  React.SelectHTMLAttributes<HTMLSelectElement>,
  "defaultValue"
> {
  groups: GroupOption[];
  defaultValue?: string | null;
}

/** Empty value means "no group". */
export function GroupSelect({
  groups,
  className,
  id = "groupId",
  name = "groupId",
  defaultValue,
  ...props
}: GroupSelectProps) {
  return (
    <select
      id={id}
      name={name}
      defaultValue={defaultValue ?? ""}
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <option value="">No group</option>
      {groups.map((group) => (
        <option key={group.id} value={group.id}>
          {group.name}
        </option>
      ))}
    </select>
  );
}
