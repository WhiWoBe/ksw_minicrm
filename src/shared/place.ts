export type PlaceAddress = Record<string, string | undefined>;

function first(address: PlaceAddress, keys: string[]) {
  for (const key of keys) {
    const value = address[key]?.trim();
    if (value) return value;
  }
  return "";
}

export function placeLabel(address: PlaceAddress, displayName = "") {
  const venue = first(address, ["attraction", "building", "amenity", "tourism"]);
  const city = first(address, ["city", "town", "village", "municipality"]);
  const named = [venue, city].filter(Boolean);
  if (named.length) return named.join(", ");
  return displayName
    .split(",")
    .slice(0, 2)
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}
