# Comparar dos imágenes

Esta función es experimental y está marcada con un vaso de laboratorio: puede cambiar o desaparecer en una versión futura.

Selecciona exactamente dos imágenes y haz clic en **Comparar** en la barra de selección para ver en qué se diferencian: una copia editada, una nueva exportación, dos fotos seguidas. La primera imagen que seleccionaste es **A** y la segunda **B**; **Intercambiar A y B** (<kbd>S</kbd>) les da la vuelta.

Meguri busca dónde está B dentro de A, para que una copia recortada o desplazada quede alineada en lugar de aparecer como cambiada por todas partes. Se guía por los contornos de las imágenes, así que una copia más clara, más oscura o con otro tema también se alinea, y por puntos característicos que encuentra en las dos, así que un desplazamiento grande también. Una copia de otro tamaño (una miniatura, un recorte ampliado, hasta cuatro veces en cualquier sentido) se dibuja al tamaño que la alinea, y la esquina inferior derecha muestra la escala; no puede estar girada. La esquina inferior derecha muestra el desplazamiento encontrado y, en porcentaje, cuánto coinciden las dos. La coincidencia compara solo los contornos, no los colores: indica cuánto encajan las formas, no si los píxeles son iguales. Una coincidencia baja se señala, y la vista se abre con **Alinear** desactivado y las dos imágenes colocadas en la esquina superior izquierda: puede que no sean la misma imagen, o que una esté girada, algo que la búsqueda no contempla. **Alinear** activa o desactiva el desplazamiento en cualquier caso.

Las vistas comparan las dos imágenes donde se solapan. Lo que queda fuera del solapamiento, en cualquiera de ellas, se muestra atenuado.

Cuatro formas de ver la pareja (<kbd>1</kbd>–<kbd>4</kbd>):

- **Deslizador**: A a la izquierda del tirador, B a la derecha. Arrastra el tirador para mover la división.
- **Diferencia**: los píxeles iguales se vuelven negros, así que solo se ven los cambios.
- **Superposición**: B sobre A, con la opacidad que fija el deslizador de la barra de herramientas.
- **Parpadeo**: A y B se alternan. Con el movimiento reducido activado, pulsa <kbd>Space</kbd> para cambiar.

Desplaza la rueda para ampliar y arrastra para moverte; las dos imágenes se mueven juntas. <kbd>0</kbd> o un doble clic vuelve a ajustar la pareja a la ventana, y <kbd>Esc</kbd> cierra la vista. El botón junto al de cerrar reduce la vista a un panel centrado y la vuelve a ampliar, como en Descubrir. Los vídeos no se pueden comparar.
