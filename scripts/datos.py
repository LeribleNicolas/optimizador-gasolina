"""Genera datos/ a partir de all.json de github.com/gor3a/vehicle-makes-models (ODbL).

Uso: python3 -I scripts/datos.py ruta/all.json datos
"""
import json, os, re, statistics, sys, unicodedata

DESDE = 1990
ESTIMADO_CD = 0.33

def slug(t):
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")

def sin_marca(nombre, marca):
    """«CITROEN C4» → «C4»"""
    p = nombre.split(" ")
    n = len(slug(marca).split("-")) if slug(p[0]) != slug(marca) else 1   # «MERCEDES BENZ», «Mercedes-Benz»
    return " ".join(p[n:]) if len(p) > n and slug(" ".join(p[:n])) == slug(marca) else nombre

def numero(patron, texto):
    m = re.search(patron, texto or "")
    return float(m.group(1).replace(",", "")) if m else None

def en(v, a, b):
    return v if v is not None and a <= v <= b else None

def leer(e):
    """Devuelve los datos útiles del motor, o None si no sirve para el cálculo."""
    s, etq = e.get("specs") or {}, e["label"] or ""
    f = (e["fuelType"] or s.get("ENGINE SPECS / Fuel") or "").lower()
    if re.search(r"gas\b(?!oline)|lpg|gnl|biomethane|ethanol|hydrogen", f) or f in ("electric", "", "unknown"):
        return None
    comb = "d" if "diesel" in f or re.search(r"\b(TDI|HDi|dCi|CDTI|CRDi|TDCi|JTD)\b", etq) else "g"
    hibrido = "hybrid" in f and "mild" not in f
    kw = numero(r"([\d.]+)\s*KW", (s.get("ENGINE SPECS / Power") or "").upper())
    cv = e["powerHp"]
    if not hibrido and kw and (not cv or abs(kw * 1.3596 / cv - 1) > 0.04):
        cv = kw * 1.3596
    if not cv:   # en estas gamas el número del nombre es la potencia: «TCe 90»
        cv = numero(r"\b(?:TCe|SCe|dCi|PureTech|BlueHDi)\s+(\d{2,3})\b", etq)
    cc = en(e["displacementCc"], 600, 8500)
    cv = en(cv, 40, 1000)
    caja = (e["transmission"] or s.get("TRANSMISSION SPECS / Gearbox") or "").lower()
    if re.search(r"cvt|variable|multitronic", caja + etq.lower()):
        marchas = 0
    else:
        # El nombre («6MT») acierta más que el campo de transmisión cuando se contradicen.
        marchas = en(numero(r"\b(\d{1,2})[MA]T\b", etq), 4, 10) or en(numero(r"\b(\d{1,2})\b", caja), 4, 10)
    if not cc:   # «1.5L TSI» → 1500
        litros = numero(r"\b(\d\.\d)\s*L\b", etq)
        cc = en(litros and litros * 1000, 600, 8500)
    if not cc and not cv:
        return None
    ancho = en(e["widthMm"], 1300, 2300)
    alto = en(e["heightMm"], 1000, 2900)
    return {
        "n": re.sub(r"\s+", " ", re.sub(r"\s*\(\d+\s*HP\)", "", etq)).strip(), "c": comb, "cc": cc and round(cc), "cv": cv and round(cv),
        "m": marchas if marchas is None else int(marchas), "h": hibrido,
        "kg": en(e["curbWeightKg"], 500, 3500),
        "cd": en(numero(r"([\d.]+)", s.get("DIMENSIONS / Aerodynamics (Cd)")), 0.18, 0.6),
        # El área frontal ronda el 84 % del rectángulo ancho × alto.
        "a": 0.84 * ancho * alto / 1e6 if ancho and alto else None,
    }

def mediana(ms, k):
    xs = [m[k] for m in ms if m[k]]
    return statistics.median(xs) if xs else None

def main(origen, destino):
    os.makedirs(destino, exist_ok=True)
    indice, total, usados, leidos = [], 0, 0, 0
    for grupo in json.load(open(origen, encoding="utf-8")):
        for marca in grupo["makes"]:
            modelos = []
            for mo in marca["models"]:
                gens = []
                todos = [m for g in mo["generations"] if (g["yearEnd"] or 9999) >= DESDE for m in map(leer, g["engines"]) if m]
                kg_mo, a_mo = mediana(todos, "kg"), mediana(todos, "a")
                for g in mo["generations"]:
                    if (g["yearEnd"] or 9999) < DESDE:
                        continue
                    leidos += len(g["engines"])
                    ms = [m for m in map(leer, g["engines"]) if m]
                    kg, cd, a = mediana(ms, "kg"), mediana(ms, "cd") or ESTIMADO_CD, mediana(ms, "a")
                    filas, vistos = [], set()
                    for m in ms:
                        masa, area = m["kg"] or kg or kg_mo, m["a"] or a or a_mo
                        clave = (m["n"], m["c"], m["cc"], m["cv"], m["m"])
                        if clave in vistos:
                            continue
                        vistos.add(clave)
                        # nombre, combustible, cc, CV, marchas (0 = variador), kg en vacío, Cd·A, híbrido, peso o tamaño estimados. null = sin dato
                        filas.append([m["n"], m["c"], m["cc"], m["cv"], m["m"], masa and round(masa), area and round((m["cd"] or cd) * area, 2), int(m["h"]), int(not (m["kg"] or kg) or not (m["a"] or a))])
                    if filas:
                        filas.sort(key=lambda f: (f[1] != "g", f[3] or 0, f[0]))
                        fin = g["yearEnd"]
                        nombre = sin_marca(re.sub(r"\s*\(\d{4}\)$", "", g["name"]), marca["name"])
                        gens.append([f"{nombre} ({g['yearStart'] or '?'}–{fin or ''})", filas, g["yearStart"] or 0])
                if gens:
                    gens.sort(key=lambda x: -x[2])
                    usados += sum(len(g[1]) for g in gens)
                    modelos.append([sin_marca(mo["name"], marca["name"]), [g[:2] for g in gens]])
            if modelos:
                modelos.sort(key=lambda x: x[0].lower())
                indice.append([marca["name"], modelos])
    indice.sort(key=lambda x: slug(x[0]))
    # Una marca por línea: [marca, [[modelo, [[generación, [motor, ...]], ...]], ...]]
    with open(f"{destino}/coches.json", "w", encoding="utf-8") as f:
        f.write("[\n" + ",\n".join(json.dumps(m, ensure_ascii=False, separators=(",", ":")) for m in indice) + "\n]\n")
    print(f"{len(indice)} marcas, {usados} motores de {leidos} desde {DESDE}")

main(*sys.argv[1:3])
