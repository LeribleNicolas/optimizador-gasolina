// Modelo físico de consumo a velocidad constante, en llano y sin viento.
// Funciona en el navegador (window.Modelo) y en Node (module.exports).
(function (root) {
  "use strict";

  // Masa con conductor (kg) y área frontal × coeficiente aerodinámico (m²). Valores típicos, no de un modelo concreto.
  const CARROCERIAS = {
    utilitario:  { nombre: "Utilitario",          masa: 1150, cda: 0.64 },
    compacto:    { nombre: "Compacto",            masa: 1350, cda: 0.65 },
    berlina:     { nombre: "Berlina",             masa: 1520, cda: 0.62 },
    familiar:    { nombre: "Familiar",            masa: 1540, cda: 0.68 },
    suv:         { nombre: "SUV compacto",        masa: 1500, cda: 0.79 },
    suvgrande:   { nombre: "SUV grande",          masa: 1950, cda: 0.95 },
    monovolumen: { nombre: "Monovolumen",         masa: 1650, cda: 0.82 },
    furgoneta:   { nombre: "Furgoneta",           masa: 1950, cda: 1.25 },
    deportivo:   { nombre: "Deportivo",           masa: 1430, cda: 0.64 }
  };

  // mjl: energía por litro. eta: rendimiento indicado. v1/vn: km/h por cada 1.000 rpm en primera y en la marcha más larga.
  const COMBUSTIBLES = {
    gasolina: { nombre: "Gasolina", mjl: 32.0, eta: 0.39, rpmMin: 1300, rpmMax: 6200, rpmPot: 5600, v1: 7.8, vn: { 4: 31, 5: 34, 6: 39, 7: 43, 8: 46, 9: 49, 10: 51 } },
    diesel:   { nombre: "Diésel",   mjl: 35.8, eta: 0.43, rpmMin: 1200, rpmMax: 4500, rpmPot: 3800, v1: 8.3, vn: { 4: 38, 5: 45, 6: 53, 7: 57, 8: 61, 9: 64, 10: 66 } }
  };

  const CRR = 0.0095, RHO = 1.2, G = 9.81, PASOS_CVT = 24, ETA_TRANS = 0.93, P_AUX = 500;

  function kmhPor1000(coche) {
    // Un variador (0 marchas) se trata como muchas marchas muy juntas.
    const c = COMBUSTIBLES[coche.combustible], n = coche.marchas || PASOS_CVT;
    // Si se conocen las rpm reales a 120 km/h, mandan sobre el valor típico.
    const vn = coche.rpm120 ? 120000 / coche.rpm120 : c.vn[coche.marchas || 7];
    return Array.from({ length: n }, (_, i) => {
      const x = 1 - Math.pow(1 - i / (n - 1), 1.8);
      return c.v1 * Math.pow(vn / c.v1, x);
    });
  }

  // Presión media de fricción (bar)
  function friccion(comb, rpm) {
    const k = rpm / 1000;
    return comb === "diesel" ? 0.75 + 0.35 * k + 0.045 * k * k
                             : 0.80 + 0.13 * k + 0.045 * k * k;
  }

  function potenciaMax(coche, rpm) {
    const c = COMBUSTIBLES[coche.combustible];
    const kw = coche.cv * 0.7355, cvl = coche.cv / (coche.cc / 1000);
    const turbo = coche.combustible === "diesel" || cvl > 85;
    const wPot = c.rpmPot * Math.PI / 30, w = rpm * Math.PI / 30;
    let par = (turbo ? 1.5 : 1.15) * kw * 1000 / wPot;
    if (turbo && rpm < 1700) par *= Math.max(0.35, 1 - (1700 - rpm) / 1100);
    return Math.min(par * w, kw * 1000);
  }

  // Consumo en una marcha. Devuelve null si el motor no puede ir ahí.
  function punto(coche, marcha, kmh) {
    const c = COMBUSTIBLES[coche.combustible];
    const b = coche.masa && coche.cda ? coche : CARROCERIAS[coche.carroceria];
    const rpm = 1000 * kmh / kmhPor1000(coche)[marcha - 1];
    if (rpm < c.rpmMin || rpm > c.rpmMax) return null;
    const v = kmh / 3.6;
    const fuerza = b.masa * G * CRR + 0.5 * RHO * b.cda * v * v;
    const pMotor = fuerza * v / ETA_TRANS + P_AUX;
    if (pMotor > 0.8 * potenciaMax(coche, rpm)) return null;
    const caudal = coche.cc * 1e-6 * rpm / 120;            // m³/s barridos (4 tiempos)
    const bmep = pMotor / caudal / 1e5;                    // bar
    const fmep = friccion(coche.combustible, rpm);
    // Con poca carga la mariposa de un gasolina estrangula la admisión y se pierde energía bombeando.
    const pmep = coche.combustible === "gasolina" ? Math.max(0.05, 0.75 - 0.075 * (bmep + fmep)) : 0.1;
    const pComb = (bmep + fmep + pmep) * 1e5 * caudal / c.eta;
    const l100 = pComb / v * 1e5 / (c.mjl * 1e6);
    return { marcha, kmh, rpm, l100 };
  }

  function mejorMarcha(coche, kmh) {
    let m = null;
    for (let g = 1; g <= (coche.marchas || PASOS_CVT); g++) {
      const p = punto(coche, g, kmh);
      if (p && (!m || p.l100 < m.l100)) m = p;
    }
    return m;
  }

  function ajuste(coche) {
    const r = coche.real120 && mejorMarcha(coche, 120);
    return r ? coche.real120 / r.l100 : 1;
  }

  // coche: {combustible, cc, cv, carroceria o masa y cda, marchas (0 = variador), rpm120?, real120?}; viaje: {km, precio, limite}
  function calcular(coche, viaje) {
    const factor = ajuste(coche);
    const completar = p => {
      if (!p) return null;
      const l100 = p.l100 * factor, horas = viaje.km / p.kmh, euros = viaje.km / 100 * l100 * viaje.precio;
      // Óptimo = mínimo de dinero × tiempo: a partir de ahí, ganar un 1 % de tiempo cuesta más de un 1 % de dinero.
      return { ...p, l100, horas, euros, indice: euros * horas };
    };
    const curva = [], marchas = Array.from({ length: coche.marchas }, () => []);
    for (let v = 20; v <= viaje.limite; v++) {
      const m = completar(mejorMarcha(coche, v));
      if (m) curva.push(m);
      for (let g = 1; g <= coche.marchas; g++) {
        const p = completar(punto(coche, g, v));
        if (p) marchas[g - 1].push(p);
      }
    }
    const min = (xs, k) => xs.reduce((a, b) => (!a || b[k] < a[k] ? b : a), null);
    return {
      factor, curva, marchas,
      optimo: min(curva, "indice"),
      ahorro: min(curva, "euros"),
      rapido: curva[curva.length - 1] || null,
      porMarcha: marchas.map(xs => min(xs, "indice"))
    };
  }

  // Ruta con varios límites. tramos: [{nombre, km, partes: [{km, limite}]}]
  // El óptimo es el mínimo de (dinero total × tiempo total). Para llegar a él, todos los tramos deben valorar
  // igual cada hora: se prueba un abanico de valores de la hora (€/h) y se queda el que da menor producto.
  function calcularRuta(coche, tramos, precio) {
    const factor = ajuste(coche), limites = [...new Set(tramos.flatMap(t => t.partes.map(p => p.limite)))];
    const puntos = [];
    for (let v = 20; v <= Math.max(...limites); v++) {
      const m = mejorMarcha(coche, v);
      if (m) puntos.push({ ...m, l100: m.l100 * factor, euros: m.l100 * factor / 100 * precio, horas: 1 / v });   // por km
    }
    if (!puntos.length) return null;
    const kmPorLimite = new Map(limites.map(l => [l, 0]));
    for (const t of tramos) for (const p of t.partes) kmPorLimite.set(p.limite, kmPorLimite.get(p.limite) + p.km);
    const candidatos = new Map(limites.map(l => {
      const c = puntos.filter(p => p.kmh <= l);
      return [l, c.length ? c : [puntos[0]]];
    }));
    const elegir = hora => new Map(limites.map(l => [l, candidatos.get(l).reduce((a, b) => b.euros + hora * b.horas < a.euros + hora * a.horas ? b : a)]));
    const alLimite = new Map(limites.map(l => [l, candidatos.get(l).at(-1)]));
    const sumar = (plan, partes) => partes.reduce((s, p) => {
      const q = plan.get(p.limite);
      return { km: s.km + p.km, euros: s.euros + p.km * q.euros, horas: s.horas + p.km * q.horas };
    }, { km: 0, euros: 0, horas: 0 });
    const todo = [...kmPorLimite].map(([limite, km]) => ({ limite, km }));
    let mejor = null;
    for (let i = 0; i <= 300; i++) {
      const plan = elegir(i === 0 ? 0 : 0.05 * Math.pow(1.035, i)), s = sumar(plan, todo);
      if (!mejor || s.euros * s.horas < mejor.total.euros * mejor.total.horas) mejor = { plan, total: s };
    }
    const cerrar = s => ({ ...s, l100: s.euros / precio / s.km * 100 });
    // Velocidad a la que se hace la mayor parte de los kilómetros
    const kmPorVel = new Map();
    for (const { limite, km } of todo) { const p = mejor.plan.get(limite); kmPorVel.set(p, (kmPorVel.get(p) || 0) + km); }
    const [principal, kmPrincipal] = [...kmPorVel].reduce((a, b) => b[1] > a[1] ? b : a);
    return {
      total: cerrar(mejor.total), alLimite: cerrar(sumar(alLimite, todo)), principal, kmPrincipal,
      tramos: tramos.map(t => {
        const larga = t.partes.reduce((a, b) => b.km > a.km ? b : a), vs = t.partes.filter(p => p.km >= t.km * 0.1).map(p => mejor.plan.get(p.limite).kmh);
        return { nombre: t.nombre, ...cerrar(sumar(mejor.plan, t.partes)), kmh: mejor.plan.get(larga.limite).kmh, marcha: mejor.plan.get(larga.limite).marcha, min: Math.min(...vs), max: Math.max(...vs), limite: larga.limite };
      })
    };
  }

  const api = { CARROCERIAS, COMBUSTIBLES, kmhPor1000, punto, mejorMarcha, calcular, calcularRuta };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Modelo = api;
})(typeof self !== "undefined" ? self : this);
