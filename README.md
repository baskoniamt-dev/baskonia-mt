# Baskonia Mendi Taldea · Web & Backoffice

Plataforma web oficial y panel de administración (**Backoffice**) de **Baskonia Mendi Taldea** (Basauri · 1913), diseñada bajo una arquitectura *Jamstack / Serverless* de mantenimiento mínimo, bilingüe (Euskera / Castellano) y con soporte de aplicación instalable (PWA).

> **¿Eres miembro del club o vas a probar la web?** Lee la guía rápida sin tecnicismos en [**GUIA_USO_CLUB.md**](./GUIA_USO_CLUB.md).

---

## 🏗️ Arquitectura

```mermaid
flowchart TB
    subgraph Users["👥 Usuarios"]
        Public["Mendizales y Socios<br/>(Web Pública & PWA)"]
        Board["Junta Directiva BMT<br/>(Panel /admin con Auth)"]
    end

    subgraph Repo_CI["⚙️ Código y CI/CD (baskoniamt-dev/baskonia-mt)"]
        GitHub["Repositorio GitHub"]
        CI_Test["Actions: deploy.yml<br/>(env: test · auto en push)"]
        CI_Prod["Actions: deploy-prod.yml<br/>(env: prod · SFTP manual)"]
        KeepAlive["Actions: supabase-keepalive.yml<br/>(cron cada 5 días)"]
    end

    subgraph Hosting["🌐 Hosting Estático"]
        GHPages["GitHub Pages<br/>(Entorno Testing)"]
        IONOS["IONOS Webspace + DNS<br/>(baskoniamt.com)"]
    end

    subgraph Backend["🗄️ Supabase Cloud (test y prod separados)"]
        DB["PostgreSQL + RLS + GRANT"]
        Auth["Supabase Auth<br/>(editor_web / admin_tesoreria)"]
        Storage["Storage Bucket: bmt-gallery"]
    end

    GitHub --> CI_Test --> GHPages
    GitHub --> CI_Prod -->|"SFTP sobre SSH"| IONOS
    KeepAlive -.->|"Ping REST /rest/v1/site_settings"| DB

    Public -->|"Carga HTML/CSS/JS estático"| IONOS
    Public -->|"Pruebas"| GHPages
    Board -->|"Login obligatorio (#authGate)"| Auth

    Public <-->|"Actividades, calendario, galería, inscripciones"| DB
    Board <-->|"CRUD completo según rol + socios/SEPA/federación"| DB
    Board -->|"Subida directa de fotos optimizadas"| Storage
```

---

## 🧩 Rol de cada elemento y tecnología

