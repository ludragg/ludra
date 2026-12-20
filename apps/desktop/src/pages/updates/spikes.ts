export function spikes(center: number, radius: number, inner: number, turn = 0, points = 12): string {
  const corners: string[] = [];
  for (let index = 0; index < points * 2; index++) {
    const reach = index % 2 === 0 ? radius : radius * inner;
    const angle = ((turn + (index * 180) / points) * Math.PI) / 180 - Math.PI / 2;
    corners.push(`${(center + reach * Math.cos(angle)).toFixed(1)} ${(center + reach * Math.sin(angle)).toFixed(1)}`);
  }
  return `M${corners.join(" L")} Z`;
}
