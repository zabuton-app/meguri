# Explorar las bibliotecas de otro PC

Meguri puede abrir los espacios de trabajo compartidos de otro PC que ejecute Meguri, para que explores, busques y reproduzcas su biblioteca desde este. Todo es de solo lectura: se muestran las valoraciones, pero no se puede editar nada, y los archivos se pueden descargar. Está **desactivado por defecto**.

## Quién ve qué {#other-pcs-overview}

Intervienen tres clases de dispositivo: este PC, los otros PC a los que está conectado y los teléfonos y tabletas vinculados con cada PC. **Ajustes → Acceso remoto** tiene una parte para cada sentido. En **Compartir este PC**, **Espacios de trabajo compartidos** decide lo que puede ver cada dispositivo vinculado con este PC, sean teléfonos o PC. En **Ver otros PC**, **Conectar con otros PC** permite que este PC abra las bibliotecas de los PC que ha añadido.

![Un diagrama: studio-pc comparte Videos y Pictures con un portátil mediante un código de vinculación, en solo lectura y en un solo sentido; un teléfono vinculado con studio-pc los ve por el acceso remoto, y una tableta vinculada con el portátil los ve a través de él, todo en la red de casa o en Tailscale](../../docs/assets/other-pcs-overview.png)

Supongamos que studio-pc tiene la biblioteca y comparte dos espacios de trabajo, Videos y Pictures, y que un portátil, laptop, ha añadido studio-pc:

```text
studio-pc (tiene la biblioteca, comparte Videos y Pictures)
├── un teléfono vinculado con studio-pc
│     ve Videos y Pictures
└── laptop (añadió studio-pc con Añadir un PC)
      ve Videos y Pictures, y las colecciones y Ver más tarde que tienen archivos de ellos
      └── un teléfono vinculado con laptop
            ve la biblioteca propia de laptop, y lo que laptop le pasa de studio-pc
```

