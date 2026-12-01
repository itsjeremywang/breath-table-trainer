// Print the default CO2 and O2 tables. Usage: npm run tables -- 0:47 2:00
import { generateTable, sanitizeTableSettings, tableTotals } from '../js/tables.js';
import { TYPE_NAMES, formatTime } from '../js/stats.js';

const parse = (text) => text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
const inputs = process.argv.slice(2);

for (const input of inputs.length ? inputs : ['0:47', '2:00']) {
  for (const type of ['co2', 'o2']) {
    const table = generateTable(type, parse(input), sanitizeTableSettings());
    const totals = tableTotals(table);
    console.log(`\n${TYPE_NAMES[type]} — PB ${formatTime(table.pb)}`);
    console.log('Round  Breathe  Hold  % of PB');
    for (const r of table.rounds) {
      const pct = `${Math.round((r.hold / table.pb) * 100)}%`;
      console.log(
        `${String(r.round).padStart(5)}  ${formatTime(r.rest).padStart(7)}  ${formatTime(r.hold)}  ${pct.padStart(7)}`,
      );
    }
    console.log(`Total ${formatTime(totals.total)} (holding ${formatTime(totals.hold)})`);
  }
}
