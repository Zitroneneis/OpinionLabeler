/** Headlines come from strangers, so a cell must never run as a spreadsheet formula. */
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export const toCsv = (rows: string[][]) => rows.map((row) => row.map(cell).join(",") + "\r\n").join("");
