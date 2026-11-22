import { ShieldCheck, ShieldAlert, ShieldX } from "lucide-react";
import { registrationStatus, registrationCountdown, REGISTRATION_STATUS } from "../lib/calculations";
import { formatDate, formatMonthYear } from "../lib/constants";

const ICONS = {
  [REGISTRATION_STATUS.VALID]: ShieldCheck,
  [REGISTRATION_STATUS.EXPIRING]: ShieldAlert,
  [REGISTRATION_STATUS.EXPIRED]: ShieldX,
};

// Pill showing a vehicle's registration status.
//  - owner view (default): "Expiring soon · 12 days left"
//  - `isPublic`: "Registered · until Mar 2027" / "Expiring soon · Mar 15, 2027" / "Expired · Mar 2026"
// Renders nothing when no date is set (the owner sees a prompt in the details modal instead).
export default function RegistrationBadge({ expiry, isPublic = false, className = "" }) {
  const reg = registrationStatus(expiry);
  if (reg.status === REGISTRATION_STATUS.UNSET) return null;
  const Icon = ICONS[reg.status];

  let detail;
  if (!isPublic) detail = registrationCountdown(reg.daysLeft);
  else if (reg.status === REGISTRATION_STATUS.VALID) detail = `until ${formatMonthYear(expiry)}`;
  else if (reg.status === REGISTRATION_STATUS.EXPIRING) detail = formatDate(expiry);
  else detail = formatMonthYear(expiry);

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${className}`}
      style={{ backgroundColor: reg.bg, color: reg.color }}
    >
      <Icon className="h-3 w-3" />
      {reg.label} · {detail}
    </span>
  );
}
