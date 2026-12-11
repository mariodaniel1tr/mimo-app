# Mimo · Gestión (app web)

Panel privado de Mimo para el celu y la compu: pedidos, compras, stock, costo por agenda, insumos, clientes y proveedores.
App estática (HTML + CSS + JS, sin compilar) publicada con **GitHub Pages**.

## Dónde están los datos
- Los datos **no** están en este repo. Viven en el repo **privado** `mimo-datos` (`datos.json`).
- La app los lee y guarda con la API de GitHub usando un token fino que solo puede tocar `mimo-datos` y `mimo-app`.
- Cada cambio queda como un commit en `mimo-datos`: hay historial completo y se puede volver atrás.
- El token se guarda **cifrado con la contraseña** (AES-GCM, PBKDF2 600.000 iteraciones) en `acceso.json`.
  `verificador.json` tiene solo un hash de la contraseña, nunca la contraseña.

## Puesta en marcha (una vez)
1. Settings › Pages › Source: *Deploy from a branch* › `main` / `(root)`.
2. Crear un token fino: github.com/settings/personal-access-tokens/new
   - Repository access: *Only select repositories* › `mimo-datos` y `mimo-app`.
   - Permissions › Repository › **Contents: Read and write**. Vencimiento: 1 año.
3. Abrir la página, poner la contraseña y pegar el token. Listo: en los demás dispositivos solo se pide la contraseña.

## Probar en local
`python3 -m http.server` dentro de la carpeta y abrir http://localhost:8000
