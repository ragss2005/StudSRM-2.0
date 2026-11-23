# StudSRM 2.0

**Smarter Data. Better Insights. Stronger Student Success.**

StudSRM 2.0 is a centralized student data management and academic
analytics platform designed to simplify departmental academic
administration. It provides role-based workspaces for students, faculty,
mentors, Heads of Department (HODs), and administrators.

The platform brings student records, attendance, academic performance,
student services, and department-level insights into one organized
system. Its AI-assisted **Smart Query** capability is designed to help
authorized users explore student information using natural-language
questions.

> **Project status:** This README describes the intended product scope
> and target architecture. Update the implementation status, deployment
> links, screenshots, and setup commands to match the current repository
> before publishing.

------------------------------------------------------------------------

## Table of Contents

-   [Overview](#overview)
-   [Key Features](#key-features)
-   [User Roles](#user-roles)
-   [Technology Stack](#technology-stack)
-   [System Architecture](#system-architecture)
-   [Project Modules](#project-modules)
-   [Getting Started](#getting-started)
-   [Environment Configuration](#environment-configuration)
-   [Database and Migrations](#database-and-migrations)
-   [API Documentation](#api-documentation)
-   [Security](#security)
-   [Testing](#testing)
-   [Deployment](#deployment)
-   [Project Structure](#project-structure)
-   [Development Roadmap](#development-roadmap)
-   [Contributing](#contributing)
-   [License](#license)

------------------------------------------------------------------------

## Overview

Student information is often distributed across spreadsheets, documents,
and separate workflows. StudSRM 2.0 aims to provide a consistent
departmental workspace for managing that information and making it
easier to access.

The system is designed around these principles:

-   **Centralized records:** Maintain structured student and academic
    information in one platform.
-   **Role-based access:** Give each user access only to the features
    and records permitted by their role and assignment.
-   **Traceable changes:** Record important administrative actions and
    data corrections.
-   **Safer bulk operations:** Validate spreadsheet uploads and show a
    preview before committing changes.
-   **Actionable insights:** Present attendance and academic information
    in useful dashboards.
-   **AI with safeguards:** Use natural-language assistance without
    allowing the model to bypass application permissions or execute
    unrestricted database queries.

StudSRM is intended to support departmental workflows. It should not be
represented as an official university ERP integration unless such an
integration has been separately implemented and authorized.

## Key Features

### 1. Student Data Management

-   Centralized student profiles and academic details.
-   Student identification using a unique register number.
-   Class, batch, section, semester, and department organization.
-   Mentor-to-class or mentor-to-student assignments.
-   Search, filtering, and profile management.
-   Configurable student-specific fields.

### 2. Spreadsheet Import

Separate import workflows are provided for:

-   Student details
-   Internal assessment marks
-   Semester results

The import process should support template downloads, column mapping,
validation, duplicate detection, preview, confirmation, row-level error
reporting, and import history. Existing records must not be silently
overwritten.

### 3. Dynamic QR Attendance

-   Faculty-created attendance sessions.
-   Time-limited, rotating QR codes.
-   In-browser QR scanning for authenticated students.
-   Server-side token validation.
-   Duplicate attendance prevention.
-   Live attendance counts and session controls.
-   Authorized attendance corrections with an audit trail.

QR tokens should be short-lived and must not contain student personal
information. Attendance records should be validated by the backend
rather than trusted from the browser.

### 4. Academic Performance Management

-   Configurable internal assessments such as CLA-1, CLA-2, Task 1, Task
    2, and Task 3.
-   Subject-wise internal marks.
-   Semester-wise results.
-   Grade and credit records.
-   SGPA and CGPA calculations based on the institution's configured
    grading rules.
-   Student, faculty, mentor, and HOD views according to permissions.

Imported official results should remain distinguishable from values
calculated by StudSRM.

### 5. On-Duty (OD) and Student Services

-   Online OD application and status tracking.
-   Subject-wise attendance eligibility checks using configurable
    department policy.
-   Mentor and HOD approval workflow.
-   Configurable final approval stage.
-   Supporting document uploads.
-   Approval history and notifications.
-   Internship and certification tracking.

Approval hierarchy and the effect of an approved OD on attendance must
follow the department's configured policy.

### 6. AI Smart Query

The planned Smart Query module uses Ollama to interpret natural-language
questions and help authorized users explore permitted student data.

Example questions:

-   "Show third-year students who have completed a TCS certification."
-   "List students in my assigned class whose attendance is below the
    configured threshold."
-   "Summarize internship completion by section."

The AI layer must use a constrained query plan or allowlisted query
interface. It must not be allowed to execute arbitrary model-generated
SQL or bypass backend authorization. If the AI service is unavailable,
core platform workflows should continue to work.

### 7. Dashboards and Analytics

-   Role-specific dashboards.
-   Attendance and academic summaries.
-   Student progress monitoring.
-   Internship and certification insights.
-   Department-level reports for authorized users.
-   Exportable reports where permitted.

------------------------------------------------------------------------

## User Roles

  -----------------------------------------------------------------------
  Role                                Intended responsibilities
  ----------------------------------- -----------------------------------
  Student                             View own profile, attendance,
                                      academic records, OD requests,
                                      internships, and certifications.

  Faculty                             Manage assigned subjects, conduct
                                      attendance sessions, and enter or
                                      import permitted assessment data.

  Class Mentor                        Manage assigned class records,
                                      review student progress, process
                                      assigned requests, and perform
                                      authorized corrections.

  HOD                                 Oversee department records, review
                                      reports, manage approvals, and
                                      perform authorized administrative
                                      actions.

  Administrator                       Configure users, roles, academic
                                      structures, policies, and platform
                                      settings.
  -----------------------------------------------------------------------

Access must be enforced by the backend on every protected operation.
Hiding a button in the frontend is not an authorization control.

## Technology Stack

The target architecture is based on the following technologies. Confirm
the actual repository and deployed versions before changing
dependencies.

  Layer                     Target technology
  ------------------------- -------------------------------------------
  Frontend                  React, TypeScript, Vite
  UI                        Tailwind CSS, shadcn/ui, Lucide
  Client data and routing   TanStack Query, React Router
  Forms and validation      React Hook Form, Zod
  Backend                   Java 21, Spring Boot 3
  API                       REST, JSON
  Security                  Spring Security, JWT-based authentication
  ORM and persistence       Spring Data JPA, Hibernate
  Database                  PostgreSQL
  Database migrations       Flyway
  Spreadsheet processing    Apache POI, Apache Commons CSV
  AI inference              Ollama
  Deployment                Docker and a cloud hosting environment

Supabase may be used as a managed PostgreSQL and/or file-storage
provider. In this architecture, the Spring Boot application remains
responsible for business logic, authorization, validation, and database
access. Privileged service credentials must never be exposed in frontend
code.

------------------------------------------------------------------------

## System Architecture

``` text
                         ┌──────────────────────────┐
                         │       Web Client         │
                         │   React + TypeScript     │
                         └────────────┬─────────────┘
                                      │ HTTPS / REST
                                      ▼
                         ┌──────────────────────────┐
                         │    Spring Boot API       │
                         │                          │
                         │ Authentication & RBAC    │
                         │ Business Logic           │
                         │ Validation & Audit       │
                         │ Import Processing        │
                         └───────┬──────────┬───────┘
                                 │          │
                         ┌───────▼────┐ ┌───▼────────────┐
                         │ PostgreSQL │ │ File Storage   │
                         │            │ │ (if configured)│
                         └────────────┘ └────────────────┘
                                 │
                         ┌───────▼────────────┐
                         │   AI Query Layer   │
                         │   Ollama (optional)│
                         └────────────────────┘
```

All client requests should pass through the backend API. The backend
authenticates the user, checks role and record-level permissions,
validates the request, and then performs the operation.

## Project Modules

  -----------------------------------------------------------------------
  Module                              Main capabilities
  ----------------------------------- -----------------------------------
  Authentication                      Login, account verification,
                                      password management, session/token
                                      handling

  User and Role Management            User provisioning, roles,
                                      permissions, account status

  Student Management                  Profiles, academic structure,
                                      mentor assignments

  Import Engine                       Templates, column mapping,
                                      validation, preview, import history

  QR Attendance                       Sessions, rotating QR tokens,
                                      scanning, attendance records

  Internal Marks                      Assessment setup, marks entry,
                                      imports, review

  Semester Results                    Result imports, grades, credits,
                                      SGPA/CGPA

  OD Management                       Applications, eligibility,
                                      approvals, documents

  Student Services                    Internship and certification
                                      records

  Analytics                           Dashboards, reports, academic and
                                      attendance insights

  Smart Query                         Natural-language query assistance
                                      through Ollama

  Audit and Notifications             Activity history, alerts,
                                      administrative traceability
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## Getting Started

### Prerequisites

Install the tools required by the parts of the project you intend to
run:

-   Git
-   Node.js and npm (use the version specified in the frontend
    `package.json` or `.nvmrc`)
-   Java 21 JDK
-   Maven (or use the repository Maven wrapper)
-   PostgreSQL, or access to a configured managed PostgreSQL instance
-   Docker and Docker Compose (if the repository uses containers)
-   Ollama (only if running the AI Smart Query service locally)

### 1. Clone the repository

``` bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd <YOUR_PROJECT_DIRECTORY>
```

Replace the placeholders with the actual repository URL and directory
name.

### 2. Configure the database

Create a PostgreSQL database and a dedicated application user. Configure
the connection using environment variables; do not commit database
passwords or connection secrets.

Example local database values:

``` text
Database: stud srm
Host: localhost
Port: 5432
```

Use a database name without spaces in the actual configuration, for
example `studsrm`.

### 3. Configure the backend

Move into the backend directory (adjust the path to match the
repository):

``` bash
cd backend
```

If the project includes the Maven wrapper:

``` bash
./mvnw clean test
./mvnw spring-boot:run
```

On Windows:

``` powershell
mvnw.cmd clean test
mvnw.cmd spring-boot:run
```

If there is no Maven wrapper, use an installed Maven version:

``` bash
mvn clean test
mvn spring-boot:run
```

### 4. Configure the frontend

Open a second terminal and move into the frontend directory (adjust the
path if needed):

``` bash
cd frontend
npm install
npm run dev
```

Use the local URL printed by Vite in the terminal. The default is
commonly `http://localhost:5173`, but the configured port may differ.

### 5. Configure Ollama (optional)

Install and start Ollama, then download the model selected by the
project configuration.

``` bash
ollama pull <MODEL_NAME>
ollama serve
```

Set the model name and Ollama endpoint in the backend environment. Do
not assume a particular model is configured until it is confirmed in the
project.

------------------------------------------------------------------------

## Environment Configuration

Create local environment files from the project's example files, if
provided. Keep real `.env` files and secret configuration out of version
control.

Example configuration reference (variable names are illustrative; use
the exact names read by your application):

``` dotenv
# Application
SPRING_PROFILES_ACTIVE=local
SERVER_PORT=8080

# PostgreSQL
DB_HOST=localhost
DB_PORT=5432
DB_NAME=studsrm
DB_USERNAME=studsrm_app
DB_PASSWORD=replace_with_a_local_secret
DATABASE_URL=jdbc:postgresql://localhost:5432/studsrm

# Authentication
JWT_SECRET=replace_with_a_long_random_secret
JWT_ACCESS_TOKEN_EXPIRY=900
JWT_REFRESH_TOKEN_EXPIRY=604800

# Frontend
FRONTEND_URL=http://localhost:5173
CORS_ALLOWED_ORIGINS=http://localhost:5173

# Ollama (optional)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=replace_with_configured_model
OLLAMA_TIMEOUT=60000

# File storage (only if implemented)
STORAGE_ENDPOINT=
STORAGE_BUCKET=
STORAGE_ACCESS_KEY=
STORAGE_SECRET_KEY=
```

**Important:**

-   These names are examples, not a guarantee that the current code
    reads them.
-   Check `application.yml`, `application.properties`, configuration
    classes, frontend environment access, and deployment settings for
    the actual variable names.
-   Frontend-exposed variables (such as Vite variables prefixed with
    `VITE_`) are public. Never put secrets in them.
-   Generate strong, unique secrets for each environment.
-   Do not commit `.env`, private keys, database dumps, or production
    credentials.

------------------------------------------------------------------------

## Database and Migrations

PostgreSQL is the target relational database. Flyway should manage
schema changes through versioned migration files.

Recommended practices:

1.  Keep schema changes in migration scripts.
2.  Apply migrations in a controlled order.
3.  Back up important data before production migrations.
4.  Avoid destructive migrations unless explicitly reviewed and
    approved.
5.  Enforce unique constraints for identity fields such as register
    numbers.
6.  Use foreign keys and indexes for relationships and common queries.
7.  Record important administrative changes in audit tables.
8.  Use transactions for multi-step imports and approval workflows.

Never use a production database as a test environment.

## API Documentation

The backend should expose versioned REST endpoints, preferably under:

``` text
/api/v1/
```

Example resource groups (actual paths may differ):

``` text
/api/v1/auth
/api/v1/users
/api/v1/students
/api/v1/imports
/api/v1/attendance
/api/v1/assessments
/api/v1/marks
/api/v1/results
/api/v1/od
/api/v1/internships
/api/v1/certifications
/api/v1/analytics
/api/v1/smart-query
```

If Springdoc/Swagger is configured, publish the generated API
documentation in the development environment. Do not expose sensitive
operational endpoints or internal diagnostics publicly.

------------------------------------------------------------------------

## Security

Security is a core requirement because the platform handles student and
academic records.

-   Enforce authentication and authorization on the backend.
-   Apply role-based and record-level access checks.
-   Restrict mentors and faculty to their assigned students, classes, or
    subjects.
-   Store passwords using a suitable one-way password hashing algorithm.
-   Use secure token/session handling and rotate refresh tokens where
    applicable.
-   Require HTTPS in production.
-   Validate and sanitize all incoming data.
-   Protect file uploads with type, size, and content validation.
-   Prevent SQL injection through parameterized queries and safe ORM
    usage.
-   Apply rate limits to sensitive endpoints such as login and QR
    validation.
-   Keep secrets out of source control and client bundles.
-   Maintain audit trails for sensitive record changes and approval
    actions.
-   Use least-privilege database credentials.
-   Ensure AI-generated query plans cannot bypass application
    authorization or access unrestricted data.

Use only real, authorized institutional data. Mask or anonymize student
information in development, demonstrations, screenshots, and test
fixtures.

## Testing

Before a release, test the following areas:

### Authentication and permissions

-   Valid and invalid login.
-   Account verification and password recovery.
-   Unauthorized access attempts.
-   Role and assignment boundaries.
-   Expired or invalid tokens.

### Student data and imports

-   Valid spreadsheet import.
-   Missing or malformed register numbers.
-   Duplicate rows and existing records.
-   Invalid column mapping.
-   Preview, confirmation, rollback, and error report behavior.
-   Custom-field validation.

### Attendance

-   Valid and expired QR tokens.
-   Token rotation.
-   Duplicate scans.
-   Unauthenticated scans.
-   Students outside the session's eligible class or enrollment.
-   Authorized correction and audit history.

### Academic records

-   Assessment maximum-mark validation.
-   Subject and semester mapping.
-   Result import validation.
-   Grade-point and credit calculations against approved rules.
-   Distinction between imported and calculated values.

### OD and student services

-   Eligibility calculation.
-   Approval and rejection paths.
-   Below-threshold exception handling.
-   Document access permissions.
-   Attendance impact according to configured policy.

### AI Smart Query

-   Authorized and unauthorized questions.
-   Attempts to access records outside the user's scope.
-   Invalid or unsafe query plans.
-   Ollama unavailable or timing out.
-   Responses grounded in retrieved records rather than invented data.

Run the project's configured test commands and record the results before
deployment.

------------------------------------------------------------------------

## Deployment

A production deployment should include:

-   Separate development, staging, and production environments.
-   Managed PostgreSQL with restricted network access.
-   HTTPS and secure domain configuration.
-   Backend and frontend deployment with environment-specific settings.
-   Database migrations and backup strategy.
-   Centralized application logs and error monitoring.
-   Health checks and uptime monitoring.
-   File-storage access controls, if file storage is enabled.
-   A rollback plan for application and database releases.
-   A documented process for account provisioning and deactivation.

Do not announce a production launch until authentication, permissions,
data imports, attendance, academic workflows, backups, and recovery
procedures have been tested in the target environment.

## Project Structure

The following is a suggested structure. The actual repository may use
different names or a monorepo layout.

``` text
studsrm-2.0/
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── layouts/
│   │   ├── lib/
│   │   ├── pages/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── types/
│   │   └── main.tsx
│   └── package.json
├── backend/
│   ├── src/
│   │   ├── main/
│   │   │   ├── java/
│   │   │   └── resources/
│   │   └── test/
│   └── pom.xml
├── docs/
├── docker-compose.yml
├── .gitignore
└── README.md
```

Keep module boundaries clear and avoid placing all business logic in
controllers or frontend components.

## Development Roadmap

StudSRM 2.0 is organized into five major phases:

  -----------------------------------------------------------------------
  Phase                               Scope
  ----------------------------------- -----------------------------------
  Phase 1                             Foundation, authentication, user
                                      roles, student profiles, academic
                                      structures, and student-data
                                      imports

  Phase 2                             Dynamic QR attendance and
                                      attendance management

  Phase 3                             Internal assessment marks and
                                      semester results

  Phase 4                             OD applications, approval
                                      workflows, internships, and
                                      certifications

  Phase 5                             AI Smart Query, analytics,
                                      reporting, and production
                                      enhancements
  -----------------------------------------------------------------------

A phase should be considered complete only after its backend rules,
frontend workflows, permissions, database changes, and tests have been
integrated and verified.

## Contributing

Contributions should follow the existing repository conventions.

1.  Create a feature branch.
2.  Keep changes focused and document behavior changes.
3.  Add or update tests.
4.  Never commit credentials or real student data.
5.  Run relevant checks before opening a pull request.
6.  Include migration notes for database changes.
7.  Describe security or permission implications in the pull request.

Suggested branch naming:

``` text
feature/attendance-qr
feature/student-import
fix/auth-refresh
docs/api-guide
```

## License

No license has been specified yet. Unless a license is added to this
repository, all rights remain with the copyright holder and reuse or
redistribution is not automatically granted.

------------------------------------------------------------------------

## Maintainers

**Project:** StudSRM 2.0\
**Initial target:** Department-level student and academic management\
**Repository:** Add the GitHub repository URL\
**Contact:** Add the official project contact or maintainer details

------------------------------------------------------------------------

*StudSRM 2.0 --- Smarter Data. Better Insights. Stronger Student
Success.*
