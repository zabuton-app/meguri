# Acceso remoto desde el teléfono

El acceso remoto permite que tu teléfono explore, busque y reproduzca tu biblioteca a través de tu red doméstica o de Tailscale. Está **desactivado por defecto**. Para explorar una biblioteca desde otro PC que ejecute Meguri, consulta [Explorar las bibliotecas de otro PC](./other-pcs).

1.  Abre **Ajustes → Acceso remoto** y actívalo. Puede que Windows te pregunte si quieres dejar pasar a Meguri por el cortafuegos.
2.  En **Espacios de trabajo compartidos**, marca los espacios de trabajo que puede ver el teléfono, o activa **Compartir todos los espacios de trabajo**. No se comparte nada hasta que lo hagas.
3.  En **Conectar un teléfono**, deja **Vincular un teléfono nuevo**, elige la dirección por la que se conecta el teléfono (**Tailscale** también funciona fuera de casa; **Red doméstica**, solo en la misma Wi-Fi), elige **Mostrar código QR** y escanéalo con el teléfono. El código vale durante cinco minutos y funciona una sola vez.
4.  El teléfono avisa del certificado, porque lo ha creado el propio Meguri. Si muestra una huella, comprueba que coincide con la de los ajustes y continúa.

Un teléfono vinculado ve todo sobre los archivos de los espacios de trabajo compartidos, incluidas las notas, el historial de reproducción, las etiquetas, las valoraciones y la ubicación de las fotos, pero ninguna ruta de archivo y nada de otros espacios de trabajo. Con **Compartir todos los espacios de trabajo** activado, se comparten todos los espacios de trabajo, incluidos los que añadas más adelante, y un teléfono con dos o más espacios de trabajo compartidos también tiene una vista **Todo** que busca en todos a la vez. Es de solo lectura, y reproducir algo desde el teléfono no se suma a tu historial de reproducción. Meguri solo escucha en direcciones privadas y de Tailscale de interfaces de red reales, sin contar las virtuales como las de Docker, en el puerto 47823 salvo que lo cambies en **Avanzado → Puerto**. **Avanzado** también muestra las direcciones en las que escucha.

El teléfono también puede abrir tus colecciones y **Ver más tarde**. Solo muestran los archivos que están en espacios de trabajo compartidos, en el orden que les diste, y el recuento es el de esos archivos.

Un teléfono se vincula a través de una dirección y solo funciona a través de esa dirección; para usar otra, vuelve a vincularlo. **Abrir en un teléfono vinculado**, junto a **Vincular un teléfono nuevo**, muestra un código QR de la dirección que elijas, para que un teléfono vinculado pueda volver a abrir Meguri sin escribirla. **Dispositivos vinculados** muestra cada teléfono con la dirección por la que se vinculó y cuándo se conectó por última vez. **Revocar** lo desconecta al instante, y desactivar el acceso remoto lo detiene todo al instante. El teléfono tiene su propio reproductor: al buscar un punto muestra un fotograma de vista previa, las escenas aparecen bajo el nombre del archivo y se puede poner a pantalla completa. Permite saltar a cualquier punto de cualquier vídeo en cuanto se conoce su duración, incluidos los contenedores que Meguri convierte sobre la marcha (mkv, avi, wmv, flv, ts). Un botón de descarga guarda el archivo original. Desliza a la izquierda o a la derecha sobre un archivo para abrir el siguiente o el anterior de la lista, o pulsa las flechas izquierda y derecha en una tableta.

## Sin aviso de certificado a través de Tailscale {#remote-tailscale}

Si tu teléfono llega a tu ordenador a través de Tailscale, Meguri puede usar el propio certificado de Tailscale, en el que el teléfono ya confía, así que no hay aviso y el navegador deja de marcar la página como «no segura». Está **desactivado por defecto**, porque al activarlo se publican los nombres de tu ordenador y de tu tailnet en registros públicos de certificados.

1.  Activa los certificados HTTPS para tu tailnet en la consola de administración de Tailscale, como se explica en [Enabling HTTPS](https://tailscale.com/kb/1153/enabling-https).
2.  Activa el acceso remoto y luego activa **Usar el certificado HTTPS de Tailscale** en **Ajustes → Acceso remoto → Avanzado**. La línea bajo el interruptor muestra el nombre en uso y hasta cuándo es válido el certificado, o por qué no se está usando. **Volver a comprobar** lo intenta de nuevo cuando hayas corregido algo.
3.  Vuelve a vincular el teléfono a través del nombre. Entonces **Conectar un teléfono** ofrece una dirección como `my-pc.my-tailnet.ts.net` en lugar de la dirección IP de Tailscale.

En Linux, Tailscale solo deja que root o su operador obtengan un certificado. Si Ajustes dice que Tailscale no lo permite, ejecuta tú mismo esto una vez en una terminal (Meguri nunca lo ejecuta por ti): `sudo tailscale set --operator=$USER`. En macOS y Windows debería funcionar para el usuario que ejecuta la app de Tailscale, pero no se ha comprobado; si falla, la línea de estado dice por qué.

Tus vinculaciones existentes siguen funcionando. Un teléfono vinculado a través de la dirección IP de Tailscale sigue viendo el aviso, porque para el navegador el nombre es otro sitio; vincúlalo una vez más a través del nombre para que desaparezca. Las direcciones de tu red doméstica mantienen el certificado que creó Meguri, así que siguen avisando una vez. Meguri renueva el certificado de Tailscale por su cuenta, y un fallo nunca detiene el acceso remoto: vuelve a usar su propio certificado.

## Instalar la app en el teléfono {#remote-install}

En Android, Chrome puede añadir la app del teléfono a tu pantalla de inicio. Ábrela a través del nombre de Tailscale de arriba y elige **Instalar aplicación** (o **Añadir a pantalla de inicio**) en el menú de Chrome. Se abre como una app, con el logotipo que elegiste en tu ordenador y sin barra de direcciones. Si la abres por una dirección IP, puede que Chrome solo añada un acceso directo. La app instalada siempre va a la dirección desde la que se instaló.
