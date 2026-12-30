import { ChevronRight, Download, Eye } from "lucide-react";
import Modal from "./Modal";

const OPTIONS = [
  { id: "customer", icon: Eye, title: "For a customer", text: "View only: photos, details and contact.", color: "var(--color-teal)" },
  { id: "ahente", icon: Download, title: "For an ahente", text: "Also has Download photos and Copy description.", color: "var(--color-amber)" },
];

export default function ShareChooser({ title, onPick, onClose }) {
  return (
    <Modal title="Who is this link for?" onClose={onClose}>
      <p className="-mt-2 mb-3 break-words text-sm text-ink-muted">{title}</p>
      <div className="space-y-2">
        {OPTIONS.map(({ id, icon: Icon, title: label, text, color }) => (
          <button
            key={id}
            onClick={() => onPick(id)}
            className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface-2 p-3.5 text-left transition-colors hover:border-ink-faint"
          >
            <Icon className="h-5 w-5 shrink-0" style={{ color }} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{label}</span>
              <span className="block text-xs text-ink-muted">{text}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" />
          </button>
        ))}
      </div>
    </Modal>
  );
}
