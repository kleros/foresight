type ToneStyle = { tone: string; text: string };

const TONES = {
  done: { tone: "success", text: "var(--fs-tone-success-text)" },
  attention: { tone: "info", text: "var(--fs-tone-info)" },
  none: { tone: "neutral", text: "var(--fs-text-secondary)" },
} satisfies Record<string, ToneStyle>;

export type StatusTone = keyof typeof TONES;

export function StatusChip({ tone, label }: { tone: StatusTone; label: string }) {
  const { tone: token, text }: ToneStyle = TONES[tone];
  return (
    <span
      className="fs-status"
      style={{
        color: text,
        background: `var(--fs-tone-${token}-bg)`,
        borderColor: `var(--fs-tone-${token})`,
      }}
    >
      {label}
    </span>
  );
}
