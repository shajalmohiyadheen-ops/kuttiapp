import type { Cell } from './statement';

export interface ProjectRow {
  code: string | null;
  name: string;
}

const text = (c: Cell) => (c instanceof Date ? c.toISOString().slice(0, 10) : c === null || c === undefined ? '' : String(c)).trim().replace(/\s+/g, ' ');

/**
 * Reads a project list from spreadsheet rows. A header row with "code" and "name" (or "project")
 * picks the columns; without one, column A is the code and column B the name. A row with only one
 * value is a name without a code. Duplicate names (ignoring case) keep the first.
 */
export function parseProjectRows(rows: Cell[][]): ProjectRow[] {
  let codeCol = 0;
  let nameCol = 1;
  let start = 0;
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const cells = (rows[i] ?? []).map((c) => text(c).toLowerCase());
    const n = cells.findIndex((c) => c === 'name' || c === 'project' || c === 'project name' || c === 'description');
    if (n >= 0) {
      nameCol = n;
      const c = cells.findIndex((x) => x === 'code' || x === 'project code' || x === 'no' || x === 'no.' || x === 'ref' || x === 'reference');
      codeCol = c >= 0 ? c : -1;
      start = i + 1;
      break;
    }
  }
  const out: ProjectRow[] = [];
  const seen = new Set<string>();
  for (const row of rows.slice(start)) {
    if (!row) continue;
    let code = codeCol >= 0 ? text(row[codeCol]) : '';
    let name = text(row[nameCol]);
    if (!name && code && start === 0) [name, code] = [code, ''];
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ code: code || null, name });
  }
  return out;
}
