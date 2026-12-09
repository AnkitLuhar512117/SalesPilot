/** Client-safe formatting of canonical CRM values. */
import { formatDate, formatMoney } from "../domain/values";
import { parseBudgetValue, stageLabel } from "../policy/engine";

export function displayValue(field: string, value: string | null): string {
  if (value === null || value === "") return "Unknown";
  if (field === "budget_amount") {
    const b = parseBudgetValue(value);
    return b ? formatMoney(b) : value;
  }
  if (field === "expected_close_date") return formatDate(value);
  if (field === "stage_key") return stageLabel(value);
  return value;
}
