# Proyecto Línea B — Plataforma WebGIS Contenedorizada

Aplicación web de Sistemas de Información Geográfica (WebGIS) para la gestión, consulta, visualización interactiva y análisis espacial de capas geográficas. Desarrollada bajo una arquitectura de microservicios contenedorizados con Docker Compose.

## Estructura del proyecto

```text
proyecto-linea-b-webgis/
├── Backend/                                     # API REST en Python (Flask)
├── Web/                                         # Interfaz web (HTML, CSS, JS, Leaflet)
├── nginx/                                       # Configuración de Nginx como proxy inverso
├── docker-compose.yml                           # Orquestación de contenedores
├── Documentación por Fases del Proyecto.docx    # Documentación técnica del proyecto
└── .gitignore                                   # Exclusión de secretos y archivos pesados
```

## Tecnologías y arquitectura

* **Frontend:** HTML5, CSS3, JavaScript (módulos `auth`, `config`, `layers`, `main`) y consumo de servicios geográficos estándar.
* **Backend:** Python con API REST para la lógica de negocio y comunicación con la base de datos espacial.
* **Servidor de mapas y base de datos:** GeoServer (publicación de servicios **WMS/WFS**) y **PostgreSQL + PostGIS**.
* **Infraestructura:** **Nginx** como proxy inverso y **Docker Compose** para el despliegue reproducible.

## Nota sobre datos y capas geográficas

Por buenas prácticas y límites de tamaño de GitHub, los siguientes archivos **no se incluyen en el repositorio** (están excluidos en `.gitignore`):

* `.env` (variables de entorno y credenciales).
* `backup_webgis.sql` (respaldo de la base de datos PostGIS).
* `Capas/` (`Municipios.geojson` y `RedVial.geojson`, excluidos por superar el límite de tamaño de archivos en GitHub).

## Cómo levantar el entorno local

1. Clonar el repositorio.
2. Crear un archivo `.env` en la raíz con las credenciales de PostgreSQL/PostGIS y GeoServer.
3. Colocar/cargar las capas espaciales correspondientes en PostGIS y publicarlas en el workspace de GeoServer.
4. Ejecutar:

```bash
docker compose up -d --build
```
