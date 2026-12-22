// Counters stay in memory on the collector, only rates reach shared state.
export function sampleNetwork(state, raw, now) {
  const links = new Map();
  for (const entry of (raw ?? "").split(",")) {
    const [id, rx, tx] = entry.split(" ");
    if (id && /^\d+$/.test(rx) && /^\d+$/.test(tx)) links.set(id, [Number(rx), Number(tx)]);
  }
  const last = state.sample;
  state.sample = { links, now };
  if (!last || !links.size || last.links.size !== links.size || now <= last.now || now - last.now > 130000) return null;
  const seconds = (now - last.now) / 1000;
  let down = 0, up = 0;
  for (const [id, [rx, tx]] of links) {
    const previous = last.links.get(id);
    if (!previous || rx < previous[0] || tx < previous[1]) return null;
    down += rx - previous[0];
    up += tx - previous[1];
  }
  return { down: Math.round(down / seconds), up: Math.round(up / seconds) };
}