- Todo lo que se ve desde otro PC, o a través de él, es de solo lectura. Nada cambia en studio-pc, y reproducir un archivo no se añade al historial de reproducción de ninguno de los dos.
- Va en un solo sentido. Añadir studio-pc en el portátil no deja que studio-pc vea la biblioteca del portátil; para eso, vincúlalos también en el otro sentido.
- Para los PC, llega un solo paso. Otro PC que añada el portátil ve la biblioteca del portátil, no la de studio-pc. Solo los teléfonos y las tabletas ven más allá de su PC, y solo hasta donde lo permite el ajuste de compartir de ese PC (consulta [Los teléfonos y otros PC](#other-pcs-phones)).

## Conectar dos PC

### En el PC que tiene la biblioteca

1.  Abre **Ajustes → Acceso remoto** y, en **Compartir este PC**, activa el acceso remoto; luego, en **Espacios de trabajo compartidos**, marca los que puede ver el otro PC (consulta [Acceso remoto desde el teléfono](./remote)). Puede que Windows te pregunte si quieres dejar pasar a Meguri por el cortafuegos.
2.  En la misma pestaña, en **Vincular otro Meguri**, elige **Mostrar código de vinculación** y copia el código con **Copiar**. El código funciona una sola vez y caduca a los cinco minutos. **Código nuevo** crea otro.

![Ajustes → Acceso remoto en el PC que tiene la biblioteca, con un código de vinculación en Vincular otro Meguri](../../docs/assets/other-pcs-pair.png)

### En el PC desde el que exploras

1.  Abre **Ajustes → Acceso remoto** y, en **Ver otros PC**, activa **Conectar con otros PC**.
2.  Elige **Añadir un PC** y pega el código en **Código de vinculación**. El cuadro muestra el nombre del otro PC y cuántos minutos le quedan al código.
3.  En **Nombre de este PC**, escribe el nombre con el que el otro PC mostrará este en **Dispositivos vinculados** y elige **Añadir**.

![El diálogo Añadir un PC con un código pegado: muestra el nombre del otro PC, sus direcciones y el tiempo que queda](../../docs/assets/other-pcs-add.png)

El PC desde el que exploras no necesita activar su propio acceso remoto, salvo que sus teléfonos también deban ver el otro PC.

## Qué supone para tu biblioteca compartir con otro PC {#other-pcs-sharing}

Un PC al que le das un código ve los mismos espacios de trabajo que tus teléfonos: los marcados en **Espacios de trabajo compartidos**, o todos si **Compartir todos los espacios de trabajo** está activado. No hay una lista aparte para cada dispositivo. De sus archivos ve lo mismo que un teléfono (consulta [Acceso remoto desde el teléfono](./remote)) y, si compartes dos o más, una vista **Todo en** que los reúne.

También ve tu **Ver más tarde** y cada una de tus colecciones que tenga archivos de un espacio de trabajo compartido. Solo muestran esos archivos, y su recuento es el de esos archivos. Una colección sin ningún archivo en un espacio de trabajo compartido no aparece; **Ver más tarde** aparece aunque esté vacío.

Los teléfonos y tabletas vinculados con ese PC también ven tus espacios de trabajo compartidos, a través de él, dentro de lo que permite el ajuste de compartir de ese PC (consulta [Los teléfonos y otros PC](#other-pcs-phones)). No se vinculan con tu PC, así que no aparecen en tus **Dispositivos vinculados**. Tenlo en cuenta al compartir.

Para dejar de compartir un espacio de trabajo, desmárcalo: el otro PC indica entonces, en lugar de ese espacio de trabajo, que ya no se comparte. **Revocar** el PC en **Dispositivos vinculados** le retira el acceso, y desactivar el acceso remoto lo detiene todo al instante.

## La barra lateral

Cada PC vinculado tiene un grupo en la barra lateral, después de tus propios espacios de trabajo: una pastilla con las iniciales del PC y un punto de estado, y después las entradas del PC. Haz clic en la pastilla para plegar o desplegar el grupo; al desplegar el grupo de un PC sin conexión, se vuelve a comprobar al instante. La cabecera nombra el PC antes del espacio de trabajo y lo marca como **Solo lectura**, y el campo de búsqueda indica en qué PC busca.

![El espacio de trabajo Videos de otro PC abierto en Meguri: su grupo en la barra lateral con Todo en, Ver más tarde y una colección encima de un separador y sus dos espacios de trabajo debajo, y su nombre en la cabecera, marcado como de solo lectura](../../docs/assets/other-pcs-browse.png)

### Colecciones y Ver más tarde de otro PC {#other-pcs-collections}

Las entradas de un PC siguen el mismo orden que las tuyas:

1.  **Todo en**, con el nombre del PC, que busca en sus espacios de trabajo compartidos a la vez. Aparece cuando el PC comparte dos o más.
2.  **Ver más tarde**.
3.  Cada colección del PC que tenga archivos de un espacio de trabajo compartido, en el orden fijado en ese PC. Pasa el puntero por encima de una para ver su recuento.
4.  Un separador.
5.  Los espacios de trabajo que comparte el PC.

**Ver más tarde** y las colecciones solo muestran los archivos de los espacios de trabajo compartidos del PC. Con **Orden manual**, una colección sigue el orden fijado en ese PC. Como los espacios de trabajo, son de solo lectura.

## Reproducir y descargar {#other-pcs-playing}

Los archivos de otro PC se reproducen en el reproductor de siempre; el otro PC los lee y los convierte como lo haría para sí mismo. **Descargar**, en los detalles de un archivo o en su menú contextual, guarda el archivo original en este PC.

Este PC recibe el archivo directamente del otro PC, así que la reproducción depende de la conexión entre los dos. Un teléfono que abre un archivo de otro PC pasa por su propio PC: el archivo va de ese PC al PC del teléfono y de ahí al teléfono. La velocidad depende de las dos conexiones, y los dos PC deben seguir encendidos.

## Los teléfonos y otros PC {#other-pcs-phones}

Un teléfono o una tableta vinculados con este PC también ven, en solo lectura, las bibliotecas de los otros PC a los que este PC está conectado. Este PC las retransmite, así que el teléfono no necesita vincularse con esos PC. Solo los teléfonos reciben esto: otro PC vinculado con este no.

En el teléfono, **Elige un espacio de trabajo** muestra primero las entradas propias de este PC y después una sección por cada PC, encabezada por su nombre y su estado, con sus entradas en el orden de la barra lateral y el recuento de cada colección.

![La lista Elige un espacio de trabajo del teléfono: Ver más tarde y Music de este PC, y después studio-pc, En línea, con Todo, Ver más tarde, una colección y dos espacios de trabajo](../../docs/assets/other-pcs-phone.png)

En una tableta, la barra lateral muestra cada PC como un grupo después de los mosaicos de este PC, como en el escritorio: una pastilla con sus iniciales y su punto de estado, que pliega el grupo. La tableta recuerda qué grupos están plegados; los del escritorio no cambian.

![Una tableta con Videos de studio-pc abierto desde el grupo de studio-pc en la barra lateral](../../docs/assets/other-pcs-tablet.png)

### Elegir qué ven los teléfonos {#other-pcs-phone-share}

En **Compartir este PC → Espacios de trabajo compartidos**:

- Con **Compartir todos los espacios de trabajo** activado, los teléfonos ven los espacios de trabajo de todos los PC conectados, con el **Todo**, **Ver más tarde** y las colecciones de cada PC.
- Si no, la lista muestra también los espacios de trabajo de cada PC conectado bajo un encabezado con su nombre, y los teléfonos solo ven los que marques. El **Todo**, **Ver más tarde** y las colecciones de un PC aparecen solo cuando están marcados todos sus espacios de trabajo, porque abarcan todos ellos.

La lista muestra un PC solo mientras **Conectar con otros PC** está activado y ese PC comparte al menos un espacio de trabajo con este. Un teléfono nunca ve más de lo que el otro PC comparte con este. Mientras **Conectar con otros PC** está desactivado, no se retransmite nada y los teléfonos solo ven los espacios de trabajo de este PC. Quitar un PC también lo quita de la selección.

### Cuando no se puede conectar con un PC

El teléfono sigue mostrando un PC con el que no se puede conectar, con su estado, por ejemplo **Sin conexión**. Al abrir una de sus entradas aparece un mensaje breve con el nombre y el estado del PC, y **Reintentar**. Meguri sigue intentándolo con el otro PC desde este; los [estados](#other-pcs-statuses) explican qué hacer. Si el teléfono no puede conectar con este PC, lo indica en su lugar.

## Quitar un PC

Haz clic derecho en la pastilla y elige **Quitar este PC**, o elige **Quitar** en **Ajustes → Acceso remoto**. Esto solo quita el PC de este Meguri. **No** quita este PC de los **Dispositivos vinculados** del otro; revócalo también allí. **Cambiar nombre**, junto a **Quitar**, cambia el nombre con el que este PC muestra el otro.

## Solución de problemas {#other-pcs-troubleshooting}

### Estados {#other-pcs-statuses}

El punto de la pastilla muestra el estado del PC. **Ajustes → Acceso remoto** muestra el mismo estado con palabras en **PC vinculados**, y el teléfono lo muestra junto al nombre del PC. Mientras **Conectar con otros PC** está desactivado, la lista dice **Sin conectar**, con la última vez que el PC se conectó.

| Punto                     | Estado                                                      | Qué hacer                                                                                                                                                                                                                                                                                                                               |
| ------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verde                     | En línea                                                    | Nada.                                                                                                                                                                                                                                                                                                                                   |
| Anillo del color de aviso | Sin conexión                                                | Comprueba que el otro PC está encendido con Meguri en marcha y que los dos PC están en la misma red o en Tailscale. Meguri lo reintenta cada 30 segundos y abre el espacio de trabajo por sí solo en cuanto responde. **Reintentar** en la pantalla, o **Comprobar de nuevo** en **Ajustes → Acceso remoto**, lo comprueba al instante. |
| Rojo                      | Se ha retirado el acceso, o la identidad del PC ha cambiado | Muestra un código nuevo en el otro PC y elige **Vincular de nuevo**. El acceso se retira cuando el PC se revoca en **Dispositivos vinculados** allí; la identidad cambia tras reinstalar Meguri allí.                                                                                                                                   |
| Color de acento del tema  | Hace falta actualizar                                       | Actualiza Meguri en el PC que nombra la pantalla. Si es este PC, **Buscar actualizaciones** abre los ajustes de actualización.                                                                                                                                                                                                          |
| Gris                      | Comprobando                                                 | Espera un momento.                                                                                                                                                                                                                                                                                                                      |

Solo un PC sin conexión se reintenta por sí solo; los demás estados esperan a que actúes.

![La pantalla que sustituye a la biblioteca mientras no se puede contactar con el otro PC, con Reintentar y Vincular de nuevo](../../docs/assets/other-pcs-offline.png)

Si el otro PC deja de compartir el espacio de trabajo que tienes abierto, Meguri lo indica en lugar de la biblioteca y ofrece los espacios de trabajo que ese PC sigue compartiendo.

Un espacio de trabajo o una colección que el otro PC empieza a compartir aparece la próxima vez que este PC lo comprueba: al iniciar Meguri, tras **Comprobar de nuevo** o **Reintentar**, o tras desactivar y volver a activar **Conectar con otros PC**.

### Dale al anfitrión una dirección fija en la red doméstica {#other-pcs-fixed-address}

Al vincular, se recuerdan las direcciones que tenía el otro PC la última vez que respondió. Un PC que llega al anfitrión solo por la red doméstica deja de conectarse cuando esa dirección cambia, por ejemplo porque el anfitrión pasó a otra red; la pantalla de «sin conexión» también lo avisa. Dale al anfitrión una dirección fija: una reserva DHCP en el router o una dirección IP estática en el anfitrión. Si la dirección ya cambió, muestra un código nuevo en el anfitrión y elige **Vincular de nuevo**.

### Tailscale

Con los dos PC en Tailscale, se conectan desde cualquier sitio, y la dirección de Tailscale no cambia, así que no hace falta nada más. El código de vinculación lleva las direcciones del anfitrión, incluida la de Tailscale. **Usar el certificado HTTPS de Tailscale** (consulta [Sin aviso de certificado a través de Tailscale](./remote#remote-tailscale)) es solo para los teléfonos: un PC comprueba el otro PC por el certificado que creó Meguri, que recuerda al vincular, así que nunca avisa.

### Cortafuegos

El PC que tiene la biblioteca debe dejar que Meguri acepte conexiones. Windows pregunta una vez. Los cortafuegos de Linux pueden descartar en silencio las conexiones de la red doméstica, así que permite el puerto (47823, salvo que lo cambies en **Avanzado → Puerto** de **Acceso remoto**). Si **Añadir un PC** dice que no se pudo conectar, comprueba esto y que el acceso remoto está activado allí.

### Versiones

Los dos PC deben ejecutar versiones de Meguri que se entiendan. La vinculación funciona entre versiones distintas, pero si las versiones no encajan, el PC recibe el punto del color de acento e indica qué PC actualizar (consulta [Estados](#other-pcs-statuses)). Actualiza Meguri en el PC que nombra el mensaje, o en los dos.
