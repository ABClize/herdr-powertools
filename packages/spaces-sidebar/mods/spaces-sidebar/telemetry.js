import { div } from "gpui-kit";
import { h_flex } from "gpui-base";

function speed(n) {
  if (!Number.isFinite(n) || n < 0) return "…";
  const unit = n >= 1048576 ? 1048576 : 1024;
  const value = n / unit;
  return (value < 10 && value > 0 ? value.toFixed(1) : Math.round(value)) + (unit === 1024 ? " KB/s" : " MB/s");
}

// A compact line under the existing load bars. Do not show stale traffic as live.
export function networkRow(s, t, id, narrow) {
  const line = h_flex().id("network-" + id).items_center().flex_none().gap(9).px(8).h(21).text_size(10.5).text_color(t.muted);
  if (s.error) return line.text_color(t.dim).child("Readings unavailable");
  const lines = ["Interface speeds · sample averages"];
  const trend = s.trend ?? [];
  if (trend.length > 1) {
    for (const [label, key] of [["↓", "down"], ["↑", "up"]]) {
      const values = trend.map(v => v[key]);
      const peak = Math.max(...values);
      const bars = values.map(n => "▁▂▃▄▅▆▇█"[Math.round(7 * n / (peak || 1))]).join("");
      lines.push(`${label} ${bars}  Peak ${speed(peak)}`);
    }
    lines.push(`Last ${trend.length} samples · each row scaled to its peak`);
  }
  if (s.responseMs) lines.push(`Herdr round trip ${s.responseMs} ms (includes remote process startup)`);
  line.tooltip(lines.join("\n"));
  for (const [arrow, rate, ink] of [["↓", s.net?.down, t.ansi4], ["↑", s.net?.up, t.ansi2]]) {
    line.child(h_flex().items_center().gap(3).child(div().text_color(ink).child(arrow))
      .child(div().truncate().child(speed(rate))));
  }
  if (!narrow && s.responseMs) line.child(div().flex_1()).child(div().text_color(t.dim).child("RTT " + s.responseMs + " ms"));
  return line;
}
