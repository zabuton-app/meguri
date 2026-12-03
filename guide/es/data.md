# Dónde se guardan tus datos

Todo lo que crea Meguri se guarda en un solo sitio, separado de tus archivos multimedia (las ubicaciones son las de Linux; en Windows está en `%APPDATA%`, y en macOS en `~/Library/Application Support`):

- `~/.config/Meguri/library.sqlite`: tus espacios de trabajo registrados y tus ajustes, y los metadatos que comparten todos los espacios de trabajo.
- `~/.config/Meguri/roots/<id>/db.sqlite`: la base de datos de la biblioteca de un espacio de trabajo (etiquetas, valoraciones, historial, metadatos).
- `~/.config/Meguri/roots/<id>/thumbs/`: las miniaturas generadas.

**Privacidad:** Meguri funciona sin conexión, y tus archivos multimedia y los datos de tu biblioteca se quedan en tu dispositivo. No hay telemetría, ni analíticas, ni cuenta. La única petición a internet es la comprobación de actualizaciones, que pregunta a GitHub por la última versión; para desactivar las comprobaciones automáticas, abre **Ajustes → Aplicación → Actualizaciones** y desactiva **Comprobar automáticamente**. Tus archivos llegan a la ventana de la aplicación a través de un servidor local en tu propio equipo. Si activas el [acceso remoto](./remote), tus teléfonos vinculados también pueden acceder a los espacios de trabajo que compartes; no se envía nada al proyecto Meguri ni a nadie más.

::: info Nota
Las etiquetas, las valoraciones y el historial guardados en la base de datos pueden perderse cuando el formato interno de datos de Meguri cambia entre versiones. Tus archivos multimedia nunca corren peligro.
:::
