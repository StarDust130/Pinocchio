import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import { Settings2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Investigator, Mascot } from "./mascot";

function RememberDocuments({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="deep-remember">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <strong>Remember my documents on this device</strong>
        <small>
          Save prepared document data in your browser. Delete anytime.
        </small>
      </span>
    </label>
  );
}

export function DeepConsent({
  persistent,
  onConfirm,
  onCancel,
}: {
  persistent: boolean;
  onConfirm: (remember: boolean) => void;
  onCancel: () => void;
}) {
  const [remember, setRemember] = useState(persistent);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="semantic-backdrop" />
        <Dialog.Popup className="semantic-dialog deep-onboarding">
          <div className="deep-dialog-intro">
            <div>
              <Dialog.Title>Look a little deeper.</Dialog.Title>
              <p className="deep-tagline">Smarter checks. Stronger evidence.</p>
            </div>
            <Investigator>
              <Mascot state="thinking" scale={0.34} />
            </Investigator>
          </div>
          <Dialog.Description>
            Deep sends your answer and selected source text to Gemini through
            Vercel AI Gateway. For small references, Gemini receives the full
            extracted text. Hybrid search sends document chunks and answer-derived
            queries to Cloudflare Workers AI.
            Hosted Deep allows three evaluation attempts per browser each UTC
            day.
          </Dialog.Description>
          <RememberDocuments checked={remember} onChange={setRemember} />
          <div className="semantic-dialog-actions">
            <Dialog.Close type="button" className="text-button">
              Not now
            </Dialog.Close>
            <Button
              type="button"
              className="primary-button"
              onClick={() => onConfirm(remember)}
            >
              Agree &amp; continue →
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function DeepLimitDialog({ resetAt, onClose }: { resetAt: Date; onClose: () => void }) {
  const localReset = new Intl.DateTimeFormat(undefined, {
    weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(resetAt);

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className="semantic-backdrop" />
        <Dialog.Popup className="semantic-dialog deep-onboarding">
          <div className="deep-dialog-intro">
            <Dialog.Title>Deep is taking a little break</Dialog.Title>
            <Investigator>
              <Mascot state="welcome" scale={0.34} />
            </Investigator>
          </div>
          <Dialog.Description>
            This browser has used all three Deep checks.
            Try again on <strong>{localReset}</strong> (your local time).
            Quick and Semantic are still available.
          </Dialog.Description>
          <div className="semantic-dialog-actions">
            <Dialog.Close type="button" className="primary-button">Got it</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function DeepSettings({
  persistent,
  allowed,
  busy,
  onPersistence,
  onClear,
  onReview,
  onRevoke,
}: {
  persistent: boolean;
  allowed: boolean;
  busy: boolean;
  onPersistence: (value: boolean) => void;
  onClear: () => void;
  onReview: () => void;
  onRevoke: () => void;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        className="icon-button deep-settings-trigger"
        aria-label="Deep privacy settings"
      >
        <Settings2 size={17} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          sideOffset={6}
          align="end"
          className="example-positioner"
        >
          <Popover.Popup
            className="notebook-popover deep-settings"
            aria-label="Deep privacy settings"
          >
            <RememberDocuments
              checked={persistent}
              disabled={busy}
              onChange={onPersistence}
            />
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={onClear}
            >
              Clear saved documents
            </button>
            <Popover.Close
              className="text-button"
              onClick={onReview}
              disabled={busy}
            >
              Review cloud consent
            </Popover.Close>
            {allowed && (
              <Popover.Close className="text-button" onClick={onRevoke}>
                Revoke cloud consent
              </Popover.Close>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