| Elemento / Tecnología | Rol dentro de la arquitectura |
| :--- | :--- |
| **[Astro](https://astro.build/) + TypeScript** | **Framework Web y Generador Estático (SSG).** Estructura la web en páginas (`/` y `/admin`), modales (`Modals.astro`), estilos limpios y módulos de dominio tipados (`bmtDefaultData.ts`, `membersCore.ts`), generando `./dist` estático y ligero. |
| **GitHub (`baskoniamt-dev/baskonia-mt`)** | **Fuente única de verdad.** Almacena código fuente, imágenes base (`public/img/`), esquema SQL (`supabase/schema.sql`), Edge Function opcional (`sync-google-photos`) y workflows. |
| **Environments `test` y `prod` (GitHub Actions)** | **`deploy.yml` (`test`)** publica automáticamente a GitHub Pages tras cada `push` a `main`. **`deploy-prod.yml` (`prod`)** compila para `https://baskoniamt.com` y despliega bajo demanda vía SFTP (`lftp` + `sshpass`) al Webspace de IONOS. **`supabase-keepalive.yml`** mantiene activas ambas bases de datos cada 5 días. |
| **Supabase (`baskoniamt-test` / `baskoniamt-prod`)** | **PostgreSQL + Auth + Storage.** Persiste actividades, crónicas, calendario, inscripciones (`izena_emateak`), álbumes/fotos (`bmt-gallery`), material, socios, cuotas, remesas SEPA y tarifas/licencias federativas 2027, protegido por RLS y permisos `GRANT`. |
| **Capa de sincronización (`bmtStore.ts`)** | **Cliente unificado con respaldo local.** Hidrata desde Supabase (`public` o `admin`), persiste cambios por diferencias según rol (`editor_web` / `admin_tesoreria`) y sube imágenes a Storage (`bmt-gallery`); sin configuración funciona localmente con `localStorage`. |
| **jsPDF, jspdf-autotable, JSZip, xlsx y PWA** | **Generación documental en cliente.** Simulador y resguardos PDF de federación/refugio, exportación masiva de fichas/listados, remesas bancarias XML SEPA (`pain.008.001.02`), importación CSV/Excel y soporte PWA (`manifest.json`, `sw.js`). |
| **IONOS (`baskoniamt.com`)** | **Dominio, SSL y hosting productivo.** Sirve los archivos compilados desde la carpeta configurada en `IONOS_REMOTE_DIR`. |

---

## 📁 Estructura del repositorio

```text
baskoniamt/
├── .github/workflows/
│   ├── deploy.yml                 # CI/CD Testing automático en GitHub Pages (env: test)
│   ├── deploy-prod.yml            # Despliegue manual a IONOS por SFTP (env: prod)
│   └── supabase-keepalive.yml     # Cron anti-pausa cada 5 días para test y prod
├── public/
│   ├── img/                       # Activos gráficos (aterpea, galeria 2025/2026, materiala, denda, docs)
│   ├── manifest.json              # Manifiesto Web App (PWA)
│   └── sw.js                      # Service Worker para soporte offline
├── src/
│   ├── components/
│   │   └── Modals.astro           # Modales, simulador 2027, visor galería y formulario de inscripción
│   ├── data/
│   │   ├── bmtDefaultData.ts      # Modelo y semilla inicial de web, actividades, galería y material
│   │   ├── bmtDefaultMembers.ts   # Datos base de socios, cuotas y federación
│   │   └── i18n.ts                # Diccionario Euskera <-> Castellano
│   ├── lib/
│   │   ├── bmtStore.ts            # Cliente Supabase (Auth, hidratación, diff sync, Storage) + local fallback
│   │   └── membersCore.ts         # Lógica de socios, cuotas, tarifas 2027, SEPA XML e importación CSV/XLSX
│   ├── pages/
│   │   ├── index.astro            # Portal público principal (/)
│   │   └── admin.astro            # Backoffice protegido con pantalla de login (/admin)
│   ├── scripts/
│   │   ├── homeClient.ts          # Controlador cliente de la web pública y calendario
│   │   ├── adminClient.ts         # Orquestador del Backoffice y autenticación
│   │   ├── adminGallery.ts        # Gestión de álbumes, subida a Storage y Google Photos
│   │   └── adminMembers.ts        # Gestión de socios, remesas SEPA y licencias federativas
│   └── styles/
│       ├── bmt.css                # Estilos de la web pública
│       └── admin.css              # Estilos del Backoffice
├── supabase/
│   ├── schema.sql                 # DDL completo, Storage bmt-gallery, RLS, GRANTs y semilla idempotente
│   └── functions/sync-google-photos/index.ts  # Edge Function opcional para sincronizar Google Photos
├── GUIA_USO_CLUB.md               # Guía práctica no técnica para pruebas del club
└── astro.config.mjs               # Configuración Astro + proxy local /api/sync-google-photos
```

---

## 🛠️ Desarrollo local

```bash
# 1. (Opcional) Configurar credenciales de pruebas
cp .env.example .env

# 2. Instalar dependencias
npm install

# 3. Iniciar servidor local en http://localhost:4321
npm run dev

# 4. Generar build estático de producción en ./dist
npm run build
```
