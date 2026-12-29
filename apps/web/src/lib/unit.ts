/** "KILOGRAM" -> "KG"; "RM/KEPING" -> "KEPING"; other units (BIJI, TANGKAI, ...) are shown as they are. */
export function unitLabel(unit: string): string {
  const u = unit.trim().toUpperCase().replace(/^RM\s*\/\s*/, '');
  return u === 'KILOGRAM' ? 'KG' : u;
}
