export const chartTooltipStyles = {
  contentStyle: {
    backgroundColor: "var(--surface-2)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    color: "var(--text)",
  },
  // Recharts uses black for tooltip rows without a series color.
  itemStyle: { color: "var(--text)" },
};
