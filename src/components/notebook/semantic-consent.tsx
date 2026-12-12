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
          <Dialog.Title>Set up Semantic</Dialog.Title>
          <p>
            Semantic compares your answer with your source, even when they use
            different words. It runs a small language model called{" "}
            <a
              className="semantic-model-link"
              href="https://huggingface.co/Xenova/nli-deberta-v3-xsmall"
              target="_blank"
              rel="noreferrer"
            >
              DeBERTa XSmall
            </a>
            {" "}on this device.
          </p>
          <Dialog.Description>
            The first time, download the model to this browser. You’ll need
            internet and about 123 MB of space. After that, checks run here on
            your device. Your text stays in this browser, and there’s no fee
            for each check.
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
              Download model
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
