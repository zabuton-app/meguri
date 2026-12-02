# Vista de grafo

![La vista de grafo: elegir una etiqueta desde la búsqueda para resaltar sus archivos y luego girar el mismo grafo en 3D](../../docs/assets/graph.gif)

La quinta disposición de la cabecera dibuja tu biblioteca como una **red**: los archivos y las etiquetas son puntos, y una línea une cada archivo con cada una de sus etiquetas. Los archivos que comparten etiquetas se agrupan a su alrededor, así que es fácil ver los grupos y los casos sueltos. Sigue la misma búsqueda y los mismos filtros que la lista, y necesita etiquetas para tener algo que conectar. Se dibujan hasta 5000 archivos a la vez; acota la lista para ver el resto.

- **Pasa el cursor** sobre un punto para resaltar lo que está enlazado a él (un archivo también muestra su miniatura junto al puntero) y **arrástralo** para mover el grafo. Al hacer clic en un archivo se abre su vista de detalle; al hacer clic en una etiqueta se filtra la biblioteca por esa etiqueta.
- El **cuadro de búsqueda** sobre el grafo (<kbd>G</kbd>) encuentra un archivo o una etiqueta por su nombre: <kbd>Enter</kbd> resalta la coincidencia y <kbd>Shift</kbd>+<kbd>Enter</kbd> la abre. Haz clic en el fondo para quitar el resaltado. <kbd>F</kbd> ajusta todo el grafo a la pantalla.
- **2D / 3D** cambia entre un mapa plano y otro que puedes girar arrastrando el fondo.
- **Etiquetas automáticas** y **Nodos huérfanos** muestran u ocultan las etiquetas generadas automáticamente y los archivos sin enlaces. **Reorganizar** vuelve a distribuir el grafo desde cero.
- El botón de ajustes abre un panel para el aspecto y la física: da a los puntos un tamaño según su número de enlaces o según cuántas veces se reprodujo un archivo, elige cuándo aparecen las etiquetas de texto y ajusta las fuerzas que empujan y atraen el grafo.
- Cuando se muestran pocos archivos, sus puntos se convierten en sus **miniaturas**, para que los distingas de un vistazo; cada uno conserva un anillo del color de su tipo, como en la leyenda. **Miniaturas** en el panel de ajustes activa o desactiva esto, y **Límite de miniaturas** fija cuántos archivos se pueden mostrar antes de que el grafo vuelva a los puntos (150 por defecto); por encima del límite, el panel indica cuántos archivos se muestran. Las miniaturas solo se dibujan en 2D.
