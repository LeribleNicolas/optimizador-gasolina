// Rutas con OpenStreetMap: Nominatim (buscar lugares) y Valhalla de FOSSGIS (ruta y límites de velocidad).
// Los dos servicios son gratuitos y piden como mucho 1 petición por segundo, siempre a petición del usuario.
(function (root) {
  "use strict";
  const NOMINATIM = "https://nominatim.openstreetmap.org", VALHALLA = "https://valhalla1.openstreetmap.de";
  const PAUSA = 1100, OTRAS = "Calles y enlaces";

  class Aviso extends Error {}   // errores con un texto pensado para el usuario

  const siguiente = {};
  async function pedir(base, ruta, opciones) {
    const ahora = Date.now(), turno = Math.max(ahora, siguiente[base] || 0);
    siguiente[base] = turno + PAUSA;
    if (turno > ahora) await new Promise(r => setTimeout(r, turno - ahora));
    let r;
    try { r = await fetch(base + ruta, { ...opciones, signal: AbortSignal.timeout(25000) }); }
    catch { throw new Aviso("No se ha podido conectar con OpenStreetMap. Prueba más tarde o usa «Solo distancia»."); }
    if (r.status === 429) throw new Aviso("OpenStreetMap está recibiendo demasiadas peticiones. Espera un minuto.");
    return { ok: r.ok, datos: await r.json().catch(() => null) };
  }

  const vistos = new Map();
  async function buscar(texto) {
    const t = texto.trim();
    const c = /^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(t);
    if (c && Math.abs(c[1]) <= 90 && Math.abs(c[2]) <= 180) return { lat: +c[1], lon: +c[2], nombre: "Punto del mapa" };
    if (vistos.has(t)) return vistos.get(t);
    // viewbox da preferencia a España sin excluir otros países.
    const q = new URLSearchParams({ format: "jsonv2", limit: 1, "accept-language": "es", viewbox: "-18.5,43.9,4.5,27.5", q: t });
    const { ok, datos } = await pedir(NOMINATIM, "/search?" + q);
    if (!ok || !Array.isArray(datos)) throw new Aviso("La búsqueda de lugares no responde ahora. Marca los puntos en el mapa.");
    if (!datos.length) throw new Aviso(`No encuentro «${t}». Prueba con la ciudad o marca el punto en el mapa.`);
    const p = { lat: +datos[0].lat, lon: +datos[0].lon, nombre: datos[0].display_name };
    vistos.set(t, p);
    return p;
  }

  // Velocidad máxima útil de un trozo de vía (km/h). legal: si el límite consta en el mapa.
  function limite(e) {
    const lenta = e.speed < 40, clase = e.road_class;
    let v = e.speed_limit > 0 && e.speed_limit < 200 ? e.speed_limit : null;
    const legal = v !== null;
    if (!legal) {
      v = clase === "motorway" ? 120 : clase === "residential" ? 30 : clase === "service_other" ? 20
        : clase === "unclassified" || lenta ? 50 : 90;
      if (e.use === "ramp" || e.use === "turn_channel") v = Math.min(v, 60);
    }
    // En ciudad casi nunca se circula al límite: se usa la velocidad habitual que estima Valhalla.
    if (v <= 50 && e.speed > 0) v = Math.min(v, Math.max(20, e.speed));
    return { limite: Math.max(20, Math.round(v)), legal };
  }

  // Agrupa los cientos de trozos de vía en tramos con nombre: [{nombre, km, partes: [{km, limite}]}]
  function agrupar(edges) {
    const total = edges.reduce((a, e) => a + e.length, 0), minimo = Math.min(3, Math.max(0.3, total * 0.03));
    let g = [];
    const unir = (lista, x) => {
      const u = lista[lista.length - 1];
      if (u && u.nombre === x.nombre) { u.km += x.km; u.partes.push(...x.partes); } else lista.push({ ...x, partes: [...x.partes] });
      return lista;
    };
    for (const e of edges) if (e.length > 0) unir(g, { nombre: e.names?.[0] || OTRAS, km: e.length, partes: [{ km: e.length, ...limite(e) }] });
    // Un trocito entre dos partes de la misma vía (una glorieta, un puente) pertenece a esa vía.
    g = g.map((x, i) => x.km < minimo && g[i - 1] && g[i - 1].nombre === g[i + 1]?.nombre ? { ...x, nombre: g[i - 1].nombre } : x).reduce(unir, []);
    g = g.map(x => x.km < minimo ? { ...x, nombre: OTRAS } : x).reduce(unir, []);
    for (const x of g) {
      const m = new Map();
      for (const p of x.partes) m.set(p.limite, (m.get(p.limite) || 0) + p.km);
      x.kmLegal = x.partes.reduce((a, p) => a + (p.legal ? p.km : 0), 0);
      x.partes = [...m].map(([l, km]) => ({ limite: l, km }));
    }
    return g;
  }

  // Polilínea codificada con 6 decimales → [[lat, lon], ...]
  function descodificar(s) {
    const puntos = [];
    let i = 0, lat = 0, lon = 0;
    const leer = () => {
      let b, d = 0, r = 0;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << d; d += 5; } while (b >= 32);
      return r & 1 ? ~(r >> 1) : r >> 1;
    };
    while (i < s.length) { lat += leer(); lon += leer(); puntos.push([lat / 1e6, lon / 1e6]); }
    return puntos;
  }

  async function trazar(a, b) {
    const enviar = (ruta, cuerpo) => pedir(VALHALLA, ruta, { method: "POST", body: JSON.stringify(cuerpo) });
    const r = await enviar("/route", { locations: [a, b].map(p => ({ lat: p.lat, lon: p.lon })), costing: "auto", directions_type: "none" });
    const codigo = r.datos?.error_code;
    if (codigo === 154) throw new Aviso("La ruta es demasiado larga: el máximo son unos 1.000 km.");
    if (codigo === 442 || codigo === 170 || codigo === 171) throw new Aviso("No hay ruta en coche entre esos dos puntos.");
    const forma = r.datos?.trip?.legs?.[0]?.shape;
    if (!r.ok || !forma) throw new Aviso("El servicio de rutas no responde ahora. Prueba más tarde o usa «Solo distancia».");
    const t = await enviar("/trace_attributes", {
      encoded_polyline: forma, costing: "auto", shape_match: "edge_walk",
      filters: { action: "include", attributes: ["edge.length", "edge.speed", "edge.speed_limit", "edge.road_class", "edge.names", "edge.use"] }
    });
    if (t.datos?.error_code === 154) throw new Aviso("La ruta es demasiado larga: el máximo son unos 1.000 km.");
    if (!t.ok || !t.datos?.edges?.length) throw new Aviso("No se han podido leer los límites de velocidad de esa ruta. Prueba con otros puntos.");
    const tramos = agrupar(t.datos.edges);
    return { tramos, km: tramos.reduce((x, y) => x + y.km, 0), forma: descodificar(forma) };
  }

  const api = { buscar, trazar, agrupar, limite, descodificar, Aviso, OTRAS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Ruta = api;
})(typeof self !== "undefined" ? self : this);
