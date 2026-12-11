# Barber Dilan

El formulario de citas usa una base de datos SQLite local. Para iniciar el sitio,
abre una terminal en esta carpeta y ejecuta:

```powershell
python server.py
```

Después visita <http://127.0.0.1:8000>. Se requiere Python 3; no hay paquetes
externos que instalar. El archivo `reservations.sqlite3` se crea automáticamente
junto a `server.py` y conserva las reservaciones al reiniciar el servidor.

Los horarios están disponibles cada 30 minutos, de 10:00 AM a 7:30 PM. Cada
combinación de fecha y horario solo se puede reservar una vez. Los horarios
ocupados y, para el día actual, los horarios que ya pasaron se deshabilitan en el
formulario. El servidor también rechaza horarios pasados y SQLite impide reservar
el mismo espacio dos veces. El archivo `schema.sql` contiene la definición de la
tabla.

En `/admin.html`, el panel muestra la próxima cita pendiente y detecta nuevas
reservaciones mientras está abierto (consulta cada 15 segundos). La tarjeta
«Nueva reservación» abre una ventana flotante con los avisos recientes, que se
pueden limpiar desde esa ventana.

Para mostrar fotos en la galería, agrega archivos `.jpg`, `.jpeg`, `.png`,
`.webp`, `.avif` o `.gif` directamente en la carpeta `gallery/`. Aparecerán al
abrir o recargar la página. Usa nombres que comiencen con `fade-` o `barba-`
para incluirlas también en esos filtros; las demás aparecen en «Todos». Si la
carpeta no contiene fotos, se conservan las tarjetas ilustradas actuales.
