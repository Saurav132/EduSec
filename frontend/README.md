# EduSec — Security Monitoring System

**A Lightweight, Explainable Security Monitoring Prototype for Educational Institutions**

EduSec is an academic cybersecurity project designed to demonstrate how educational institutions can monitor security events, detect suspicious authentication activity, and investigate potential security incidents through a centralized dashboard.

The system collects and normalizes security events, evaluates them against transparent detection rules, generates alerts with supporting evidence, and provides an interface for security event analysis and incident management.

Built as a lightweight alternative for learning and demonstrating core Security Information and Event Management (SIEM) concepts, EduSec focuses on explainable detection, simplicity, and practical cybersecurity education.

> **Project Type:** MCA Academic Project
> **Focus:** Defensive Security Monitoring and Incident Response
> **Target Environment:** Educational institutions, laboratories, and academic demonstrations
> **Project Status:** Academic prototype under development

---

## Table of Contents

- [Overview](#overview)
- [Problem Statement](#problem-statement)
- [Project Objectives](#project-objectives)
- [Key Features](#key-features)
- [Architecture](#architecture)
- [Technology Stack](#technology-stack)
- [Detection Rules](#detection-rules)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation and Setup](#installation-and-setup)
- [Running the Application](#running-the-application)
- [Running Tests](#running-tests)
- [Demonstration Workflow](#demonstration-workflow)
- [Documentation](#documentation)
- [Security and Limitations](#security-and-limitations)
- [Future Enhancements](#future-enhancements)
- [Academic Context](#academic-context)
- [License](#license)

---

## Overview

Educational institutions use a variety of digital systems, including student portals, laboratory computers, administrative applications, and network-connected infrastructure. Monitoring security events across these environments can help identify suspicious activity and support incident investigation.

However, enterprise SIEM platforms can be unnecessarily complex for small academic demonstrations and learning environments.

EduSec addresses this learning need by providing a lightweight prototype that demonstrates the core stages of a security monitoring workflow:

1. **Event ingestion** — receive security events from supported sources.
2. **Event normalization** — transform incoming events into a consistent structure.
3. **Rule-based detection** — evaluate events against predefined detection logic.
4. **Alert generation** — create alerts when detection conditions are satisfied.
5. **Incident investigation** — review evidence and manage the incident lifecycle.
6. **Security visualization** — display monitoring information through a centralized dashboard.

The project emphasizes transparent, explainable detection rather than treating security alerts as unexplained predictions.

## Problem Statement

Educational institutions may lack access to lightweight security monitoring tools that are suitable for learning, demonstrations, and controlled laboratory environments.

A useful academic solution should demonstrate how security events can be collected, correlated, analyzed, and converted into actionable alerts without requiring an expensive enterprise deployment.

EduSec explores this problem through a modular security monitoring prototype with a web-based interface, a Java backend, a local SQLite database, and a Python-based event collection component.

## Project Objectives

- Demonstrate the fundamental architecture of a SIEM-oriented security monitoring system.
- Provide a centralized interface for reviewing security events and alerts.
- Normalize security events into a consistent data structure.
- Detect suspicious authentication patterns using transparent rules.
- Associate alerts with supporting evidence.
- Support incident triage and investigation workflows.
- Maintain a lightweight deployment model using SQLite.
- Provide a practical foundation for studying defensive cybersecurity concepts.

## Key Features

### 1. Security Event Ingestion

Receive supported security events through the backend API and prepare them for analysis.

### 2. Event Normalization

Convert incoming event data into a consistent representation so that detection logic can work with normalized fields.

### 3. Rule-Based Detection Engine

Evaluate security events using explicit detection rules. Each rule has defined conditions, making its behavior easier to understand, test, and explain.

### 4. Authentication Anomaly Detection

Demonstrate detection of repeated failed authentication attempts and successful authentication following repeated failures.

### 5. Evidence-Based Alerts

Generate alerts associated with the events and conditions that triggered them, helping users understand why an alert was created.

### 6. Alert Deduplication

Use event and alert fingerprinting to help identify repeated detections and avoid unnecessary duplicate alerts.

### 7. Incident Management

Support an incident investigation workflow, including incident status management and investigation notes or timeline entries where implemented.

### 8. Centralized Dashboard

Provide a web interface for reviewing security monitoring information and interacting with supported investigation workflows.

### 9. Lightweight Storage

Use SQLite for local data storage, keeping the prototype suitable for development and academic demonstrations without requiring a separate database server.

### 10. Automated Testing

Include automated tests for supported backend functionality, detection logic, and other implemented components.

---

## Architecture

EduSec follows a modular architecture that separates the user interface, backend services, event collection, detection logic, and persistent storage.

```text
          Security Event Sources
                    |
                    v
       Python Event Collector
                    |
                    v
          Spring Boot Backend
                    |
          +---------+----------+
          |                    |
          v                    v
    Event Processing      Detection Engine
          |                    |
          v                    v
    SQLite Database <---- Alerts and Evidence
          |
          v
    Incident Management
          |
          v
     React Web Dashboard
```

The diagram represents the major logical components. Exact data flows depend on the implemented integration between the collector, backend, and frontend.

### Component Responsibilities

| Component | Responsibility |
|---|---|
| React frontend | Presents monitoring information and supported investigation workflows. |
| Spring Boot backend | Provides backend APIs and coordinates application services. |
| Event processing | Validates and normalizes incoming security events. |
| Detection engine | Evaluates events against predefined security rules. |
| Alert management | Records detections and supporting evidence. |
| Incident management | Supports investigation and incident lifecycle operations. |
| Python collector | Provides the event collection component. |
| SQLite database | Stores application data locally. |

---

## Technology Stack

| Technology | Purpose |
|---|---|
| Java 21 | Backend runtime |
| Spring Boot | Backend application framework |
| Maven | Java build and dependency management |
| SQLite | Local relational database |
| React | Frontend user interface |
| TypeScript | Frontend development |
| Vite | Frontend development and build tooling |
| Tailwind CSS | Interface styling |
| Python | Event collection and supporting components |
| pytest | Python testing |
| JUnit / Spring Boot Test | Java testing, where configured |
| Git | Version control |

The project also retains a Python/FastAPI backend implementation as a reference during the migration to Spring Boot.

---

## Detection Rules

EduSec includes authentication-focused detection rules.

| Rule ID | Detection Scenario | Purpose |
|---|---|---|
| `NG-AUTH-001` | Repeated failed authentication attempts | Identifies potentially suspicious repeated login failures. |
| `NG-AUTH-002` | Successful authentication following repeated failures | Highlights a potentially suspicious authentication sequence for investigation. |

These rules demonstrate basic detection logic. They do not independently establish that an account has been compromised.

Detection thresholds, correlation windows, and other conditions should be reviewed in the implementation and the technical documentation.

---

## Project Structure

The main project directories are organized as follows:

```text
EduSec/
├── backend/                  # Python/FastAPI reference backend
├── backend-java/             # Spring Boot backend
│   ├── src/
│   │   ├── main/
│   │   └── test/
│   └── pom.xml
├── collector/                # Python event collector
├── docs/                     # Technical documentation
├── frontend/                 # React + TypeScript frontend
├── scripts/                  # Supporting scripts
├── .gitignore
└── README.md
```

The database, environment files, build outputs, and other local development artifacts should remain outside version control unless a specific file is intentionally prepared for public distribution.

---

## Prerequisites

Install the following tools before starting the application:

- **Git**
- **Java Development Kit (JDK) 21**
- **Maven**, unless the project includes a working Maven Wrapper
- **Node.js** and npm
- **Python 3.10 or later** for the Python components
- **SQLite 3**, if required for inspecting the database manually

Check your installed versions:

```bash
java -version
mvn -version
node --version
npm --version
python3 --version
```

The exact versions and dependencies required by each component are defined by its configuration files.

## Installation and Setup

### 1. Clone the repository

Replace `<your-github-username>` with the GitHub account that hosts the repository.

```bash
git clone https://github.com/<your-github-username>/EduSec.git
cd EduSec
```

### 2. Configure the Java backend

Move into the Spring Boot backend directory:

```bash
cd backend-java
```

Build the application:

```bash
mvn clean package
```

Return to the project root:

```bash
cd ..
```

The application-specific configuration is maintained in the backend's resource files. Review these settings before starting the application.

### 3. Configure the frontend

```bash
cd frontend
npm install
```

If the project requires a frontend environment file, create one using the supplied example:

```bash
cp .env.example .env
```

Review the environment variables and configure the backend API address as required by the frontend implementation.

Return to the project root when finished:

```bash
cd ..
```

### 4. Configure the Python components

Use the dependencies specified by the relevant Python requirements or project configuration files.

For example, if a component provides a `requirements.txt`:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Do not use this example in a directory that does not contain the corresponding requirements file. Follow the setup instructions for the specific Python component.

---

## Running the Application

The commands below describe the typical development workflow. Use the actual configured ports and API settings from your project files.

### Start the Spring Boot backend

From the project root:

```bash
cd backend-java
mvn spring-boot:run
```

The backend should start using its configured port, provided the required configuration and dependencies are available.

To verify the backend, use the health endpoint if it is enabled:

```bash
curl -i http://localhost:8080/actuator/health
```

This endpoint is only applicable if Spring Boot Actuator and its health endpoint are configured. Otherwise, use the health endpoint actually implemented by the application.

### Start the frontend

Open another terminal:

```bash
cd /home/saurav/Desktop/EduSec/frontend
npm run dev
```

Open the local development URL printed by Vite.

### Start the event collector

The Python collector has its own dependencies and execution requirements. Refer to the collector's setup instructions and the relevant documentation in [`docs/`](docs/).

**Note:** The frontend, backend, and collector may need separate terminals. Verify that the backend API address and frontend configuration match your local environment.

---

## Running Tests

EduSec includes automated tests for the implemented application components.

### Java backend tests

```bash
cd backend-java
mvn test
```

### Python backend tests

If the Python backend's virtual environment is available:

```bash
cd /home/saurav/Desktop/EduSec
PYTHONPATH=. backend/.venv/bin/pytest -v
```

### Collector tests

Use the collector's configured Python environment and test dependencies. For a component that uses pytest, the command generally follows this pattern:

```bash
python3 -m pytest collector/
```

Run tests in the appropriate environment and review the output for failures. Test totals may change as new tests are added; use the current test output rather than relying on a fixed count in this README.

---

## Demonstration Workflow

A typical academic demonstration can follow this sequence:

1. Start the backend and frontend.
2. Open the EduSec dashboard.
3. Submit or ingest supported authentication events.
4. Run the detection process.
5. Review the generated alerts.
6. Examine the evidence associated with an alert.
7. Demonstrate the incident investigation workflow.
8. Update incident status or add investigation notes where supported.
9. Explain which detection rule matched the event sequence.
10. Review the test results and discuss the prototype's limitations.

Use the documented sample payloads and demonstration procedure in [`docs/DEMO_WALKTHROUGH.md`](docs/DEMO_WALKTHROUGH.md), if available.

---

## Documentation

The `docs/` directory contains the project's technical documentation.

| Document | Purpose |
|---|---|
| [Architecture Overview](docs/ARCHITECTURE.md) | System components and architecture |
| [Setup Guide](docs/SETUP_GUIDE.md) | Local configuration and startup |
| [API Reference](docs/API_REFERENCE.md) | API endpoints and request/response formats |
| [Database Schema](docs/DATABASE_SCHEMA.md) | SQLite schema and relationships |
| [Security Review](docs/SECURITY_REVIEW.md) | Security controls and limitations |
| [Testing Guide](docs/TESTING.md) | Test execution and verification |
| [Demo Walkthrough](docs/DEMO_WALKTHROUGH.md) | Academic demonstration procedure |
| [Troubleshooting Guide](docs/TROUBLESHOOTING.md) | Common development issues |

Keep only links that correspond to files actually present in the repository.

---

## Security and Limitations

EduSec is an **academic proof-of-concept**, not a fully hardened enterprise SIEM.

Important considerations include:

- Detection results depend on the quality and completeness of collected events.
- Rule-based detection may produce false positives or fail to identify activity outside its configured conditions.
- Authentication-related alerts indicate suspicious patterns; they do not prove that an account has been compromised.
- SQLite is appropriate for lightweight demonstrations, but concurrent writes and scaling require careful consideration.
- Public deployments require appropriate authentication, authorization, secure configuration, and network restrictions.
- Sensitive logs and investigation records must be handled carefully.
- API endpoints must not be exposed publicly without reviewing access controls and security requirements.
- The prototype does not replace endpoint protection, a firewall, an enterprise SIEM, or a dedicated incident response platform.

Use EduSec with synthetic data, authorized systems, and controlled test environments. Do not collect or analyze security data without permission.

---

## Future Enhancements

Potential future improvements include:

- Additional authentication and network security detection rules.
- More event source integrations.
- Configurable detection thresholds and correlation windows.
- Role-based access control and secure authentication.
- Alert severity classification and improved triage workflows.
- More detailed incident timelines and evidence correlation.
- Enhanced dashboards and event filtering.
- Exportable investigation reports.
- Deployment hardening and persistent storage configuration.
- Further automated testing and detection-rule validation.

These are potential enhancements and should not be interpreted as already implemented features.

---

## Academic Context

EduSec is being developed as an academic MCA project to explore defensive security monitoring, event normalization, rule-based detection, alert investigation, and incident response workflows.

The project aims to demonstrate how core SIEM concepts can be implemented in a modular, lightweight application suitable for educational demonstrations and controlled laboratory environments.

**Project Contributors:** Saurav Dhapola and Deepak Bisht

---

## License

No license has been specified in this README. Unless a license file is added to the repository, do not assume that the project is released under an open-source license.

For public distribution, add an appropriate `LICENSE` file after deciding how the project may be used, modified, and redistributed.