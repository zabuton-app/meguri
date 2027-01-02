# La mascota

![La mascota zabuton en pixel art: la levantan y la sueltan, le dan un archivo de comer y trae uno de vuelta](../../docs/assets/pet.gif)

Un pequeño _zabuton_ (un cojín para sentarse en el suelo) en pixel art camina por la parte inferior de la ventana. Está ahí para hacerte compañía, y también sirve de atajo:

- **Suéltale un archivo encima** y se lo come: el archivo se añade a **Ver más tarde**.
- **Haz doble clic** en ella para abrir [Descubrir](./discovery).
- **Haz clic derecho** en ella para ver más: reproducir la lista actual, reproducir Ver más tarde, o **Tráeme algo**, para que te traiga un archivo que merece otro vistazo: uno que pusiste en cola, que dejaste a medias, que te gustó o que todavía no has reproducido.
- Puedes cogerla y soltarla en cualquier sitio; vuelve a caer al suelo.
- **Explica las funciones**: elige una desde el **?** de la barra lateral izquierda, o pulsa el **?** de la parte superior de [Descubrir](./discovery) o del [etiquetado automático](./auto-tag).

**Guardar** en su menú la oculta. Vuelve a mostrarla, o cambia su tamaño, en **Ajustes → General**.

## Elegir un personaje {#character}

El zabuton puede ceder su puesto a otro personaje, en **Ajustes → General → Personaje**. Meguri lee personajes en el formato de mascotas de [Codex](https://github.com/openai/codex) y solo incluye el zabuton.

Para añadir uno, pulsa **Abrir carpeta** y pon ahí la carpeta del personaje. Aparece en la lista cuando vuelves a Meguri. Los personajes instalados para Codex (en `~/.codex/pets/`, o en `pets` dentro de `CODEX_HOME`) también aparecen, sin copiarlos; Meguri solo lee esa carpeta.

Un personaje es una carpeta con dos archivos:

- `pet.json` — su nombre y su imagen:

  ```json
  {
    "displayName": "Robot",
    "spritesheetPath": "spritesheet.webp"
  }
  ```

- La imagen, un PNG o WebP con fondo transparente, de 20 MB como máximo. Mide 1536 píxeles de ancho y 1872 o 2288 de alto, en celdas de 192 × 208: ocho por fila y una fila por animación.

Si el personaje se elimina o su imagen no se puede usar, el zabuton ocupa su lugar hasta que vuelva. Usa solo imágenes que hayas creado o que tengas permiso para usar.
