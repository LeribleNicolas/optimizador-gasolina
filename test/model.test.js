const test = require("node:test"), assert = require("node:assert");
const M = require("../model.js");
const coche = { combustible: "gasolina", cc: 1498, cv: 130, carroceria: "compacto", marchas: 6 };
const viaje = { km: 100, precio: 1.5, limite: 120 };

test("el óptimo minimiza dinero × tiempo y está entre el más barato y el límite", () => {
  const r = M.calcular(coche, viaje);
  for (const p of r.curva) assert.ok(p.euros * p.horas >= r.optimo.euros * r.optimo.horas);
  assert.ok(r.ahorro.kmh <= r.optimo.kmh && r.optimo.kmh <= 120);
});
test("la distancia y el precio no cambian la velocidad óptima", () => {
  assert.equal(M.calcular(coche, viaje).optimo.kmh, M.calcular(coche, { ...viaje, km: 700, precio: 2 }).optimo.kmh);
});
test("el consumo real a 120 ajusta la curva", () => {
  const r = M.calcular({ ...coche, real120: 7 }, viaje);
  assert.ok(Math.abs(r.curva.find(p => p.kmh === 120).l100 - 7) < 1e-9);
});
test("las rpm indicadas a 120 se respetan en la marcha más larga", () => {
  assert.ok(Math.abs(M.punto({ ...coche, rpm120: 2500 }, 6, 120).rpm - 2500) < 1e-6);
});
test("consumos verosímiles en todas las combinaciones habituales", () => {
  for (const combustible of ["gasolina", "diesel"]) for (const carroceria in M.CARROCERIAS) for (const marchas of [5, 6, 8]) {
    const p = M.calcular({ combustible, carroceria, marchas, cc: 1968, cv: 150 }, viaje).curva.find(q => q.kmh === 100);
    assert.ok(p.l100 > 3 && p.l100 < 11, `${combustible} ${carroceria} ${marchas}: ${p.l100}`);
  }
});
test("la masa y la aerodinámica del modelo sustituyen a las del tipo", () => {
  const ligero = M.calcular({ ...coche, masa: 1000, cda: 0.55 }, viaje), pesado = M.calcular({ ...coche, masa: 2200, cda: 1 }, viaje);
  assert.ok(ligero.optimo.l100 < pesado.optimo.l100);
});
test("todos los motores de datos/ dan un resultado verosímil", () => {
  const fs = require("node:fs"), malos = [];
  let n = 0;
  for (const [clave, modelos] of JSON.parse(fs.readFileSync(__dirname + "/../datos/coches.json"))) for (const [mo, gens] of modelos) for (const [, motores] of gens) for (const m of motores) {
    if (!m[2] || !m[3] || !m[5] || !m[6]) continue;
    n++;
    const r = M.calcular({ combustible: m[1] === "d" ? "diesel" : "gasolina", cc: m[2], cv: m[3], marchas: m[4] ?? 6, masa: m[5] + 75, cda: m[6] }, viaje);
    if (!r.optimo || !(r.optimo.l100 > 2 && r.optimo.l100 < 22) || r.optimo.kmh < 50) malos.push([clave, mo, ...m, r.optimo?.kmh, r.optimo?.l100].join(" "));
  }
  assert.ok(malos.length < n * 0.005, `${malos.length} de ${n}:\n` + malos.slice(0, 15).join("\n"));
  console.log(`${n} motores, ${malos.length} fuera de rango`, malos.slice(0, 8));
});
