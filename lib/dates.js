// Date-range parsing for the APIs.
import { InputError } from "./respond.js";
import { addDays, isDate, localDate } from "./time.js";

export function today() {
  return localDate(Date.now());
}

export function range(url, { defaultDays = 60, maxDays = 125 } = {}) {
  const from = url.searchParams.get("from") || today();
  const to = url.searchParams.get("to") || addDays(from, defaultDays);
  if (!isDate(from) || !isDate(to)) throw new InputError("Dates look like 2026-12-08.");
  if (to < from) throw new InputError("The end date is before the start date.");
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > maxDays) throw new InputError("That's too many days at once.");
  return { from, to };
}
