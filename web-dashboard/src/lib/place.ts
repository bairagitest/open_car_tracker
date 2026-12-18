/**
 * Label for a trip end. Uses the offline village name when known;
 * otherwise shows the coordinates the phone recorded, not "Unknown".
 */
export function placeLabel(village: string | null | undefined, coords: string | null | undefined): string {
  const name = (village ?? "").trim();
  if (name && name.toLowerCase() !== "unknown") return name;
  if (coords) {
    const [lat, lng] = coords.split(",");
    if (lat && lng) return `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
  }
  return "Unknown";
}
