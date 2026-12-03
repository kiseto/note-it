import type { MouseEventHandler } from "react";
import { Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

export function EmptyWorkspace({
  onCreate,
  onRestore,
}: {
  onCreate: () => void;
  onRestore?: MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <div className="absolute inset-0 grid place-items-center px-4">
      <div
        data-testid="workspace-empty-state"
        className="flex flex-col items-center gap-6 text-center [@media(max-height:420px)]:gap-3"
      >
        <div
          aria-hidden="true"
          className="relative grid size-20 -rotate-6 place-items-center overflow-hidden rounded-lg border border-[var(--note-yellow-border)] bg-[var(--note-yellow-bg)] text-[var(--note-yellow-muted)] [@media(max-height:420px)]:size-12"
        >
          <div className="absolute inset-x-0 top-0 h-[22%] border-b border-[var(--note-yellow-border)] bg-[var(--note-yellow-header)]" />
          <Plus className="size-6 opacity-70" strokeWidth={1.5} />
        </div>
        <div className="grid gap-1.5">
          <h2 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            Every idea starts somewhere.
          </h2>
          <p className="text-sm text-muted-foreground">Create your first sticky note.</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" size="lg" onClick={onCreate}>
            <Plus className="size-4" aria-hidden="true" />
            New note
          </Button>
          {onRestore && (
            <Button type="button" size="lg" variant="outline" onClick={onRestore}>
              <Upload className="size-4" aria-hidden="true" />
              Restore backup
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
