export const shortenName = (name: string) => (name.length > 16 ? `${name.slice(0, 12)}...` : name);

export const withAlpha = (hex: string, alpha: number) => {
  const normalized = hex.replace("#", "");
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/** Empty bars right of the last point: a quarter of the bars drawn, at most 25, so a short history fills the width. */
export const rightOffsetFor = (bars: number) => Math.min(25, Math.max(1, Math.ceil(bars / 4)));

/** The least height of the price scale: a fifth of the option's range, so a near-flat line does not fill the chart. */
export const minimumSpan = (option: { lowerBound: number; upperBound: number }) =>
  (option.upperBound - option.lowerBound) / 5;

/** `range` widened about its middle to at least `span`, then moved back inside the option's bounds. */
export function widenRange(
  range: { minValue: number; maxValue: number },
  option: { lowerBound: number; upperBound: number },
): { minValue: number; maxValue: number } {
  const span = minimumSpan(option);
  if (range.maxValue - range.minValue >= span) return range;
  const middle = (range.minValue + range.maxValue) / 2;
  const low = Math.min(Math.max(middle - span / 2, option.lowerBound), option.upperBound - span);
  return { minValue: low, maxValue: low + span };
}
