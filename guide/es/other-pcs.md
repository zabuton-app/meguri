# Explorar las bibliotecas de otro PC

Meguri puede abrir los espacios de trabajo compartidos de otro PC que ejecute Meguri, para que explores, busques y reproduzcas su biblioteca desde este. Todo es de solo lectura: se muestran las valoraciones, pero no se puede editar nada, y los archivos se pueden descargar. Está **desactivado por defecto**.

## En el PC que tiene la biblioteca

1.  Abre **Ajustes → Acceso remoto** y actívalo; luego, en **Espacios de trabajo compartidos**, marca los que puede ver el otro PC (consulta [Acceso remoto desde el teléfono](./remote)). Puede que Windows te pregunte si quieres dejar pasar a Meguri por el cortafuegos.
2.  En la misma pestaña, en **Vincular otro Meguri**, elige **Mostrar código de vinculación** y copia el código con **Copiar**. El código funciona una sola vez y caduca a los cinco minutos. **Código nuevo** crea otro.

![Ajustes → Acceso remoto en el PC que tiene la biblioteca, con un código de vinculación en Vincular otro Meguri](../../docs/assets/other-pcs-pair.png)

Los teléfonos vinculados con este PC pueden ver las bibliotecas de los PC a los que este está conectado, así que un PC que comparte espacios de trabajo con este también es visible para esos teléfonos, dentro de lo que este PC les comparte (consulta [Acceso remoto desde el teléfono](./remote)). Tenlo en cuenta al compartir.

## En el PC desde el que exploras

1.  Abre **Ajustes → Acceso remoto** y activa **Conectar con otros PC**.
2.  Elige **Añadir un PC** y pega el código en **Código de vinculación**. El cuadro muestra el nombre del otro PC y cuántos minutos le quedan al código.
3.  En **Nombre de este PC**, escribe el nombre con el que el otro PC mostrará este en **Dispositivos vinculados** y elige **Añadir**.

![El diálogo Añadir un PC con un código pegado: muestra el nombre del otro PC, sus direcciones y el tiempo que queda](../../docs/assets/other-pcs-add.png)

## Dale al anfitrión una dirección fija en la red doméstica {#other-pcs-fixed-address}

Al vincular, se recuerdan las direcciones que tenía el otro PC en ese momento. Un PC que llega al anfitrión solo por la red doméstica deja de conectarse cuando esa dirección cambia. Dale al anfitrión una dirección fija: una reserva DHCP en el router o una dirección IP estática en el anfitrión. Con Tailscale la dirección no cambia, así que no hace falta nada. Si la dirección ya cambió, muestra un código nuevo en el anfitrión y elige **Vincular de nuevo**.

## La barra lateral

Cada PC vinculado tiene un grupo en la barra lateral, después de tus propios espacios de trabajo: una pastilla con las iniciales del PC y un punto de estado, y un mosaico por cada espacio de trabajo que comparte. Si comparte dos o más, el grupo también tiene un mosaico **Todo en** con el nombre del PC, que los busca todos a la vez. Haz clic en la pastilla para plegar o desplegar el grupo.

Antes de los espacios de trabajo, después del mosaico **Todo en**, vienen un mosaico **Ver más tarde** y uno por cada colección del PC que tenga archivos de un espacio de trabajo compartido, con un separador debajo, en el mismo orden que tus propias entradas. Solo muestran esos archivos; **Orden manual** sigue el orden fijado en ese PC. Como los espacios de trabajo, son de solo lectura.

![El espacio de trabajo Videos de otro PC abierto en Meguri: su grupo en la barra lateral y su nombre en la cabecera, marcado como de solo lectura](../../docs/assets/other-pcs-browse.png)

| Punto                     | Estado                                                      | Qué hacer                                                                                                                                                                                                                                                      |
| ------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verde                     | En línea                                                    | Nada.                                                                                                                                                                                                                                                          |
| Anillo del color de aviso | Sin conexión                                                | Comprueba que el otro PC está encendido con Meguri en marcha y que los dos PC están en la misma red o en Tailscale. Meguri lo reintenta cada 30 segundos y abre el espacio de trabajo por sí solo en cuanto responde. **Reintentar** lo comprueba al instante. |
| Rojo                      | Se ha retirado el acceso, o la identidad del PC ha cambiado | Muestra un código nuevo en el otro PC y elige **Vincular de nuevo**. El acceso se retira cuando el PC se revoca en **Dispositivos vinculados** allí; la identidad cambia tras reinstalar Meguri allí.                                                          |
| Color de acento del tema  | Hace falta actualizar                                       | Actualiza Meguri en el PC que nombra la pantalla. Si es este PC, **Buscar actualizaciones** abre los ajustes de actualización.                                                                                                                                 |
| Gris                      | Comprobando                                                 | Espera un momento.                                                                                                                                                                                                                                             |

La pantalla de «sin conexión» también avisa de que la dirección del PC puede haber cambiado, por ejemplo porque pasó a otra red; **Vincular de nuevo** con un código nuevo lo arregla.

![La pantalla que sustituye a la biblioteca mientras no se puede contactar con el otro PC, con Reintentar y Vincular de nuevo](../../docs/assets/other-pcs-offline.png)

Si el otro PC deja de compartir el espacio de trabajo que tienes abierto, Meguri lo indica en lugar de la biblioteca y ofrece los espacios de trabajo que ese PC sigue compartiendo.

## Quitar un PC

Haz clic derecho en la pastilla y elige **Quitar este PC**, o elige **Quitar** en **Ajustes → Acceso remoto**. Esto solo quita el PC de este Meguri. **No** quita este PC de los **Dispositivos vinculados** del otro; revócalo también allí.

## Cortafuegos

El PC que tiene la biblioteca debe dejar que Meguri acepte conexiones. Windows pregunta una vez. Los cortafuegos de Linux pueden descartar en silencio las conexiones de la red doméstica, así que permite el puerto (47823, salvo que lo cambies en **Avanzado → Puerto** de **Acceso remoto**).
