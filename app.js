{
  const M = window.Modelo, $ = id => document.getElementById(id);
  const CAMPOS = ["marca", "modelo", "generacion", "motor", "combustible", "carroceria", "cc", "cv", "marchas", "km", "precio", "limite", "rpm120", "real120", "origen", "destino"];
  const PRECIOS = { gasolina: 1.436, diesel: 1.618 };
  const INICIAL = { marca: "", modelo: "", generacion: "", motor: "", combustible: "gasolina", carroceria: "compacto", cc: 1498, cv: 130, marchas: 6, km: 100, precio: PRECIOS.gasolina, limite: 120, rpm120: "", real120: "", origen: "", destino: "" };
  const CLAVE = "velocidad-optima";
  const num = (n, d = 0) => n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });
  const eur = n => num(n, 2) + "\u00a0€";
  const tiempo = h => {
    const m = Math.round(h * 60);
    return m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
  };
  let ultimo = null;

  for (const [id, mapa] of [["combustible", M.COMBUSTIBLES], ["carroceria", M.CARROCERIAS]])
    for (const [k, v] of Object.entries(mapa)) $(id).add(new Option(v.nombre, k));

  const SELECTORES = ["marca", "modelo", "generacion", "motor"];
  let elegido = null, marcas = [], marcaDatos = [];   // elegido: {masa, cda} del motor seleccionado

  let guardado = {};
  try { guardado = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { /* sin almacenamiento */ }
  for (const id of CAMPOS) {
    if (SELECTORES.includes(id)) continue;   // se rellenan al llegar los datos
    $(id).value = guardado[id] ?? INICIAL[id];
    if ($(id).tagName === "SELECT" && !$(id).value) $(id).value = INICIAL[id];
  }

  const enRuta = () => $("modo-ruta").checked;
  if (guardado.modo === "ruta") $("modo-ruta").checked = true;

  function leer() {
    const d = {}, malos = [];
    for (const id of CAMPOS) {
      if (SELECTORES.includes(id) || id === "origen" || id === "destino" || (id === "km" && enRuta())) continue;
      const e = $(id);
      if (e.tagName === "SELECT") { d[id] = isNaN(e.value) ? e.value : +e.value; continue; }
      const opcional = id === "rpm120" || id === "real120", n = e.valueAsNumber;
      const vacio = e.value === "" && !e.validity.badInput;
      const mal = vacio ? !opcional : !(n >= +e.min && n <= +e.max);
      e.setAttribute("aria-invalid", mal);
      if (mal) malos.push(e.labels[0].firstChild.textContent.trim() + " (de " + num(+e.min, +e.min % 1 ? 1 : 0) + " a " + num(+e.max) + ")");
      d[id] = vacio ? null : n;
    }
    if (elegido) Object.assign(d, elegido);
    return { d, malos };
  }

  function fallo(texto) {
    $("error").hidden = !texto;
    $("error").textContent = texto;
    $("resultado").hidden = $("detalle").hidden = !!texto;
  }

  function fila(celdas, si) {
    const tr = document.createElement("tr");
    if (si) tr.className = "si";
    for (const c of celdas) tr.insertCell().textContent = c;
    return tr;
  }

  function calcular() {
    const { d, malos } = leer();
    combos.forEach(c => c.sincronizar());
    if (malos.length) return fallo("Revisa: " + malos.join(", ") + ".");
    if (enRuta()) Object.assign(d, { km: 100, limite: 120 });   // la gráfica es por km: la distancia da igual
    const r = M.calcular(d, d);
    if (!r.optimo) return fallo("Con esos datos el motor no puede mover ese coche. Revisa cilindrada, potencia y tipo.");
    fallo("");
    try { localStorage.setItem(CLAVE, JSON.stringify(Object.fromEntries([["modo", enRuta() ? "ruta" : "km"], ...CAMPOS.map(i => [i, SELECTORES.includes(i) && i !== "marca" ? $(i).selectedOptions[0]?.text ?? "" : $(i).value])]))); } catch { /* sin almacenamiento */ }
    ultimo = r;
    for (const e of document.querySelectorAll(".solo-ruta")) e.hidden = !enRuta();
    for (const e of document.querySelectorAll(".solo-km")) e.hidden = enRuta();
    if (enRuta()) {
      prepararMapa();
      if (!ruta) {
        $("resultado").hidden = $("detalle").hidden = true;
        return;
      }
      const q = M.calcularRuta(d, ruta.tramos, d.precio);
      pintarRuta(q, d);
      ultimo = { ...r, optimo: q.principal };   // la gráfica señala la velocidad elegida para la ruta
    } else pintarViaje(r, d);
    pintarMarchas(r, d);
    dibujar();
  }

  function pintarViaje(r, d) {
    const o = r.optimo, rap = r.rapido;
    $("vel").textContent = o.kmh;
    $("marcha").textContent = `${d.marchas ? `En ${o.marcha}.ª` : "Con variador"}, a unas ${num(Math.round(o.rpm / 50) * 50)} rpm`;
    $("r-l").textContent = num(o.l100, 1) + " l/100 km";
    $("r-e").textContent = eur(o.euros);
    $("r-t").textContent = tiempo(o.horas);
    const dt = o.horas - rap.horas, de = rap.euros - o.euros;
    $("frase").textContent = rap.kmh === o.kmh
      ? "Es lo máximo que permite la vía: aquí ir más despacio no compensa."
      : `Ir a ${rap.kmh} ahorra ${tiempo(dt)} y cuesta ${eur(de)} más: pagas ${eur(de / dt)} por cada hora ganada.`;

    const vs = [...new Set([r.ahorro.kmh, o.kmh, rap.kmh, 50, 70, 80, 90, 100, 110, 120])].sort((a, b) => a - b)
      .map(v => r.curva.find(p => p.kmh === v)).filter(p => p && p.kmh >= r.ahorro.kmh);
    $("t-vel").replaceChildren(...vs.map(p => {
      const e = p.euros - o.euros, t = p.horas - o.horas;
      let nota = p === o || p.kmh === o.kmh ? "Óptima" : `${e < 0 ? "−" : "+"}${eur(Math.abs(e))}, ${t < 0 ? "−" : "+"}${tiempo(Math.abs(t))}`;
      if (p.kmh === r.ahorro.kmh) nota += p.kmh === o.kmh ? " y la más barata" : " (la más barata)";
      return fila([p.kmh, tiempo(p.horas), eur(p.euros), nota], p.kmh === o.kmh);
    }));
  }

  function pintarMarchas(r, d) {
    const o = r.optimo;
    $("b-mar").hidden = !d.marchas || enRuta();
    $("nota-graf").textContent = d.marchas ? "Cada línea gris es una marcha. La azul es la mejor marcha a cada velocidad." : "El variador elige la relación más favorable a cada velocidad.";
    $("t-mar").replaceChildren(...r.porMarcha.map((p, i) => p
      ? fila([i + 1 + ".ª", p.kmh, num(Math.round(p.rpm / 50) * 50), num(p.l100, 1)], p.marcha === o.marcha)
      : fila([i + 1 + ".ª", "No útil", "–", "–"])));
  }

  let ruta = null;
  function pintarRuta(q, d) {
    const p = q.principal, t = q.total, l = q.alLimite;
    $("vel").textContent = p.kmh;
    $("marcha").textContent = `${d.marchas ? `En ${p.marcha}.ª` : "Con variador"}, en ${num(q.kmPrincipal)} de los ${num(t.km)} km`;
    $("r-l").textContent = num(t.l100, 1) + " l/100 km";
    $("r-e").textContent = eur(t.euros);
    $("r-t").textContent = tiempo(t.horas);
    const dt = t.horas - l.horas, de = l.euros - t.euros;
    $("frase").textContent = dt * 60 < 0.5
      ? "En esta ruta lo mejor es ir siempre al límite de la vía."
      : `Ir siempre al límite ahorra ${tiempo(dt)} y cuesta ${eur(de)} más: pagas ${eur(de / dt)} por cada hora ganada.`;
    const legal = ruta.tramos.reduce((a, x) => a + x.kmLegal, 0) / ruta.km;
    $("nota-tramos").textContent = `De ${ruta.desde} a ${ruta.hasta}. El límite de velocidad consta en el ${num(legal * 100)} % del recorrido; en el resto es una estimación.`;
    $("t-tra").replaceChildren(...q.tramos.map(x => {
      const tr = fila([x.nombre, num(x.km, x.km < 10 ? 1 : 0), x.min === x.max ? `${x.kmh} km/h` : `${x.min}–${x.max} km/h`, d.marchas ? x.marcha + ".ª" : "Variador", tiempo(x.horas), eur(x.euros)]);
      [...tr.cells].forEach((c, i) => { c.dataset.l = ["Vía", "km", "Velocidad", "Marcha", "Tiempo", "Coste"][i]; });
      return tr;
    }));
  }

  // Mapa: Leaflet solo se carga si se usa una ruta.
  const puntos = { origen: null, destino: null };
  let mapa = null, capas = null, cargando = null;
  function prepararMapa() {
    if (mapa) return requestAnimationFrame(() => mapa.invalidateSize());
    cargando ??= new Promise((bien, mal) => {
      document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "vendor/leaflet/leaflet.css" }));
      document.head.append(Object.assign(document.createElement("script"), { src: "vendor/leaflet/leaflet.js", onload: bien, onerror: mal }));
    }).then(() => {
      mapa = L.map("mapa", { scrollWheelZoom: false }).setView([40.2, -3.7], 5);
      mapa.attributionControl.setPrefix(false);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(mapa);
      capas = L.layerGroup().addTo(mapa);
      mapa.on("click", e => {
        const id = !$("origen").value.trim() ? "origen" : "destino", c = e.latlng.wrap();
        $(id).value = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
        puntos[id] = { lat: c.lat, lon: c.lng };
        olvidarRuta();
        if ($("origen").value.trim() && $("destino").value.trim()) trazar();
        else $("estado-ruta").textContent = "Ahora marca el destino.";
      });
      pintarMapa();
    }).catch(() => { $("mapa").hidden = true; });
  }
  function pintarMapa() {
    if (!mapa) return;
    capas.clearLayers();
    if (ruta) {
      const linea = L.polyline(ruta.forma, { color: "#0b4ea2", weight: 5, opacity: .85 }).addTo(capas);
      mapa.fitBounds(linea.getBounds(), { padding: [24, 24] });
    }
    for (const [id, color] of [["origen", "#0b4ea2"], ["destino", "#d0202a"]]) {
      const p = puntos[id];
      if (p) L.circleMarker([p.lat, p.lon], { radius: 8, color: "#fff", weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(id === "origen" ? "Origen" : "Destino", { permanent: true, direction: "top", offset: [0, -8] }).addTo(capas);
    }
  }

  let intento = 0;
  function olvidarRuta() {
    intento++;
    $("trazar").disabled = false;
    ruta = null;
    pintarMapa();
    calcular();
  }
  async function trazar() {
    const di = t => { $("estado-ruta").textContent = t; }, textos = ["origen", "destino"].map(id => $(id).value.trim());
    if (textos.includes("")) return di("Escribe el origen y el destino.");
    const yo = ++intento;
    $("trazar").disabled = true;
    try {
      di("Buscando los lugares…");
      const a = await Ruta.buscar(textos[0]), b = await Ruta.buscar(textos[1]);
      if (yo !== intento) return;
      Object.assign(puntos, { origen: a, destino: b });
      di("Calculando la ruta…");
      const q = await Ruta.trazar(a, b);
      if (yo !== intento) return;
      const corto = p => p.nombre.split(",").slice(0, 2).join(",");
      ruta = { ...q, desde: corto(a), hasta: corto(b) };
      di(`${corto(a)} → ${corto(b)}: ${num(q.km)} km.`);
      pintarMapa();
      calcular();
    } catch (e) {
      if (yo !== intento) return;
      if (!(e instanceof Ruta.Aviso)) console.error(e);
      di(e instanceof Ruta.Aviso ? e.message : "Algo ha fallado al calcular la ruta. Prueba otra vez.");
    } finally { if (yo === intento) $("trazar").disabled = false; }
  }
  $("trazar").addEventListener("click", trazar);
  for (const id of ["origen", "destino"]) $(id).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); trazar(); } });

  const svg = document.querySelector("#grafica svg"), NS = "http://www.w3.org/2000/svg";
  let escala = null;
  function el(tag, attrs, texto) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (texto != null) e.textContent = texto;
    svg.append(e);
    return e;
  }
  function dibujar() {
    if (!ultimo || !svg.clientWidth) return;
    const r = ultimo, W = svg.clientWidth, H = svg.clientHeight, iz = 34, de = 14, ar = 26, ab = 40;
    const v0 = r.curva[0].kmh, v1 = Math.max(r.rapido.kmh, v0 + 1);
    const ls = r.curva.map(p => p.l100), alto = Math.max(...ls.slice(Math.floor(ls.length * .1)), r.ahorro.l100 * 2) * 1.08;
    const paso = alto > 24 ? 5 : alto > 9 ? 2 : 1, tope = Math.ceil(alto / paso) * paso;
    const x = v => iz + (v - v0) / (v1 - v0) * (W - iz - de), y = l => H - ab - l / tope * (H - ar - ab);
    svg.replaceChildren();
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    for (let l = 0; l <= tope; l += paso) {
      el("line", { x1: iz, x2: W - de, y1: y(l), y2: y(l), stroke: "var(--linea)" });
      el("text", { x: iz - 8, y: y(l) + 4, "text-anchor": "end" }, l);
    }
    el("text", { x: 0, y: 13 }, "l/100 km");
    const salto = W < 500 ? 20 : 10;
    for (let v = Math.ceil(v0 / salto) * salto; v <= v1; v += salto) el("text", { x: x(v), y: H - ab + 19, "text-anchor": "middle" }, v);
    el("text", { x: W - de, y: H - 4, "text-anchor": "end" }, "km/h");
    const linea = ps => "M" + ps.map(p => x(p.kmh).toFixed(1) + " " + y(p.l100).toFixed(1)).join("L");
    const rotulos = [];
    r.marchas.forEach((ps, i) => {
      ps = ps.filter(p => p.l100 <= tope);
      if (ps.length < 2) return;
      el("path", { d: linea(ps), fill: "none", stroke: "var(--gris)", "stroke-width": 1.5 });
      // La marcha se rotula en su extremo rápido, donde las líneas están más separadas.
      const f = ps[ps.length - 1];
      rotulos.push({ t: i + 1 + ".ª", x: Math.min(x(f.kmh), W - de - 4), y: y(f.l100) + (i === r.marchas.length - 1 ? 19 : -7) });
    });
    el("path", { d: linea(r.curva.filter(p => p.l100 <= tope)), fill: "none", stroke: "var(--azul)", "stroke-width": 3, "stroke-linejoin": "round" });
    rotulos.sort((a, b) => b.y - a.y).forEach((t, i, a) => {
      for (const q of a.slice(0, i)) if (Math.abs(q.x - t.x) < 24 && q.y - t.y < 15) t.y = q.y - 15;
      if (t.y > 12) el("text", { x: t.x, y: t.y, "text-anchor": "end" }, t.t);
    });
    const o = r.optimo, ox = x(o.kmh), oy = y(o.l100);
    el("line", { x1: ox, x2: ox, y1: oy, y2: H - ab, stroke: "var(--rojo)", "stroke-width": 1.5 });
    el("circle", { cx: ox, cy: oy, r: 7, fill: "var(--rojo)", stroke: "var(--bg)", "stroke-width": 2 });
    el("text", { x: ox - 8, y: (oy + H - ab) / 2 + 4, "text-anchor": "end", style: "font-weight:800;fill:var(--ink);font-size:15px" }, `Óptima: ${o.kmh} km/h`);
    const guia = el("line", { y1: ar, y2: H - ab, stroke: "var(--sub)", "stroke-dasharray": "3 3", visibility: "hidden" });
    escala = { x, v0, v1, iz, de, W, guia };
  }
  svg.addEventListener("pointermove", ev => {
    if (!escala) return;
    const { x, v0, v1, iz, de, W, guia } = escala;
    const v = Math.round(v0 + (ev.clientX - svg.getBoundingClientRect().left - iz) / (W - iz - de) * (v1 - v0));
    const p = ultimo.curva.find(q => q.kmh === v), g = $("globo");
    g.hidden = !p;
    if (!p) return guia.setAttribute("visibility", "hidden");
    guia.setAttribute("x1", x(v)); guia.setAttribute("x2", x(v)); guia.setAttribute("visibility", "visible");
    g.textContent = `${v} km/h en ${p.marcha}.ª: ${num(p.l100, 1)} l, ${eur(p.euros)}, ${tiempo(p.horas)}`;
    g.style.left = Math.max(0, Math.min(W - g.offsetWidth, x(v) - g.offsetWidth / 2)) + "px";
  });
  svg.addEventListener("pointerleave", () => { $("globo").hidden = true; escala?.guia.setAttribute("visibility", "hidden"); });
  new ResizeObserver(dibujar).observe(svg);

  $("datos").addEventListener("submit", e => e.preventDefault());
  $("datos").addEventListener("input", e => {
    if (e.target.id.endsWith("-txt")) return;   // es el texto de búsqueda, no un dato
    if (e.target.id === "origen" || e.target.id === "destino") {
      puntos[e.target.id] = null;
      $("estado-ruta").textContent = "";
      return olvidarRuta();
    }
    if (SELECTORES.includes(e.target.id)) return elegir(e.target.id);
    if (e.target.id === "combustible") cambiarPrecio();
    calcular();
  });
  // El precio solo se cambia solo si sigue siendo uno de los iniciales.
  function cambiarPrecio() {
    if (Object.values(PRECIOS).includes(+$("precio").value)) $("precio").value = PRECIOS[$("combustible").value];
  }

  // Campo con búsqueda sobre un <select> oculto, que sigue guardando el valor.
  const llano = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  function crearCombo(id) {
    const sel = $(id), txt = $(id + "-txt"), lista = $(id + "-lista");
    let activa = -1;
    const abierta = () => !lista.hidden;
    const elegida = () => sel.selectedOptions[0]?.text ?? "";

    function sincronizar() {
      txt.disabled = sel.disabled;
      if (!abierta()) txt.value = elegida();
    }
    function cerrar() {
      lista.hidden = true;
      txt.setAttribute("aria-expanded", "false");
      txt.removeAttribute("aria-activedescendant");
      sincronizar();
    }
    function marcar(i) {
      const li = lista.querySelectorAll("[role=option]");
      li[activa]?.setAttribute("aria-selected", "false");
      activa = li.length ? (i + li.length) % li.length : -1;
      if (activa < 0) return txt.removeAttribute("aria-activedescendant");
      li[activa].setAttribute("aria-selected", "true");
      txt.setAttribute("aria-activedescendant", li[activa].id);
      // Desplaza solo la lista, no la página.
      const { offsetTop: t, offsetHeight: h } = li[activa];
      if (t < lista.scrollTop) lista.scrollTop = t;
      else if (t + h > lista.scrollTop + lista.clientHeight) lista.scrollTop = t + h - lista.clientHeight;
    }
    function abrir(filtro) {
      const palabras = llano(filtro).split(/\s+/).filter(Boolean), todas = [...sel.options];
      const manual = todas.filter(o => o.value === "");
      const ops = todas.filter(o => o.value !== "" && palabras.every(p => llano(o.text).includes(p)));
      // Primero las que empiezan por lo escrito; el resto conserva su orden.
      if (palabras.length) ops.sort((a, b) => llano(b.text).startsWith(palabras[0]) - llano(a.text).startsWith(palabras[0]));
      lista.replaceChildren(...[...ops, ...manual].map(o => {
        const li = document.createElement("li");
        li.id = `${id}-op-${o.index}`;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", "false");
        li.dataset.valor = o.value;
        li.textContent = o.text;
        return li;
      }));
      if (!ops.length) {
        const li = document.createElement("li");
        li.className = "vacia";
        li.setAttribute("role", "presentation");
        li.textContent = "Sin resultados";
        lista.prepend(li);
      }
      lista.hidden = false;
      lista.scrollTop = 0;
      txt.setAttribute("aria-expanded", "true");
      activa = -1;
      const actual = [...lista.querySelectorAll("[role=option]")].findIndex(li => li.dataset.valor === sel.value);
      marcar(palabras.length ? 0 : Math.max(0, actual));
    }
    function elegirOpcion(li) {
      const cambia = li.dataset.valor !== sel.value;
      sel.value = li.dataset.valor;
      cerrar();
      if (cambia) elegir(id);
    }
    txt.addEventListener("focus", () => { abrir(""); txt.select(); });
    txt.addEventListener("click", () => { if (!abierta()) { abrir(""); txt.select(); } });
    txt.addEventListener("input", () => abrir(txt.value));
    txt.addEventListener("blur", cerrar);
    txt.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (abierta()) marcar(activa + (e.key === "ArrowDown" ? 1 : -1)); else abrir("");
      } else if (e.key === "Enter") {
        e.preventDefault();
        const li = lista.querySelectorAll("[role=option]")[activa];
        if (abierta() && li) elegirOpcion(li);
      } else if (e.key === "Escape" && abierta()) { e.preventDefault(); cerrar(); txt.select(); }
    });
    lista.addEventListener("mousedown", e => e.preventDefault());   // no perder el foco al pulsar
    lista.addEventListener("click", e => { const li = e.target.closest("[role=option]"); if (li) elegirOpcion(li); });
    return { sincronizar };
  }
  const combos = ["marca", "modelo"].map(crearCombo);

  // Los datos del coche solo se piden si no está en la lista o si a su motor le falta alguno.
  const FICHA = ["combustible", "cc", "cv", "marchas", "carroceria"];
  function pedir(ids) {
    for (const id of FICHA) $(id).closest("label").hidden = !ids.includes(id);
    $("ficha").hidden = !ids.length;
  }

  function opciones(id, textos) {
    $(id).replaceChildren(...textos.map((t, i) => new Option(t, i)));
    $(id).disabled = !textos.length;
  }
  const generaciones = () => marcaDatos[$("modelo").value]?.[1] ?? [];
  const motores = () => generaciones()[$("generacion").value]?.[1] ?? [];
  const nombreMotor = m => m[0] + (m[3] ? ` · ${m[3]} CV` : "") + (m[1] === "d" ? " · diésel" : "") + (m[7] ? " · híbrido" : "");

  function cargarMarca() {
    marcaDatos = marcas.find(m => m[0] === $("marca").value)?.[1] ?? [];
    opciones("modelo", marcaDatos.map(m => m[0]));
  }

  function elegir(id) {
    if (id === "marca") cargarMarca();
    if (id === "marca" || id === "modelo") opciones("generacion", generaciones().map(g => g[0]));
    if (id !== "motor") opciones("motor", motores().map(nombreMotor));
    aplicarMotor();
  }

  // previo: valores guardados de la visita anterior para ese mismo motor
  function aplicarMotor(previo) {
    const m = motores()[$("motor").value];
    elegido = m && m[5] && m[6] ? { masa: m[5] + 75, cda: m[6] } : null;
    if (!m) {
      if (!$("marca").value) $("aviso").textContent = "Cilindrada y potencia están en la ficha técnica (kW × 1,36 = CV).";
      pedir(FICHA);
      return calcular();
    }
    const falta = [!m[2] && "cc", !m[3] && "cv", m[4] === null && "marchas", !elegido && "carroceria"].filter(Boolean);
    $("combustible").value = m[1] === "d" ? "diesel" : "gasolina";
    if (!previo) cambiarPrecio();
    $("cc").value = m[2] ?? previo?.cc ?? "";
    $("cv").value = m[3] ?? previo?.cv ?? "";
    $("marchas").value = m[4] ?? previo?.marchas ?? 6;
    $("carroceria").value = previo?.carroceria ?? "compacto";
    if (!$("carroceria").value) $("carroceria").value = "compacto";
    if (!previo) $("rpm120").value = $("real120").value = "";   // eran de otro coche
    pedir(falta);
    $("aviso").textContent = [
      falta.length && "De este motor no constan todos los datos. Completa estos:",
      elegido && m[8] && "El peso o el tamaño están estimados a partir de otras generaciones.",
      m[7] && "Es híbrido, así que el resultado es menos preciso."
    ].filter(Boolean).reverse().join(" ");
    calcular();
  }

  // Recupera la selección por nombre: las posiciones cambian si se regeneran los datos.
  function poner(id, texto) {
    const o = [...$(id).options].find(x => x.text === texto);
    if (o) $(id).value = o.value;
    return !!o;
  }
  async function iniciar() {
    const g = guardado.combustible ? guardado : { marca: "Volkswagen", modelo: "Golf" };
    try {
      const r = await fetch("datos/coches.json");
      if (!r.ok) throw new Error(r.status);
      marcas = await r.json();
      for (const [nombre] of marcas) $("marca").add(new Option(nombre));
      $("marca").value = g.marca || "";
      if ($("marca").value === "" || !g.marca) { $("marca").value = ""; return elegir("marca"); }
      cargarMarca();
      const hallado = poner("modelo", g.modelo);
      opciones("generacion", generaciones().map(x => x[0]));
      const gen = hallado && poner("generacion", g.generacion);
      opciones("motor", motores().map(nombreMotor));
      if (!(gen && poner("motor", g.motor))) return aplicarMotor();
      aplicarMotor(guardado);
    } catch {
      $("marca").disabled = true;
      for (const id of SELECTORES.slice(1)) opciones(id, []);
      $("aviso").textContent = "No se ha podido cargar la lista de coches. Mete los datos a mano.";
      pedir(FICHA);
      calcular();
    }
  }
  iniciar();
}
