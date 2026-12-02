import { ForesightIcon, type ForesightIconName } from "@/components/ui/ForesightIcon";

type ToneStyle = { tone: string; text: string; icon?: ForesightIconName };

const TONES = {
  done: { tone: "success", text: "var(--fs-tone-success-text)", icon: "check" },
  attention: { tone: "info", text: "var(--fs-tone-info)" },
  none: { tone: "neutral", text: "var(--fs-text-secondary)" },
} satisfies Record<string, ToneStyle>;

export type StatusTone = keyof typeof TONES;

export function StatusChip({
  tone,
  label,
  icon: withIcon = true,
}: {
  tone: StatusTone;
  label: string;
  icon?: boolean;
}) {
  const { tone: token, text, icon }: ToneStyle = TONES[tone];
  return (
    <span
      className="fs-status"
      style={{
        color: text,
        background: `var(--fs-tone-${token}-bg)`,
        borderColor: `var(--fs-tone-${token})`,
      }}
    >
      {withIcon && icon ? <ForesightIcon name={icon} size={12} /> : null}
      {label}
    </span>
  );
}
