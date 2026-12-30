// Tests only: moves the clock of the local server, so the browser test can live « tomorrow at 08:30 ».
//   PLATELI_TEST_CLOCK=/tmp/plateli-clock node --import ./tests/clock.mjs dev-server.mjs
// The file holds a number of milliseconds added to Date.now(); it is read again whenever it changes.
// Never loaded by Vercel (only with --import), and without PLATELI_TEST_CLOCK it does nothing.
import { readFileSync, watchFile } from "node:fs";

const file = process.env.PLATELI_TEST_CLOCK;
if (file) {
  let offset = 0;
  const read = () => { try { offset = Number(readFileSync(file, "utf8").trim()) || 0; } catch { offset = 0; } };
  read();
  watchFile(file, { interval: 100 }, read);
  const real = Date.now.bind(Date);
  Date.now = () => real() + offset;
}
