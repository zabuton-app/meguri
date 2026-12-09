# Primeros pasos

Instala Meguri desde la [página de descarga](https://zabuton-app.github.io/meguri/)
y ábrelo. La primera vez la biblioteca está vacía, y una pantalla te invita a
añadir una carpeta.

## Debian y Ubuntu: instalar con APT {#apt}

En Debian, Ubuntu y sus derivadas (x86-64), también puedes instalar Meguri
desde su repositorio APT. Añade el repositorio una sola vez:

```bash
curl -fsSL https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton-archive-keyring.gpg \
  | sudo tee /usr/share/keyrings/zabuton-archive-keyring.gpg >/dev/null
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/zabuton-archive-keyring.gpg] https://github.com/zabuton-app/ packages/releases/download/index/" \
  | sudo tee /etc/apt/sources.list.d/zabuton.list
sudo apt update
sudo apt install meguri
```

A partir de ahí, las nuevas versiones llegan con
`sudo apt update && sudo apt upgrade`. Consulta
[zabuton-app/packages](https://github.com/zabuton-app/packages) para ver la huella de la
clave de firma y cómo quitar el repositorio. Una nueva versión puede tardar
hasta una hora en llegar al repositorio después de publicarse.

## Fedora y openSUSE: instalar con dnf o zypper {#rpm}

En Fedora y openSUSE (x86-64), también puedes instalar Meguri desde su
repositorio RPM. En Fedora, añade el repositorio una sola vez:

```bash
sudo curl -fsSL -o /etc/yum.repos.d/zabuton.repo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo dnf install meguri
```

En openSUSE:

```bash
sudo zypper addrepo https://raw.githubusercontent.com/zabuton-app/packages/main/zabuton.repo
sudo zypper install meguri
```

dnf y zypper piden una sola vez que confíes en la clave de firma. Después, las
nuevas versiones llegan con `sudo dnf upgrade` o `sudo zypper update`. Al añadir
el repositorio, zypper avisa de que la comprobación GPG está desactivada: los
paquetes en sí no están firmados, pero los metadatos del repositorio sí, y
contienen la suma de comprobación de cada paquete. Consulta
[zabuton-app/packages](https://github.com/zabuton-app/packages) para ver la huella
de la clave de firma y cómo quitar el repositorio. Una nueva versión puede tardar
hasta una hora desde su publicación en llegar al repositorio.

## macOS: permitir el primer inicio {#macos-first-launch}

Meguri no está notarizado por Apple (para eso hace falta una cuenta de
desarrollador de pago), así que macOS bloquea el primer inicio con un diálogo
«Apple no ha podido verificar…». Ciérralo, abre **Ajustes del Sistema →
Privacidad y seguridad**, baja hasta el final y haz clic en **Abrir igualmente**
junto a la entrada de Meguri. Solo hace falta una vez. Si en cambio macOS dice
que la app _«está dañada y no se puede abrir»_, tienes una versión v0.1.0 o
anterior: descarga la última versión y vuelve a intentarlo.

## Añadir tu primera carpeta

1. Haz clic en el botón **+** de la barra lateral izquierda (o en la invitación
   de la pantalla vacía) y elige una carpeta que contenga tus vídeos o fotos.
2. Meguri escanea la carpeta y todas sus subcarpetas, y empieza a generar
   miniaturas en segundo plano. Mientras trabaja muestra el progreso, y puedes
   empezar a explorar en cuanto aparecen los elementos.
3. Eso es todo. La carpeta queda guardada, y en cada inicio posterior se vuelve
   a revisar automáticamente en busca de archivos nuevos, modificados, movidos
   o eliminados.

En el primer inicio, la mascota también te ofrece un breve recorrido por la
pantalla principal, que empieza por elegir el idioma. Sáltatelo con
<kbd>Esc</kbd>, o vuelve a verlo cuando quieras desde **Ajustes → Aplicación →
Tutorial**.

::: tip Tus archivos están a salvo
Meguri _lee_ las carpetas que añades. Nunca modifica, mueve ni elimina tus
archivos multimedia; lo único que escribe es el archivo nuevo que crea un
comando cuando lo ejecutas (como una conversión para un programa de edición),
junto al original o en la carpeta que indique el comando; consulta
[Ejecutar comandos](./commands). Todo lo que crea (miniaturas, etiquetas, su
base de datos) se guarda aparte, en su propia carpeta de datos de la
aplicación; consulta [Dónde se guardan tus datos](./data).
:::
