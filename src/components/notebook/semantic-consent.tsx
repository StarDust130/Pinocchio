import { Dialog } from "@base-ui/react/dialog";
import { Button } from "@/components/ui/button";

export function SemanticConsent({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="semantic-backdrop" />
        <Dialog.Popup className="semantic-dialog">
          <span className="eyebrow">🧠 Semantic mode</span>
          <Dialog.Title>Read for meaning.</Dialog.Title>
          <p>
            Use a local model to check whether differently worded claims mean
            the same thing as your source.
          </p>
          <Dialog.Description>
            First setup needs internet and about 123 MB for the model and
            runtime. Your sources and answers stay in this browser. There’s no
            per-check API cost.
          </Dialog.Description>
          <div className="semantic-dialog-actions">
            <Dialog.Close type="button" className="text-button">
              Not now
            </Dialog.Close>
            <Button
              type="button"
              className="primary-button"
              onClick={onConfirm}
            >
              Load local model
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
