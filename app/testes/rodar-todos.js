// Roda todos os testes automáticos: node app/testes/rodar-todos.js
const { execFileSync } = require('child_process'),
  fs = require('fs'),
  path = require('path');
const dir = __dirname,
  testes = fs
    .readdirSync(dir)
    .filter((f) => /^testes_.*\.js$/.test(f))
    .sort();
let falhas = 0;
for (const t of testes) {
  try {
    const out = execFileSync(process.execPath, [path.join(dir, t)], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
      .trim()
      .split('\n')
      .pop();
    console.log(`✔ ${t.padEnd(34)} ${out}`);
  } catch (e) {
    falhas++;
    console.log(
      `✘ ${t.padEnd(34)} ${String(e.stdout || e.message)
        .trim()
        .split('\n')
        .pop()}`
    );
  }
}
console.log(`\n${testes.length - falhas}/${testes.length} arquivos de teste OK`);
process.exit(falhas ? 1 : 0);
