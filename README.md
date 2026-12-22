# Velocidad óptima

Web estática que calcula la velocidad y la marcha con mejor relación entre gasto de combustible y tiempo.

- `model.js`: modelo de consumo. `app.js`: interfaz.
- Pruebas: `node --test`.
- Publicación: Settings → Pages → rama `main`, carpeta `/ (root)`.
- `datos/`: lista de coches, bajo licencia ODbL (ver `datos/LEEME.md`). Se regeneran con `python3 -I scripts/datos.py all.json datos`.
- `ruta.js`: rutas con OpenStreetMap (Nominatim y Valhalla de FOSSGIS). Son servidores gratuitos para poco uso: 1 petición por segundo entre todos los visitantes. Si la web crece, hay que cambiar las dos direcciones del principio del archivo por un servicio propio o de pago.
- `vendor/leaflet/`: Leaflet 1.9.4 (BSD-2), para el mapa.
