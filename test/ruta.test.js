const test = require("node:test"), assert = require("node:assert");
const M = require("../model.js"), R = require("../ruta.js");
const coche = { combustible: "gasolina", cc: 1498, cv: 130, carroceria: "compacto", marchas: 6 };
const e = (length, speed, speed_limit, road_class, name, use = "road") => ({ length, speed, speed_limit, road_class, use, names: name ? [name] : undefined });

test("usa el límite legal y estima el que falta según la vía", () => {
  assert.deepEqual(R.limite(e(1, 118, 100, "motorway")), { limite: 100, legal: true });
  assert.deepEqual(R.limite(e(1, 118, undefined, "motorway")), { limite: 120, legal: false });
  assert.equal(R.limite(e(1, 75, 0, "trunk")).limite, 90);
  assert.equal(R.limite(e(1, 55, 0, "motorway", null, "ramp")).limite, 60);
  assert.equal(R.limite(e(1, 24, 50, "primary")).limite, 24);   // ciudad: velocidad habitual
});
test("agrupar conserva los kilómetros y absorbe los trocitos", () => {
  const g = R.agrupar([e(0.2, 13, 30, "residential", "Calle A"), e(0.2, 13, 30, "residential", "Calle B"), e(50, 118, 120, "motorway", "A-2"), e(0.1, 30, 50, "trunk", "Glorieta"), e(50, 118, 100, "motorway", "A-2")]);
  assert.deepEqual(g.map(x => x.nombre), [R.OTRAS, "A-2"]);
  assert.ok(Math.abs(g.reduce((a, x) => a + x.km, 0) - 100.5) < 1e-9);
  assert.ok(Math.abs(g[1].partes.reduce((a, p) => a + p.km, 0) - g[1].km) < 1e-9);
});
test("descodifica la polilínea de 6 decimales", () => {
  assert.deepEqual(R.descodificar("_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI"), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
});
test("con un solo límite, la ruta da el mismo óptimo que el cálculo simple", () => {
  const simple = M.calcular(coche, { km: 200, precio: 1.5, limite: 120 }).optimo;
  const r = M.calcularRuta(coche, [{ nombre: "x", km: 200, partes: [{ km: 200, limite: 120 }] }], 1.5);
  assert.equal(r.principal.kmh, simple.kmh);
  assert.ok(Math.abs(r.total.euros - simple.euros) < 1e-9 && Math.abs(r.total.horas - simple.horas) < 1e-9);
});
test("la ruta mixta respeta cada límite y cuadra los totales", () => {
  const tramos = [{ nombre: "ciudad", km: 10, partes: [{ km: 6, limite: 25 }, { km: 4, limite: 50 }] }, { nombre: "A-2", km: 200, partes: [{ km: 160, limite: 120 }, { km: 40, limite: 80 }] }];
  const r = M.calcularRuta(coche, tramos, 1.5), t = r.total;
  for (const x of r.tramos) assert.ok(x.kmh <= x.limite);
  assert.ok(t.euros <= r.alLimite.euros && t.horas >= r.alLimite.horas);
  assert.ok(Math.abs(r.tramos.reduce((a, x) => a + x.euros, 0) - t.euros) < 1e-9 && Math.abs(t.km - 210) < 1e-9);
});
test("los tramos de ciudad no cambian la velocidad óptima en autovía", () => {
  const simple = M.calcular(coche, { km: 20, precio: 1.5, limite: 120 }).optimo.kmh;
  for (const ciudad of [0, 2, 50]) {
    const r = M.calcularRuta(coche, [{ nombre: "c", km: ciudad, partes: [{ km: ciudad, limite: 20 }] }, { nombre: "A-7", km: 20, partes: [{ km: 20, limite: 120 }] }], 1.5);
    assert.equal(r.tramos[1].kmh, simple);
  }
});
